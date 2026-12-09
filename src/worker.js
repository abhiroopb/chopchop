// Chop Chop Worker. The app shell is public static files; every /api call except pairing needs a paired device.
// Private prototype (milestone 0): no accounts, no sign-ups. Devices pair once with a one-time code from the laptop.
import { FetchRefused, checkUrl, fetchImage, jsonLdBlocks, normalizeUrl, pageText, safeFetch } from "./safe-fetch.js";
import { ensureArt, serveArt } from "./artlib.js";
import { Store, WritesPaused } from "./store.js";
import { DEVICES_MOVED, MIGRATE_STEPS, migrateStep } from "./migrate.js";
import { recipeArtKeys } from "../public/js/core/artkeys.js";
import { MODELS, maxTokensFor, makeClient, retryHint, rewriteWithModel, userContent, worstCaseUsd } from "./ai.js";
import { judgeContent, judgeWithModel, judgeWorstCaseUsd } from "./judge.js";
import { applyEdit, decodeEntities, findRecipeNode, imageOf, openChecks, sanitizeRecipe, sourceFromJsonLd, stubRewrite, validateRecipe } from "../public/js/core/recipe.js";

// The monthly AI budget the Worker enforces itself: a hard cap set by MONTHLY_CAP_USD in wrangler.toml.
export const DEFAULT_CAP_USD = 20;
// Kept unspent below the cap: two devices importing at the same moment each check the spend before either has
// written its reservation. Half a dollar covers several worst-case calls.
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

// ---------- storage ----------

export { WritesPaused };

/** WRITES = "off" in wrangler.toml pauses every database write except unpairing (see store.js). */
export function writesPaused(env) {
  return String(env.WRITES || "").toLowerCase() === "off";
}

/** The request's store, made once per env. */
export function storeOf(env) {
  if (!env.store) env.store = new Store(env.DB, { writes: !writesPaused(env) });
  return env.store;
}

// ---------- auth ----------

async function deviceFor(request, env) {
  const auth = request.headers.get("authorization") || "";
  const m = auth.match(/^Bearer ([A-Za-z0-9_-]{30,100})$/);
  if (!m) return null;
  const store = storeOf(env);
  const id = await sha256hex(m[1]);
  let dev = await store.device(id);
  // While the old KV namespace is still bound and the device copy has not finished, a device not copied yet is read
  // from it and copied, so no paired device is logged out by the move. After the copy, D1 alone decides.
  if (!dev && env.LEGACY_KV && !(await store.flag(DEVICES_MOVED))) {
    const old = await env.LEGACY_KV.get(`dev:${id}`, "json");
    if (old) {
      dev = { name: old.name, paired: old.paired, seen: old.seen, operator: !!old.operator };
      try { await store.putDevice(id, dev, old.operator ? 3600 : DEVICE_TTL_S); } catch { /* read-only: copied by the migration */ }
    }
  }
  if (!dev) return null;
  // Sliding expiry: refresh at most once a day, so a device in use never expires and a lost one does.
  if (!dev.operator && (!dev.seen || Date.now() - Date.parse(dev.seen) > 86400000)) {
    // Best effort: a refused write (read-only mode, a storage limit) must never lock a paired device out of reading.
    try {
      await store.touchDevice(id, new Date().toISOString(), DEVICE_TTL_S);
      await store.sweep(); // at most once a day per device: clear lapsed codes, counters and flags
    } catch { /* next request */ }
  }
  return { ...dev, id };
}

