// The shared picture library: one small SVG per piece of gear, per prepped item (onion / diced) and per finished
// dish, drawn once by Haiku in the app's style and reused by every recipe. Stored in KV as "art:<key>".
// Everything the model writes passes an allowlist sanitizer, and the app shows it through <img>, where SVG cannot
// run script, so a bad drawing can only ever look wrong.
import { MODELS, PRICES, costOf } from "./ai.js";
import { ART_KEY } from "../public/js/core/artkeys.js";

export const ART_MAX_TOKENS = 3000;
export const ART_MAX_BYTES = 24 * 1024;
export const ART_PER_CALL = 24; // the most new drawings one request makes

export const ART_PROMPT = `You draw one small spot illustration for Chop Chop, a cook-mode app with a playful but quiet neubrutalist look.
Return only one SVG element, nothing else: no prose, no code fence.

Rules for every drawing, so the whole set matches:
- <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">. Nothing outside 6..114 on either axis.
- Flat shapes only: path, circle, ellipse, rect, line, polyline, polygon, g. No text, gradients, filters, masks, clip paths, images, styles, scripts or links.
- Every outline is stroke="#111" stroke-width="4" stroke-linejoin="round" stroke-linecap="round". Small details may use stroke-width="2.5".
- One hard offset shadow: before the main shape, the same silhouette filled #111 and moved 4 right and 4 down (transform="translate(4 4)").
- Fills from this palette only, at most 4 per drawing besides #111 and #fff: #FF6B6B coral, #FFD93D yellow, #7BE0C3 mint, #8EC5FF sky, #C4B5FD lilac, #FFC9A8 peach, #F3EEE3 cream, #E2553F tomato, #FF9F43 orange, #3DAA5C herb green, #B5651D brown, #7B3F00 dark brown, #5A5A5A iron, #C8D3DA steel.
  Use the real colour of the food when one is close (a lemon is #FFD93D, a red onion is #C4B5FD with #E2553F, butter is #FFE08A is not allowed: use #FFD93D).
- Transparent background. The subject is centred, large and readable at 48 pixels: a few bold shapes, not many fine ones.
- Prepped food: show the item in the state named, on a small cream board or in a small white bowl, so the cook sees what it looks like:
  diced = small even cubes; minced = a little heap of tiny bits; chopped = rough uneven pieces; sliced = rounds or strips fanned out; julienned = thin matchsticks;
  grated = a fluffy heap of short shreds; zested = fine curls beside the fruit; juiced = a half fruit and a small jug of juice; crushed = flattened pieces;
  wedges = wedges; ground or a powder = a small bowl with a mound; melted = a liquid pool in a small pan; softened = a block with a soft dent;
  beaten = a bowl of smooth liquid with a fork; drained = pieces in a small sieve; peeled = the item with a peel strip beside it; torn = ragged pieces;
  whole = the item as it comes (a liquid in a small bottle or jug, a dry ingredient in a small bowl or bag, a fresh item whole).
- Gear: the tool on its own, side view or three-quarter view, as a cook would recognise it.
- A finished dish: the dish plated, seen at a three-quarter angle, on a plate or in a bowl that suits it.`;

const ELEMENTS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);
const ATTRS = new Set(["d", "cx", "cy", "r", "rx", "ry", "x", "y", "width", "height", "x1", "y1", "x2", "y2", "points",
  "fill", "stroke", "stroke-width", "stroke-linejoin", "stroke-linecap", "opacity", "fill-opacity", "stroke-opacity",
  "transform", "fill-rule"]);
