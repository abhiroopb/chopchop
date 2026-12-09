// Chop Chop Worker. The app shell is public static files; every /api call except pairing needs a paired device.
// Private prototype (milestone 0): no accounts, no sign-ups. Devices pair once with a one-time code from the laptop.
import { FetchRefused, checkUrl, fetchImage, jsonLdBlocks, normalizeUrl, pageText, safeFetch } from "./safe-fetch.js";
import { ensureArt, serveArt } from "./artlib.js";
import { recipeArtKeys } from "../public/js/core/artkeys.js";
import { MODELS, maxTokensFor, makeClient, rewriteWithModel, userContent, worstCaseUsd } from "./ai.js";
import { judgeContent, judgeWithModel, judgeWorstCaseUsd } from "./judge.js";
import { applyEdit, decodeEntities, findRecipeNode, imageOf, openChecks, sanitizeRecipe, sourceFromJsonLd, stubRewrite, validateRecipe } from "../public/js/core/recipe.js";

// The monthly AI budget the Worker enforces itself: a hard cap set by MONTHLY_CAP_USD in wrangler.toml.
export const DEFAULT_CAP_USD = 20;
// Kept unspent below the cap: KV lists can lag about a minute, so two devices importing at once may each miss
// the other's newest row. Half a dollar covers several worst-case calls.
export const HEADROOM_USD = 0.5;
export const IMPORTS_PER_HOUR = 30;
export const DEVICE_TTL_S = 90 * 86400; // a device unused for 90 days must pair again

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function err(status, message, extra = {}) {
  return json({ error: message, ...extra }, status);
}

const enc = new TextEncoder();

export async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function monthKey(d = new Date()) {
  return d.toISOString().slice(0, 7);
}

// ---------- auth ----------

async function deviceFor(request, env) {
  const auth = request.headers.get("authorization") || "";
  const m = auth.match(/^Bearer ([A-Za-z0-9_-]{30,100})$/);
  if (!m) return null;
  const key = `dev:${await sha256hex(m[1])}`;
  const dev = await env.CHOP.get(key, "json");
  if (!dev) return null;
  // Sliding expiry: refresh at most once a day, so a device in use never expires and a lost one does.
  if (!dev.operator && (!dev.seen || Date.now() - Date.parse(dev.seen) > 86400000)) {
    // Best effort: a refused write (the daily KV limit) must never lock a paired device out of reading.
    try { await env.CHOP.put(key, JSON.stringify({ ...dev, seen: new Date().toISOString() }), { expirationTtl: DEVICE_TTL_S }); } catch { /* next request */ }
  }
  return { ...dev, key };
}