async function handlePair(request, env) {
  const store = storeOf(env);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const failKey = `pairfail:${await sha256hex(ip)}`;
  if ((await store.count(failKey)) >= 20) return err(429, "Too many pairing attempts. Try again in an hour.");
  let body;
  try { body = await request.json(); } catch { return err(400, "Send JSON."); }
  const code = String(body.code || "").trim();
  const name = String(body.name || "device").replace(/[^\w .'-]/g, "").slice(0, 40) || "device";
  const ok = code.length >= 16 && (await store.usePairCode(await sha256hex(code)));
  if (!ok) {
    await store.bump(failKey, 3600);
    return err(403, "That pairing link is not valid any more. Ask for a new one.");
  }
  const token = randomToken();
  const now = new Date().toISOString();
  await store.putDevice(await sha256hex(token), { name, paired: now, seen: now }, DEVICE_TTL_S);
  return json({ token, name });
}

// ---------- costs and the spend breaker ----------

/** Every cost row this month. */
export async function monthCosts(env, month = monthKey()) {
  return storeOf(env).monthCosts(month);
}

/** This month's spend: one SUM over the month's rows. */
export async function monthSpend(env) {
  return storeOf(env).monthSpend(monthKey());
}

/** A new cost row's id and time fields. */
function newCost() {
  const at = new Date();
  return { id: `${at.toISOString()}:${randomToken(4)}`, month: monthKey(at), at: at.toISOString() };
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
async function meteredRewrite(env, client, model, purpose, source, text, meta, hint = null) {
  const store = storeOf(env);
  const { id, month, at } = newCost();
  const reserve = worstCaseUsd(model, userContent(source, text).length + (hint ? hint.length : 0), maxTokensFor(source, text));
  const base = { ...meta, model, purpose, month, at };
  await store.putCost(id, { ...base, usd: reserve, reserved: true });
  try {
    const r = await rewriteWithModel(client, model, source, text, hint);
    const u = r.usage || {};
    await store.putCost(id, { ...base, model: r.model, usd: r.usd, in: u.input_tokens || 0, out: u.output_tokens || 0,
      cr: u.cache_read_input_tokens || 0, cw: u.cache_creation_input_tokens || 0, ok: r.validation.ok, empty: !!r.validation.empty });
    return r;
  } catch (e) {
    if (e.usd !== undefined) {
      await store.putCost(id, { ...base, model: e.model || model, purpose: `${purpose}-failed`, usd: e.usd,
        in: e.usage?.input_tokens || 0, out: e.usage?.output_tokens || 0, ok: false, why: e.why || String(e.message).slice(0, 120) });
    } else {
      // No usage came back, so the reservation stays as the cost: an overcount, never an undercount.
      await store.putCost(id, { ...base, purpose: `${purpose}-unknown`, usd: reserve, reserved: true, why: String(e.message || e).slice(0, 120) });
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
  return storeOf(env).library();
}

/** The library list's row for one recipe. */
export function recipeSummary(recipe) {
  return { title: recipe.title, site: recipe.credit?.site || "", created_at: recipe.created_at || null,
    updated_at: recipe.updated_at || recipe.created_at || null, steps: (recipe.steps || []).length, flags: openChecks(recipe) };
}

async function saveRecipe(env, recipe) {
  recipe.updated_at = new Date().toISOString();
  await storeOf(env).putRecipe(recipe, recipeSummary(recipe));
}

// ---------- import ----------

async function importRateOk(env) {
  const store = storeOf(env);
  const key = `rate:${new Date().toISOString().slice(0, 13)}`;
  return (await store.bump(key, 7200)) <= IMPORTS_PER_HOUR;
}

const usable = (r) => r && !r.validation.empty;
const problems = (v) => v.missing.length + (v.unplaced || []).length + v.doubled.length + (v.short || []).length + v.unknown_refs.length
  + v.bad_placeholders.length + (v.dropped_temps || []).length + (v.uncovered_steps || []).length;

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
  const store = storeOf(env);
  const existing = await store.recipe(id);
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
          // The retry is told what the first rewrite got wrong, from the validator's findings only.
          const hint = usable(result) ? retryHint(result.validation, result.recipe, source) : null;
          const better = await meteredRewrite(env, client, MODELS.sonnet, "escalation", source, text, meta, hint);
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
        await store.putAlt(id, { model: alt.model, usd: alt.usd, validation: alt.validation, recipe: alt.recipe, at: new Date().toISOString() });
      } catch { /* logged by meteredRewrite */ }
    }
  }

  const r = checkTipSources(result.recipe, source, text);
  const usdTotal = await store.recipeSpend(monthKey(), id);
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
  if (existing && heroToken(existing.image) && existing.image !== recipe.image) await store.deletePhoto(heroToken(existing.image));
  await saveRecipe(env, recipe);
  // The source as read, so the quality judge can compare the rewrite with it later without fetching again.
  await store.putSource(id, { source, text: text ? text.slice(0, 30000) : null });
  return { recipe, cached: false };
}

// ---------- photos and the picture library ----------

/** The page's og:image, for pages with no recipe data. */
export function ogImage(html, base) {
  const m = String(html).match(/<meta[^>]+(?:property|name)=["']og:image(?::url)?["'][^>]*>/i);
  const c = m && m[0].match(/content=["']([^"']{1,600})["']/i);
  return c ? imageOf(c[1], base) : "";
}

/** Copy the recipe's own photo into the store, so the app serves it from its own host and offline. Returns its path or "". */
export async function attachHero(env, id, imageUrl, deps = {}) {
  const get = deps.fetchImage || ((u) => fetchImage(u, { ownHost: env.OWN_HOST || "" }));
  try {
    const { bytes, type } = await get(imageUrl);
    if (!bytes || !bytes.byteLength) return "";
    const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (!(await storeOf(env).putPhoto(token, bytes, type, id))) return "";
    return `/art/hero/${token}`;
  } catch (e) {
    if (e instanceof WritesPaused) throw e;
    return "";
  }
}

export const HERO_PATH = /^\/art\/hero\/[0-9a-f]{32}$/;

/** The photo token behind a recipe's photo path, or null. */
function heroToken(image) {
  return HERO_PATH.test(image || "") ? image.slice(10) : null;
}

/** Operator: find and store the photo for a recipe imported before photos were kept. */
export async function backfillHero(env, id, deps = {}) {
  const recipe = await storeOf(env).recipe(id);
  if (!recipe) throw new FetchRefused("No such recipe.");
  // A photo path only counts when its photo is really stored (one skipped in the move to D1 is fetched again).
  if (HERO_PATH.test(recipe.image || "") && (await storeOf(env).photo(heroToken(recipe.image)))) return { id, image: recipe.image, already: true };
  const fetchPage = deps.fetchPage || ((u) => safeFetch(u, { ownHost: env.OWN_HOST || "" }));
  const page = await fetchPage(recipe.credit?.url || "");
  const node = findRecipeNode(jsonLdBlocks(page.html));
  const url = (node && imageOf(node.image, page.url)) || ogImage(page.html, page.url);
  const image = url ? await attachHero(env, id, url, deps) : "";
  if (image) {
    recipe.image = image;
    await saveRecipe(env, recipe);
  } else if (recipe.image) {
    delete recipe.image; // a dead photo link: the last screen shows the drawn dish instead
    await saveRecipe(env, recipe);
  }
  return { id, image, found: !!url };
}

/** Write one cost-log entry (or replace the one with this id); returns its id. */
async function logCost(env, meta, id = null) {
  const row = newCost();
  await storeOf(env).putCost(id || row.id, { month: row.month, at: row.at, ...meta });
  return id || row.id;
}

/** Make the missing pictures one recipe needs. Paired devices only; every drawing is metered under the cap. */
export async function artForRecipe(env, id, deps = {}) {
  const recipe = await storeOf(env).recipe(id);
  if (!recipe) throw new FetchRefused("No such recipe.");
  const clientFor = deps.clientFor || (async () => (env.ANTHROPIC_API_KEY ? makeClient(env.ANTHROPIC_API_KEY) : null));
  const client = await clientFor();
  const cap = capUsd(env);
  const r = await ensureArt(storeOf(env), recipeArtKeys(recipe), {
    client,
    fitsCap: async (usd) => fitsUnderCap(await monthSpend(env), usd, cap),
    logCost: (meta, key) => logCost(env, { recipe: id, host: recipe.credit?.site || "", ...meta }, key),
  }, deps.max);
  return { id, ...r };
}

// ---------- quality judge (operator test runs) ----------

/** Grade one stored recipe against its stored source. model is "haiku" (default) or "sonnet" for calibration. */
export async function judgeRecipe(env, id, which = "haiku", deps = {}) {
  const store = storeOf(env);
  const recipe = await store.recipe(id);
  const src = await store.source(id);
  if (!recipe || !src) throw new FetchRefused("No stored recipe and source for that id: import it again with force.");
  const clientFor = deps.clientFor || (async () => (env.ANTHROPIC_API_KEY ? makeClient(env.ANTHROPIC_API_KEY) : null));
  const client = await clientFor();
  if (!client) throw new FetchRefused("No AI key on the server.");
  const model = which === "sonnet" ? MODELS.sonnet : MODELS.haiku;
  const content = judgeContent(src.source, src.text, recipe);
  const reserve = judgeWorstCaseUsd(model, content.length);
  if (!fitsUnderCap(await monthSpend(env), reserve, capUsd(env))) throw new FetchRefused("The judge would not fit under this month's cap.");
  const cost = newCost();
  const base = { recipe: id, host: recipe.credit?.site || "", model, purpose: "judge", month: cost.month, at: cost.at };
  await store.putCost(cost.id, { ...base, usd: reserve, reserved: true });
  try {
    const r = await judgeWithModel(client, model, content);
    const u = r.usage || {};
    await store.putCost(cost.id, { ...base, model: r.model, usd: r.usd, in: u.input_tokens || 0, out: u.output_tokens || 0,
      cr: u.cache_read_input_tokens || 0, cw: u.cache_creation_input_tokens || 0, ok: true });
    return { id, model: r.model, usd: r.usd, grade: r.grade };
  } catch (e) {
    await store.putCost(cost.id, { ...base, purpose: "judge-failed", usd: e.usd ?? reserve, reserved: e.usd === undefined, why: String(e.message).slice(0, 120) });
    throw e;
  }
}

// ---------- saved recipes (shared by every paired device) ----------

const SAVED_ID = /^[\w-]{1,40}$/;

// One row per saved recipe, so two devices saving at once never overwrite each other.
export async function savedList(env) {
  return storeOf(env).savedList(500);
}

export async function setSaved(env, id, on, at = null) {
  if (!SAVED_ID.test(String(id))) return false;
  await storeOf(env).setSaved(String(id), on, String(at || new Date().toISOString()).slice(0, 30));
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

// ---------- read-only switch ----------

// WRITES = "off" in wrangler.toml pauses every database write (store.js), for a storage incident or a migration.
// Reads, the library and cook mode still work, and a lost device can still be unpaired.
const PAUSED_MESSAGE = "Saving is paused on the server for now. Reading and cooking still work.";

/** While paused, every /api call that is not a read (or an unpair) stops here, before any page fetch or AI call. */
function pausedRefusal(request, url) {
  if (request.method === "GET" || request.method === "HEAD") return null;
  if (url.pathname === "/api/me" && request.method === "DELETE") return null;
  if (url.pathname === "/api/admin/migrate") return null; // the move to D1 runs while the app is read-only
  return err(503, PAUSED_MESSAGE, { kind: "read-only" });
}

// ---------- router ----------

export default {
  async fetch(request, rawEnv, ctx) {
    const env = { ...rawEnv }; // storeOf() keeps this request's store on the copy
    const url = new URL(request.url);
    if (url.pathname === "/.well-known/assetlinks.json") return assetLinks(env);
    if (url.pathname.startsWith("/art/")) return request.method === "GET" ? serveArt(storeOf(env), url.pathname) : err(405, "Read only.");
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    // Same-origin only: a browser sends Origin on cross-site requests; refuse any that is not ours.
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return err(403, "Cross-site requests are refused.");
    if (writesPaused(rawEnv)) {
      const refused = pausedRefusal(request, url);
      if (refused) return refused;
    }
    try {
      if (url.pathname === "/api/health") return json({ ok: true });
      if (url.pathname === "/api/pair" && request.method === "POST") return await handlePair(request, env);
      const device = await deviceFor(request, env);
      if (!device) return err(401, "This device is not paired.");
      if (url.pathname === "/api/me" && request.method === "DELETE") {
        if (env.LEGACY_KV) await env.LEGACY_KV.delete(`dev:${device.id}`).catch(() => {}); // KV first: no window to come back
        await storeOf(env).deleteDevice(device.id);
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
          try {
            return json(await backfillHero(env, am[1]));
          } catch (e) {
            if (e instanceof FetchRefused) return err(422, e.reason, { kind: "fetch" }); // the site refused the page
            throw e;
          }
        }
        // One drawing run per recipe at a time; it finishes even if the app goes to the background.
        const lock = `artlock:${am[1]}`;
        if (!(await storeOf(env).lock(lock, 300))) return json({ id: am[1], busy: true, have: [], made: [], failed: [] });
        const run = artForRecipe(env, am[1]).finally(() => storeOf(env).clearFlag(lock).catch(() => {}));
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
        if (rm[2] === "/alt" && request.method === "GET") return json((await storeOf(env).alt(id)) || { none: true });
        const recipe = await storeOf(env).recipe(id);
        if (!recipe) return err(404, "No such recipe.");
        if (!rm[2] && request.method === "GET") return json(recipe);
        if (!rm[2] && request.method === "DELETE") {
          await storeOf(env).deleteRecipe(id, heroToken(recipe.image));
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
      if (url.pathname === "/api/admin/migrate" && request.method === "POST") {
        // The one-time move from Workers KV to D1. Only while the old namespace is bound, and only from the laptop.
        if (!device.operator) return err(403, "The migration runs from the laptop only.");
        if (!env.LEGACY_KV) return err(404, "No such endpoint.");
        // Only while writes are paused: KV still holds what users deleted since, so a re-run with writes on
        // would bring it back.
        if (!writesPaused(rawEnv)) return err(409, "The migration runs only while writes are off (chopchop.py writes off).");
        let body;
        try { body = await request.json(); } catch { return err(400, "Send JSON."); }
        if (!MIGRATE_STEPS.includes(body.step)) return err(400, `step must be one of ${MIGRATE_STEPS.join(", ")}`);
        return json(await migrateStep(env, env.LEGACY_KV, env.DB, body.step, body.cursor ? String(body.cursor) : undefined));
      }
      if (url.pathname === "/api/fetch-test" && request.method === "POST") {
        if (!device.operator) return err(403, "The fetch test runs from the laptop only.");
        const body = await request.json();
        return json({ results: await fetchTest(env, Array.isArray(body.urls) ? body.urls.map(String) : []) });
      }
      return err(404, "No such endpoint.");
    } catch (e) {
      // Coarse errors only: never request bodies, internals or the key.
      if (e instanceof WritesPaused) {
        return err(503, PAUSED_MESSAGE, { kind: "read-only" });
      }
      if (/free usage limit|limit exceeded for the day|daily limit|exceeded.*(rows|limit)/i.test(String(e && e.message))) {
        return err(503, "The server has used today's free storage writes. Reading still works; saving works again after 4 PM Pacific.");
      }
      return err(500, "Something went wrong on the server.");
    }
  },
};