const NUMERIC = /^[0-9.eE\s,+-]{1,4000}$/;
const GEOMETRY = new Set(["d", "points", "r", "rx", "width", "x2"]);
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\seE+-]{1,8000}$/;
const COLOUR = /^(#[0-9a-fA-F]{3,8}|none|white|black|transparent|currentColor)$/;
const KEYWORD = /^(round|miter|bevel|butt|square|evenodd|nonzero)$/;
const TRANSFORM = /^((translate|rotate|scale|matrix|skewX|skewY)\([-+0-9.eE\s,]{1,80}\)\s*){1,4}$/;

function okValue(name, v) {
  if (name === "d") return PATH.test(v);
  if (name === "fill" || name === "stroke") return COLOUR.test(v);
  if (name === "stroke-linejoin" || name === "stroke-linecap" || name === "fill-rule") return KEYWORD.test(v);
  if (name === "transform") return TRANSFORM.test(v);
  return NUMERIC.test(v);
}

/**
 * Rebuild the model's SVG from allowed elements and attributes only. Text nodes, comments, unknown tags and
 * any attribute outside the list are dropped. Returns null when nothing drawable is left.
 */
export function sanitizeSvg(raw) {
  const text = String(raw || "");
  const start = text.search(/<svg[\s>]/i);
  const end = text.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < start) return null;
  const body = text.slice(start, end + 6);
  const out = [];
  const stack = [];
  let shapes = 0;
  const tag = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let m;
  while ((m = tag.exec(body))) {
    const [, closing, nameRaw, attrText, selfClose] = m;
    const name = nameRaw.toLowerCase();
    if (!ELEMENTS.has(name)) continue;
    if (closing) {
      const i = stack.lastIndexOf(name);
      if (i >= 0) { while (stack.length > i) out.push(`</${stack.pop()}>`); }
      continue;
    }
    if (name === "svg") {
      if (stack.length) continue; // no nested svg
      out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">');
      stack.push("svg");
      continue;
    }
    if (!stack.length) continue;
    const attrs = [];
    const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = re.exec(attrText))) {
      const an = a[1].toLowerCase();
      const v = (a[2] ?? a[3] ?? "").trim();
      if (ATTRS.has(an) && okValue(an, v)) attrs.push(`${an}="${v}"`);
    }
    if (name !== "g" && attrs.some((x) => GEOMETRY.has(x.split("=")[0]))) shapes++;
    out.push(`<${name}${attrs.length ? " " + attrs.join(" ") : ""}${selfClose ? "/>" : ">"}`);
    if (!selfClose) stack.push(name);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  const svg = out.join("");
  if (!shapes || !svg.startsWith("<svg") || svg.length > ART_MAX_BYTES) return null;
  return svg;
}

export function artWorstCaseUsd(model = MODELS.haiku) {
  const p = PRICES[model];
  return (1500 * Math.max(p.in, p.cache_write) + ART_MAX_TOKENS * p.out) / 1e6;
}

function describe(item) {
  const [kind, slug] = item.key.split("/");
  if (kind === "gear") return `Gear: ${item.label || slug.replace(/-/g, " ")}.`;
  if (kind === "dish") return `A finished dish: ${item.label || slug.replace(/-/g, " ")}.`;
  const [what, cut] = slug.split("--");
  return `Prepped food: ${what.replace(/-/g, " ")}, ${cut || "whole"}.${item.category ? ` (It is a ${item.category}.)` : ""}`;
}