async function handlePair(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const failKey = `pairfail:${await sha256hex(ip)}`;
  const fails = Number((await env.CHOP.get(failKey)) || 0);
  if (fails >= 20) return err(429, "Too many pairing attempts. Try again in an hour.");
  let body;
  try { body = await request.json(); } catch { return err(400, "Send JSON."); }
  const code = String(body.code || "").trim();
  const name = String(body.name || "device").replace(/[^\w .'-]/g, "").slice(0, 40) || "device";
  const pairKey = `pair:${await sha256hex(code)}`;
  const pair = code.length >= 16 ? await env.CHOP.get(pairKey, "json") : null;
  if (!pair || !(pair.uses > 0) || Date.parse(pair.expires) < Date.now()) {
    await env.CHOP.put(failKey, String(fails + 1), { expirationTtl: 3600 });
    return err(403, "That pairing link is not valid any more. Ask for a new one.");
  }
  const left = pair.uses - 1;
  if (left > 0) await env.CHOP.put(pairKey, JSON.stringify({ ...pair, uses: left }), { expiration: Math.floor(Date.parse(pair.expires) / 1000) });
  else await env.CHOP.delete(pairKey);
  const token = randomToken();
  const now = new Date().toISOString();
  await env.CHOP.put(`dev:${await sha256hex(token)}`, JSON.stringify({ name, paired: now, seen: now }), { expirationTtl: DEVICE_TTL_S });
  return json({ token, name });
}

// ---------- costs and the spend breaker ----------

/** Every cost row this month (kept in KV list metadata, so one list call reads them all). */
export async function monthCosts(env, month = monthKey()) {
  const rows = [];
  let cursor;
  do {
    const page = await env.CHOP.list({ prefix: `cost:${month}:`, cursor, limit: 1000 });
    for (const k of page.keys) if (k.metadata) rows.push(k.metadata);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return rows;
}

export async function monthSpend(env) {
  const rows = await monthCosts(env);
  return Math.round(rows.reduce((s, r) => s + (r.usd || 0), 0) * 1e6) / 1e6;
}

function capUsd(env) {
  const n = Number(env.MONTHLY_CAP_USD);
  return n > 0 ? Math.min(n, DEFAULT_CAP_USD) : DEFAULT_CAP_USD;
}

/** Whether a call that could cost up to `reserve` fits under the cap (less the headroom) given spend so far. */
export function fitsUnderCap(spent, reserve, cap, headroom = HEADROOM_USD) {
  return spent + reserve <= cap - headroom;
}

/**
 * One billed model call. A reservation row at the worst-case price is written first, so a call that is cut off,
 * times out or throws without usage still counts against the cap. The row is then replaced with the real cost.
 */
async function meteredRewrite(env, client, model, purpose, source, text, meta) {
  const at = new Date();
  const key = `cost:${monthKey(at)}:${at.toISOString()}:${randomToken(4)}`;
  const reserve = worstCaseUsd(model, userContent(source, text).length, maxTokensFor(source, text));
  const base = { ...meta, model, purpose, at: at.toISOString() };
  await env.CHOP.put(key, "1", { metadata: { ...base, usd: reserve, reserved: true } });
  try {
    const r = await rewriteWithModel(client, model, source, text);
    const u = r.usage || {};
    await env.CHOP.put(key, "1", { metadata: { ...base, model: r.model, usd: r.usd, in: u.input_tokens || 0, out: u.output_tokens || 0,
      cr: u.cache_read_input_tokens || 0, cw: u.cache_creation_input_tokens || 0, ok: r.validation.ok, empty: !!r.validation.empty } });
    return r;
  } catch (e) {
    if (e.usd !== undefined) {
      await env.CHOP.put(key, "1", { metadata: { ...base, model: e.model || model, purpose: `${purpose}-failed`, usd: e.usd,
        in: e.usage?.input_tokens || 0, out: e.usage?.output_tokens || 0, ok: false, why: e.why || String(e.message).slice(0, 120) } });
    } else {
      // No usage came back, so the reservation stays as the cost: an overcount, never an undercount.
      await env.CHOP.put(key, "1", { metadata: { ...base, purpose: `${purpose}-unknown`, usd: reserve, reserved: true, why: String(e.message || e).slice(0, 120) } });
    }
    throw e;
  }
}

// ---------- library ----------

/**
 * Android App Links: lets the Android app open this host's links (pairing links) without a chooser.
 * ANDROID_CERT_SHA256 is the release signing certificate's SHA-256, public by design. Unset means no app links.
 */
export function assetLinks(env) {
  const hex = String(env.ANDROID_CERT_SHA256 || "").replace(/[^0-9a-f]/gi, "");
  if (hex.length !== 64) return new Response("Not found", { status: 404 });
  const fp = hex.toUpperCase().match(/../g).join(":");
  return new Response(JSON.stringify([{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: env.ANDROID_PACKAGE || "io.github.abhiroopb.chopchop", sha256_cert_fingerprints: [fp] },
  }]), { headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" } });
}

async function libraryIndex(env) {
  return (await env.CHOP.get("recipes:index", "json")) || [];
}

async function saveRecipe(env, recipe) {
  recipe.updated_at = new Date().toISOString();
  await env.CHOP.put(`recipe:${recipe.id}`, JSON.stringify(recipe));
  const index = (await libraryIndex(env)).filter((r) => r.id !== recipe.id);
  index.unshift({ id: recipe.id, title: recipe.title, site: recipe.credit.site, created_at: recipe.created_at, steps: recipe.steps.length, flags: openChecks(recipe), updated_at: recipe.updated_at });
  await env.CHOP.put("recipes:index", JSON.stringify(index.slice(0, 500)));
}

// ---------- import ----------

async function importRateOk(env) {
  const hour = new Date().toISOString().slice(0, 13);
  const key = `rate:${hour}`;
  const n = Number((await env.CHOP.get(key)) || 0);
  if (n >= IMPORTS_PER_HOUR) return false;
  await env.CHOP.put(key, String(n + 1), { expirationTtl: 7200 });
  return true;
}

const usable = (r) => r && !r.validation.empty;
const problems = (v) => v.missing.length + (v.unplaced || []).length + v.doubled.length + v.unknown_refs.length + v.bad_placeholders.length;

/** A tip marked "from the recipe" keeps that label only when its words are in the source; otherwise it is an AI tip. */
export function checkTipSources(recipe, source, text) {
  const hay = `${(source.instructions || []).join(" ")} ${text || ""}`.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  for (const step of recipe.steps) {
    for (const tip of step.tips || []) {
      if (tip.source !== "recipe") continue;
      const words = tip.text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w.length > 3);
      const found = words.filter((w) => hay.includes(` ${w}`)).length;
      if (!words.length || found / words.length < 0.6) tip.source = "ai";
    }
  }
  return recipe;
}

/**
 * Import one link: fetch, JSON-LD, rewrite (Claude when a key is set and the budget allows, else the stub),
 * validate, store, log the cost. deps lets tests swap the network and the model.
 * input.compare (operator runs only) also runs Sonnet in the same request and stores it as the alternative.
 */
export async function importRecipe(env, input, deps = {}) {
  const ownHost = env.OWN_HOST || "";
  const fetchPage = deps.fetchPage || ((u) => safeFetch(u, { ownHost }));
  const clientFor = deps.clientFor || (async () => (env.ANTHROPIC_API_KEY ? makeClient(env.ANTHROPIC_API_KEY) : null));
  const url = checkUrl(input.url, ownHost).toString();
  const key = normalizeUrl(url);
  const id = (await sha256hex(key)).slice(0, 16);
  const existing = await env.CHOP.get(`recipe:${id}`, "json");
  if (existing && (!input.force || ((existing.edits || []).length && !input.overwrite_edits))) {
    // A forced re-import never wipes the cook's own fixes unless the caller says so.
    return { recipe: existing, cached: true, kept_edits: !!input.force };
  }
  const page = await fetchPage(url);
  const node = findRecipeNode(jsonLdBlocks(page.html));
  let source;
  let text = null;
  if (node) {
    source = sourceFromJsonLd(node, page.url);
  } else {
    text = pageText(page.html);
    if (!text) throw new FetchRefused("This page has no text to read.");
    let host = "";
    try { host = new URL(page.url).hostname.replace(/^www\./, ""); } catch { /* keep empty */ }
    const title = (String(page.html).match(/<title[^>]*>([^<]{1,200})/i) || [])[1] || "Recipe";
    source = { title: decodeEntities(title).replace(/[<>]/g, "").replace(/\s+[-|–—]\s+[^-|–—]{1,40}$/, "").trim(), author: "", site: host, url: page.url, servings: null, yield_text: "", total_time: "", ingredient_lines: [], instructions: [], image: ogImage(page.html, page.url) };
  }

  const client = await clientFor();
  const cap = capUsd(env);
  const meta = { recipe: id, host: source.site };
  const chars = userContent(source, text).length;
  const outTokens = maxTokensFor(source, text);
  let result = null;
  let mode = "stub";
  const notes = [];
  if (client) {
    const spent = await monthSpend(env);
    if (!fitsUnderCap(spent, worstCaseUsd(MODELS.haiku, chars, outTokens), cap)) {
      notes.push(`AI paused: this month's spend ($${spent.toFixed(2)}) is at the $${cap} cap, so this import used the built-in rewrite.`);
    } else {
      mode = "ai";
      try {
        result = await meteredRewrite(env, client, MODELS.haiku, "rewrite", source, text, meta);
      } catch (e) {
        notes.push(`The cheap model failed (${String(e.message).slice(0, 80)}).`);
      }
      const needsSonnet = !usable(result) || !result.validation.ok;
      const spentNow = await monthSpend(env);
      if (needsSonnet && fitsUnderCap(spentNow, worstCaseUsd(MODELS.sonnet, chars, outTokens), cap)) {
        try {
          const better = await meteredRewrite(env, client, MODELS.sonnet, "escalation", source, text, meta);
          if (usable(better) && (!usable(result) || better.validation.ok || problems(better.validation) < problems(result.validation))) result = better;
        } catch (e) {
          notes.push(`The stronger model also failed (${String(e.message).slice(0, 80)}).`);
        }
      } else if (needsSonnet) {
        notes.push("The stronger model was skipped: it would not fit under this month's cap.");
      }
      if (!usable(result)) result = null;
    }
  }
  if (!result) {
    if (!node) {
      throw new FetchRefused(mode === "ai" ? "No recipe could be read from this page." : "This page has no structured recipe data, and reading plain pages needs the AI.");
    }
    mode = mode === "ai" ? "stub-after-ai-failure" : "stub";
    const recipe = sanitizeRecipe(stubRewrite(source));
    result = { recipe, validation: validateRecipe(recipe), usd: 0, model: "stub" };
    if (!usable(result)) throw new FetchRefused("The recipe data on this page has no steps or ingredients.");
  }

  // Operator comparison runs: Sonnet on the same source, in this request, so the call is never cut off.
  if (client && input.compare && mode === "ai" && result.model === MODELS.haiku) {
    const spent = await monthSpend(env);
    if (fitsUnderCap(spent, worstCaseUsd(MODELS.sonnet, chars, outTokens), cap)) {
      try {
        const alt = await meteredRewrite(env, client, MODELS.sonnet, "sonnet-sample", source, text, meta);
        await env.CHOP.put(`alt:${id}`, JSON.stringify({ model: alt.model, usd: alt.usd, validation: alt.validation, recipe: alt.recipe, at: new Date().toISOString() }));
      } catch { /* logged by meteredRewrite */ }
    }
  }

  const r = checkTipSources(result.recipe, source, text);
  const usdTotal = (await monthCosts(env)).filter((c) => c.recipe === id && c.purpose !== "sonnet-sample").reduce((s, c) => s + (c.usd || 0), 0);
  const recipe = {
    id,
    title: source.title,
    credit: { author: source.author, site: source.site, url: page.url },
    servings: r.servings || source.servings,
    yield_text: source.yield_text,
    total_time: source.total_time,
    source_ingredient_lines: source.ingredient_lines,
    gear: r.gear,
    pan: r.pan,
    ingredients: r.ingredients,
    steps: r.steps.map((s, i) => ({ n: i + 1, ...s })),
    validation: result.validation,
    model: result.model,
    mode,
    notes,
    cost_usd: Math.max(result.usd || 0, Math.round(usdTotal * 1e6) / 1e6),
    created_at: new Date().toISOString(),
  };
  if (source.image) {
    const hero = await attachHero(env, id, source.image, deps);
    if (hero) recipe.image = hero;
  }
  if (existing && heroKey(existing.image) && existing.image !== recipe.image) await env.CHOP.delete(heroKey(existing.image));
  await saveRecipe(env, recipe);
  // The source as read, so the quality judge can compare the rewrite with it later without fetching again.
  await env.CHOP.put(`src:${id}`, JSON.stringify({ source, text: text ? text.slice(0, 30000) : null }));
  return { recipe, cached: false };
}

// ---------- photos and the picture library ----------

/** The page's og:image, for pages with no recipe data. */
export function ogImage(html, base) {
  const m = String(html).match(/<meta[^>]+(?:property|name)=["']og:image(?::url)?["'][^>]*>/i);
  const c = m && m[0].match(/content=["']([^"']{1,600})["']/i);
  return c ? imageOf(c[1], base) : "";
}

/** Copy the recipe's own photo into KV, so the app serves it from its own host and offline. Returns its path or "". */
export async function attachHero(env, id, imageUrl, deps = {}) {
  const get = deps.fetchImage || ((u) => fetchImage(u, { ownHost: env.OWN_HOST || "" }));
  try {
    const { bytes, type } = await get(imageUrl);
    if (!bytes || !bytes.byteLength) return "";
    const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.CHOP.put(`hero:${token}`, bytes, { metadata: { type, recipe: id, at: new Date().toISOString() } });
    return `/art/hero/${token}`;
  } catch {
    return "";
  }
}

export const HERO_PATH = /^\/art\/hero\/[0-9a-f]{32}$/;

/** The KV key behind a recipe's photo path, or null. */
function heroKey(image) {
  return HERO_PATH.test(image || "") ? `hero:${image.slice(10)}` : null;
}

/** Operator: find and store the photo for a recipe imported before photos were kept (or under the old key). */
export async function backfillHero(env, id, deps = {}) {
  const recipe = await env.CHOP.get(`recipe:${id}`, "json");
  if (!recipe) throw new FetchRefused("No such recipe.");
  if (HERO_PATH.test(recipe.image || "")) return { id, image: recipe.image, already: true };
  await env.CHOP.delete(`hero:${id}`); // the old id-keyed copy
  const fetchPage = deps.fetchPage || ((u) => safeFetch(u, { ownHost: env.OWN_HOST || "" }));
  const page = await fetchPage(recipe.credit?.url || "");
  const node = findRecipeNode(jsonLdBlocks(page.html));
  const url = (node && imageOf(node.image, page.url)) || ogImage(page.html, page.url);
  const image = url ? await attachHero(env, id, url, deps) : "";
  if (image) {
    recipe.image = image;
    await saveRecipe(env, recipe);
  }
  return { id, image, found: !!url };
}

/** Write one cost-log entry (or replace the one at `key`); returns its key. */
async function logCost(env, meta, key = null) {
  const at = new Date();
  const k = key || `cost:${monthKey(at)}:${at.toISOString()}:${randomToken(4)}`;
  await env.CHOP.put(k, "1", { metadata: { at: at.toISOString(), ...meta } });
  return k;
}

/** Make the missing pictures one recipe needs. Paired devices only; every drawing is metered under the cap. */
export async function artForRecipe(env, id, deps = {}) {
  const recipe = await env.CHOP.get(`recipe:${id}`, "json");
  if (!recipe) throw new FetchRefused("No such recipe.");
  const clientFor = deps.clientFor || (async () => (env.ANTHROPIC_API_KEY ? makeClient(env.ANTHROPIC_API_KEY) : null));
  const client = await clientFor();
  const cap = capUsd(env);
  const r = await ensureArt(env, recipeArtKeys(recipe), {
    client,
    fitsCap: async (usd) => fitsUnderCap(await monthSpend(env), usd, cap),
    logCost: (meta, key) => logCost(env, { recipe: id, host: recipe.credit?.site || "", ...meta }, key),
  }, deps.max);
  return { id, ...r };
}

// ---------- quality judge (operator test runs) ----------

/** Grade one stored recipe against its stored source. model is "haiku" (default) or "sonnet" for calibration. */
export async function judgeRecipe(env, id, which = "haiku", deps = {}) {
  const recipe = await env.CHOP.get(`recipe:${id}`, "json");
  const src = await env.CHOP.get(`src:${id}`, "json");
  if (!recipe || !src) throw new FetchRefused("No stored recipe and source for that id: import it again with force.");
  const clientFor = deps.clientFor || (async () => (env.ANTHROPIC_API_KEY ? makeClient(env.ANTHROPIC_API_KEY) : null));
  const client = await clientFor();
  if (!client) throw new FetchRefused("No AI key on the server.");
  const model = which === "sonnet" ? MODELS.sonnet : MODELS.haiku;
  const content = judgeContent(src.source, src.text, recipe);
  const reserve = judgeWorstCaseUsd(model, content.length);
  if (!fitsUnderCap(await monthSpend(env), reserve, capUsd(env))) throw new FetchRefused("The judge would not fit under this month's cap.");
  const at = new Date();
  const key = `cost:${monthKey(at)}:${at.toISOString()}:${randomToken(4)}`;
  const base = { recipe: id, host: recipe.credit?.site || "", model, purpose: "judge", at: at.toISOString() };
  await env.CHOP.put(key, "1", { metadata: { ...base, usd: reserve, reserved: true } });
  try {
    const r = await judgeWithModel(client, model, content);
    const u = r.usage || {};
    await env.CHOP.put(key, "1", { metadata: { ...base, model: r.model, usd: r.usd, in: u.input_tokens || 0, out: u.output_tokens || 0,
      cr: u.cache_read_input_tokens || 0, cw: u.cache_creation_input_tokens || 0, ok: true } });
    return { id, model: r.model, usd: r.usd, grade: r.grade };
  } catch (e) {
    await env.CHOP.put(key, "1", { metadata: { ...base, purpose: "judge-failed", usd: e.usd ?? reserve, reserved: e.usd === undefined, why: String(e.message).slice(0, 120) } });
    throw e;
  }
}

// ---------- saved recipes (shared by every paired device) ----------

const SAVED_ID = /^[\w-]{1,40}$/;

// One KV key per saved recipe ("fav:<id>", the time in its metadata), so two devices saving at once never
// overwrite each other. The older single-list key is moved over on first read.
export async function savedList(env) {
  const legacy = await env.CHOP.get("saved:list", "json");
  if (Array.isArray(legacy)) {
    for (const x of legacy.slice(0, 500)) if (x && SAVED_ID.test(String(x.id))) await setSaved(env, String(x.id), true, x.at);
    await env.CHOP.delete("saved:list");
  }
  const out = [];
  let cursor;
  do {
    const page = await env.CHOP.list({ prefix: "fav:", cursor });
    for (const k of page.keys) out.push({ id: k.name.slice(4), at: (k.metadata && k.metadata.at) || "" });
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && out.length < 1000);
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 500);
}

export async function setSaved(env, id, on, at = null) {
  if (!SAVED_ID.test(String(id))) return false;
  if (on) {
    const when = String(at || new Date().toISOString()).slice(0, 30);
    await env.CHOP.put(`fav:${id}`, when, { metadata: { at: when } });
  } else {
    await env.CHOP.delete(`fav:${id}`);
  }
  return true;
}

// ---------- fetch test ----------

export async function fetchTest(env, urls, deps = {}) {
  const fetchPage = deps.fetchPage || ((u) => safeFetch(u, { ownHost: env.OWN_HOST || "" }));
  const out = [];
  const list = urls.slice(0, 25);
  for (let i = 0; i < list.length; i += 4) {
    const batch = await Promise.all(list.slice(i, i + 4).map(async (u) => {
      const started = Date.now();
      try {
        const page = await fetchPage(u);
        const node = findRecipeNode(jsonLdBlocks(page.html));
        const src = node ? sourceFromJsonLd(node, page.url) : null;
        return { url: u, ok: true, status: page.status, kb: Math.round(page.bytes / 1024), ms: page.ms, hops: page.hops, jsonld: !!node,
          title: src ? src.title.slice(0, 80) : null, ingredients: src ? src.ingredient_lines.length : 0, steps: src ? src.instructions.length : 0,
          text_ok: !node && pageText(page.html) !== null };
      } catch (e) {
        return { url: u, ok: false, status: e.status || 0, ms: Date.now() - started, error: String(e.reason || e.message).slice(0, 120) };
      }
    }));
    out.push(...batch);
  }
  return out;
}

// ---------- router ----------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/.well-known/assetlinks.json") return assetLinks(env);
    if (url.pathname.startsWith("/art/")) return request.method === "GET" ? serveArt(env, url.pathname) : err(405, "Read only.");
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    // Same-origin only: a browser sends Origin on cross-site requests; refuse any that is not ours.
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return err(403, "Cross-site requests are refused.");
    try {
      if (url.pathname === "/api/health") return json({ ok: true });
      if (url.pathname === "/api/pair" && request.method === "POST") return await handlePair(request, env);
      const device = await deviceFor(request, env);
      if (!device) return err(401, "This device is not paired.");
      if (url.pathname === "/api/me" && request.method === "DELETE") {
        await env.CHOP.delete(device.key);
        return json({ unpaired: true });
      }
      if (url.pathname === "/api/me") {
        const spent = await monthSpend(env);
        return json({ device: device.name, ai: env.ANTHROPIC_API_KEY ? "claude" : "stub", month_spend_usd: spent, cap_usd: capUsd(env) });
      }
      const am = url.pathname.match(/^\/api\/recipes\/([\w-]{1,40})\/(art|hero)$/);
      if (am && request.method === "POST") {
        if (am[2] === "hero") {
          if (!device.operator) return err(403, "Photo backfill runs from the laptop only.");
          return json(await backfillHero(env, am[1]));
        }
        // One drawing run per recipe at a time; it finishes even if the app goes to the background.
        const lock = `artlock:${am[1]}`;
        if (await env.CHOP.get(lock)) return json({ id: am[1], busy: true, have: [], made: [], failed: [] });
        await env.CHOP.put(lock, "1", { expirationTtl: 300 });
        const run = artForRecipe(env, am[1]).finally(() => env.CHOP.delete(lock).catch(() => {}));
        if (ctx && ctx.waitUntil) ctx.waitUntil(run.catch(() => {}));
        return json(await run);
      }
      if (url.pathname === "/api/import" && request.method === "POST") {
        let body;
        try { body = await request.json(); } catch { return err(400, "Send JSON."); }
        if (!device.operator && !(await importRateOk(env))) return err(429, "Import limit reached for this hour.");
        try {
          const res = await importRecipe(env, { url: body.url, force: !!body.force, compare: !!body.compare && !!device.operator });
          return json(res);
        } catch (e) {
          if (e instanceof FetchRefused) return err(422, e.reason, { kind: "fetch" });
          throw e;
        }
      }
      if (url.pathname === "/api/recipes" && request.method === "GET") return json({ recipes: await libraryIndex(env) });
      const rm = url.pathname.match(/^\/api\/recipes\/([0-9a-f]{16})(\/checks|\/alt)?$/);
      if (rm) {
        const id = rm[1];
        if (rm[2] === "/alt" && request.method === "GET") return json((await env.CHOP.get(`alt:${id}`, "json")) || { none: true });
        const recipe = await env.CHOP.get(`recipe:${id}`, "json");
        if (!recipe) return err(404, "No such recipe.");
        if (!rm[2] && request.method === "GET") return json(recipe);
        if (!rm[2] && request.method === "DELETE") {
          await env.CHOP.delete(`recipe:${id}`);
          await env.CHOP.delete(`src:${id}`);
          await env.CHOP.delete(`hero:${id}`);
          if (heroKey(recipe.image)) await env.CHOP.delete(heroKey(recipe.image));
          await setSaved(env, id, false);
          await env.CHOP.put("recipes:index", JSON.stringify((await libraryIndex(env)).filter((r) => r.id !== id)));
          return json({ deleted: id });
        }
        if (!rm[2] && request.method === "PATCH") {
          let body;
          try { body = await request.json(); } catch { return err(400, "Send JSON."); }
          const list = Array.isArray(body && body.edits) ? body.edits.slice(0, 10) : [body || {}];
          let fixed = recipe;
          try { for (const e of list) fixed = applyEdit(fixed, e || {}); } catch (e) { return err(400, String(e.message).slice(0, 120)); }
          await saveRecipe(env, fixed);
          return json(fixed);
        }
        if (rm[2] === "/checks" && request.method === "PUT") {
          const body = await request.json();
          // {add: [...]} merges into the server's list, so a device with an old copy never erases another's checks.
          const incoming = Array.isArray(body.add) ? body.add : Array.isArray(body.confirmed) ? body.confirmed : [];
          recipe.confirmed = [...new Set([...(recipe.confirmed || []), ...incoming.map((c) => String(c).slice(0, 80))])].slice(0, 200);
          await saveRecipe(env, recipe);
          return json({ confirmed: recipe.confirmed });
        }
      }
      if (url.pathname === "/api/saved" && request.method === "GET") return json({ saved: await savedList(env) });
      const sm = url.pathname.match(/^\/api\/saved\/([\w-]{1,40})$/);
      if (sm && (request.method === "PUT" || request.method === "DELETE")) {
        await setSaved(env, sm[1], request.method === "PUT");
        return json({ id: sm[1], saved: request.method === "PUT" });
      }
      if (url.pathname === "/api/judge" && request.method === "POST") {
        if (!device.operator) return err(403, "The judge runs from the laptop only.");
        let body;
        try { body = await request.json(); } catch { return err(400, "Send JSON."); }
        try {
          return json(await judgeRecipe(env, String(body.id || ""), body.model === "sonnet" ? "sonnet" : "haiku"));
        } catch (e) {
          if (e instanceof FetchRefused) return err(422, e.reason);
          return err(502, `Judge failed: ${String(e.message).slice(0, 100)}`);
        }
      }
      if (url.pathname === "/api/costs") {
        const rows = await monthCosts(env);
        return json({ month: monthKey(), cap_usd: capUsd(env), spent_usd: rows.reduce((s, r) => s + (r.usd || 0), 0), rows });
      }
      if (url.pathname === "/api/fetch-test" && request.method === "POST") {
        if (!device.operator) return err(403, "The fetch test runs from the laptop only.");
        const body = await request.json();
        return json({ results: await fetchTest(env, Array.isArray(body.urls) ? body.urls.map(String) : []) });
      }
      return err(404, "No such endpoint.");
    } catch (e) {
      // Coarse errors only: never request bodies, internals or the key.
      if (/free usage limit|limit exceeded for the day|daily limit/i.test(String(e && e.message))) {
        return err(503, "The server has used today's free storage writes. Reading still works; saving works again after 4 PM Pacific.");
      }
      return err(500, "Something went wrong on the server.");
    }
  },
};