/** One drawing. Returns {svg, usage, usd, model}, or throws with usage attached. */
export async function drawWithModel(client, item, model = MODELS.haiku) {
  const response = await client.messages.create({
    model,
    max_tokens: ART_MAX_TOKENS,
    system: [{ type: "text", text: ART_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: describe(item) }],
    output_config: { effort: "low" },
  });
  const usedModel = response.model && PRICES[response.model] ? response.model : model;
  const usd = costOf(usedModel, response.usage);
  const text = (response.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const svg = sanitizeSvg(text);
  if (!svg) { const e = new Error("the drawing was not usable SVG"); e.usage = response.usage; e.usd = usd; e.model = usedModel; throw e; }
  return { svg, usage: response.usage, usd, model: usedModel };
}

/**
 * Make the drawings that are missing, at most `max`, four at a time, each metered under the monthly cap.
 * deps: { client, fitsCap(usd) -> Promise<bool>, logCost(meta) -> Promise<void> }.
 * Returns { have: [keys], made: [keys], failed: [keys], skipped: n, usd }.
 */
export async function ensureArt(env, items, deps, max = ART_PER_CALL) {
  const wanted = [...new Map(items.filter((i) => i && ART_KEY.test(i.key)).map((i) => [i.key, i])).values()].slice(0, 200);
  const exists = await Promise.all(wanted.map((i) => env.CHOP.get(`art:${i.key}`).then((v) => v !== null)));
  const have = wanted.filter((_, n) => exists[n]).map((i) => i.key);
  // A key that failed in the last day is not paid for again until its marker expires.
  const failedLately = await Promise.all(wanted.map((i, n) => (exists[n] ? false : env.CHOP.get(`artfail:${i.key}`).then((v) => v !== null))));
  const missing = wanted.filter((_, n) => !exists[n] && !failedLately[n]);
  let todo = deps.client ? missing.slice(0, max) : [];
  const made = [];
  const failed = [];
  let usd = 0;
  // One cost entry per batch (reserved at the worst case, then settled), to stay well inside KV's daily writes.
  const reserve = artWorstCaseUsd() * todo.length;
  if (todo.length && !(await deps.fitsCap(reserve))) { failed.push(...todo.map((i) => i.key)); todo = []; }
  if (!todo.length) return { have, made, failed, skipped: missing.length - failed.length, usd };
  const key = await deps.logCost({ purpose: "art", count: todo.length, model: MODELS.haiku, usd: reserve, reserved: true });
  const tokens = { in: 0, out: 0, cr: 0, cw: 0 };
  let model = MODELS.haiku;
  for (let i = 0; i < todo.length; i += 4) {
    await Promise.all(todo.slice(i, i + 4).map(async (item) => {
      try {
        const r = await drawWithModel(deps.client, item);
        const u = r.usage || {};
        tokens.in += u.input_tokens || 0; tokens.out += u.output_tokens || 0;
        tokens.cr += u.cache_read_input_tokens || 0; tokens.cw += u.cache_creation_input_tokens || 0;
        model = r.model;
        await env.CHOP.put(`art:${item.key}`, r.svg, { metadata: { at: new Date().toISOString(), model: r.model, label: String(item.label || "").slice(0, 80) } });
        usd += r.usd;
        made.push(item.key);
      } catch (e) {
        // A call with no usage back is counted at its worst case: an overcount, never an undercount.
        usd += e.usd ?? artWorstCaseUsd();
        failed.push(item.key);
        try { await env.CHOP.put(`artfail:${item.key}`, "1", { expirationTtl: 86400 }); } catch { /* best effort */ }
      }
    }));
  }
  await deps.logCost({ purpose: "art", count: todo.length, made: made.length, failed: failed.length, model, usd, ...tokens, ok: !failed.length }, key);
  return { have: [...have, ...made], made, failed, skipped: missing.length - todo.length, usd };
}

const SVG_HEADERS = {
  "content-type": "image/svg+xml; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
  "x-content-type-options": "nosniff",
  "cache-control": "public, max-age=86400",
};

/** GET /art/<kind>/<slug>.svg and /art/hero/<recipe id>: public, read only, nothing is ever made here. */
export async function serveArt(env, pathname) {
  const m = pathname.match(/^\/art\/(gear|mise|dish)\/([a-z0-9-]{1,60})\.svg$/);
  if (m) {
    const svg = await env.CHOP.get(`art:${m[1]}/${m[2]}`);
    return svg ? new Response(svg, { headers: SVG_HEADERS }) : new Response("Not drawn yet.", { status: 404, headers: { "cache-control": "no-store" } });
  }
  // Photos sit under a random token, never the recipe id: the id is a hash of the recipe's link, so anyone could
  // otherwise test whether a given recipe is in this library.
  const h = pathname.match(/^\/art\/hero\/([0-9a-f]{32})$/);
  if (h) {
    const got = await env.CHOP.getWithMetadata(`hero:${h[1]}`, "arrayBuffer");
    if (!got || !got.value) return new Response("No photo.", { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(got.value, { headers: { "content-type": got.metadata?.type || "image/jpeg", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'", "cache-control": "public, max-age=604800" } });
  }
  return new Response("Not found.", { status: 404 });
}
