// Fetch a recipe page safely from the Worker (plan: "Fetching safely").
// A Worker cannot see the address a hostname resolves to, so: redirects off and re-checked per hop (max 3),
// http and https on default ports only, no raw IP addresses in any form, no internal-looking names,
// never the app's own host, 2 MB and 10 seconds per page.

export const MAX_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_MS = 10000;
export const MAX_HOPS = 3;

const BLOCKED_SUFFIXES = [".local", ".internal", ".localhost", ".lan", ".home", ".corp", ".intranet", ".workers.dev", ".pages.dev"];
const TRACKING = /^(utm_[a-z]+|fbclid|gclid|dclid|mc_cid|mc_eid|igshid|si|ref|ref_src|_ga|yclid|msclkid)$/i;

export class FetchRefused extends Error {
  constructor(reason, status = 0) {
    super(reason);
    this.reason = reason;
    this.status = status;
  }
}

function isIpLike(host) {
  const h = host.replace(/^\[|\]$/g, "");
  if (h.includes(":")) return true; // IPv6 in any form
  if (/^[0-9.]+$/.test(h)) return true; // dotted or bare decimal IPv4
  if (/^0x[0-9a-f]+$/i.test(h)) return true; // hex IPv4
  if (/^[0-9a-fx.]+$/i.test(h) && /\d/.test(h) && h.split(".").every((p) => /^(0x[0-9a-f]+|\d+)$/i.test(p))) return true;
  return false;
}

/** Check one URL against the fetch rules. Returns a URL object or throws FetchRefused. */
export function checkUrl(raw, ownHost = "") {
  let url;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    throw new FetchRefused("not a web address");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new FetchRefused("only http and https links");
  if (url.username || url.password) throw new FetchRefused("links with a sign-in are refused");
  if (url.port && !["80", "443"].includes(url.port)) throw new FetchRefused("only the standard web ports");
  const host = url.hostname.toLowerCase();
  // A trailing dot ("localhost.") names the same host and would slip past the suffix checks.
  if (host.endsWith(".")) throw new FetchRefused("names ending in a dot are refused");
  if (!host || isIpLike(host)) throw new FetchRefused("raw IP addresses are refused");
  // Wildcard DNS names that embed an address (127.0.0.1.nip.io, 10-0-0-1.sslip.io).
  if (/(^|[.-])\d{1,3}[.-]\d{1,3}[.-]\d{1,3}[.-]\d{1,3}([.-]|$)/.test(host)) throw new FetchRefused("names that embed an IP address are refused");
  if (!host.includes(".") || host === "localhost") throw new FetchRefused("internal names are refused");
  if (BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) throw new FetchRefused("internal or app-hosting names are refused");
  if (ownHost && (host === ownHost || host.endsWith(`.${ownHost}`))) throw new FetchRefused("the app's own address");
  if (String(raw).length > 2048) throw new FetchRefused("link too long");
  return url;
}

/** The cache and library key for a link: tracking parameters and the fragment dropped. */
export function normalizeUrl(raw) {
  const url = new URL(raw);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) url.port = "";
  let s = url.toString();
  if (s.endsWith("?")) s = s.slice(0, -1);
  return s;
}

async function readCapped(response, max) {
  return new TextDecoder("utf-8", { fatal: false }).decode(await readBytes(response, max));
}

async function readBytes(response, max) {
  const reader = response.body && response.body.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      try { await reader.cancel(); } catch { /* already closed */ }
      throw new FetchRefused(`larger than ${Math.round(max / 1048576)} MB`);
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return buf;
}

const BROWSER_HEADERS = {
  "user-agent": "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 ChopChop/0.1",
  accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
  "accept-language": "en-US,en;q=0.8",
};

/**
 * Fetch a page with the rules above. Returns {url, status, html, bytes, ms, hops}.
 * fetchImpl is injectable for tests.
 */
export async function safeFetch(raw, { ownHost = "", fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  let url = checkUrl(raw, ownHost);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      let res;
      try {
        res = await fetchImpl(url.toString(), { redirect: "manual", headers: BROWSER_HEADERS, signal: controller.signal });
      } catch (err) {
        if (controller.signal.aborted) throw new FetchRefused("the site took longer than 10 seconds");
        throw new FetchRefused(`the site could not be reached (${String(err && err.message || err).slice(0, 80)})`);
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get("location");
        if (!loc) throw new FetchRefused("redirect without a target", res.status);
        if (hop === MAX_HOPS) throw new FetchRefused("too many redirects", res.status);
        url = checkUrl(new URL(loc, url).toString(), ownHost);
        continue;
      }
      if (res.status >= 400) throw new FetchRefused(`the site answered ${res.status}`, res.status);
      const type = res.headers.get("content-type") || "";
      if (type && !/html|xml|text\/plain|json/i.test(type)) throw new FetchRefused(`not a web page (${type.split(";")[0]})`, res.status);
      const len = Number(res.headers.get("content-length") || 0);
      if (len > MAX_BYTES) throw new FetchRefused("page larger than 2 MB", res.status);
      const html = await readCapped(res, MAX_BYTES);
      return { url: url.toString(), status: res.status, html, bytes: html.length, ms: Date.now() - started, hops: hop };
    }
    throw new FetchRefused("too many redirects");
  } finally {
    clearTimeout(timer);
  }
}

// 1.4 MB: as base64 that stays under D1's 2 MB row limit (store.js PHOTO_MAX_BASE64).
export const MAX_IMAGE_BYTES = 1400 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|png|webp|avif|gif)$/i;

/**
 * Fetch the recipe's own photo with the same address rules as pages. Raster images only (never SVG, which can
 * carry script), at most 1.4 MB. Returns {bytes, type}.
 */
export async function fetchImage(raw, { ownHost = "", fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  let url = checkUrl(raw, ownHost);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      let res;
      try {
        res = await fetchImpl(url.toString(), { redirect: "manual", signal: controller.signal,
          headers: { ...BROWSER_HEADERS, accept: "image/avif,image/webp,image/jpeg,image/png;q=0.9" } });
      } catch (err) {
        throw new FetchRefused(controller.signal.aborted ? "the image took too long" : "the image could not be reached");
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get("location");
        if (!loc || hop === MAX_HOPS) throw new FetchRefused("image redirect refused", res.status);
        url = checkUrl(new URL(loc, url).toString(), ownHost);
        continue;
      }
      if (res.status >= 400) throw new FetchRefused(`the image answered ${res.status}`, res.status);
      const type = (res.headers.get("content-type") || "").split(";")[0].trim();
      if (!IMAGE_TYPES.test(type)) throw new FetchRefused(`not a photo (${type || "no type"})`, res.status);
      if (Number(res.headers.get("content-length") || 0) > MAX_IMAGE_BYTES) throw new FetchRefused("image larger than 1.4 MB");
      return { bytes: await readBytes(res, MAX_IMAGE_BYTES), type: type.toLowerCase() };
    }
    throw new FetchRefused("too many redirects");
  } finally {
    clearTimeout(timer);
  }
}

/** All JSON-LD blocks on a page, parsed; broken blocks are skipped. */
export function jsonLdBlocks(html) {
  const out = [];
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of String(html || "").matchAll(re)) {
    const text = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, "");
    try {
      out.push(JSON.parse(text));
    } catch {
      try { out.push(JSON.parse(text.replace(/[\u0000-\u001f]+/g, " "))); } catch { /* skip */ }
    }
  }
  return out;
}

/** Visible text of a page for the model fallback: scripts, styles, nav and markup removed. */
export function pageText(html, max = 30000) {
  const s = String(html || "")
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|p|li|h[1-6]|div|tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!s) return null;
  if (s.length <= max) return s;
  // Long blog posts: keep one window around the ingredients list, so cost stays bounded. A page can say
  // "ingredients" in a teaser or sidebar first, so pick the mention followed by the most amount-like lines.
  const at = bestIngredientsAt(s);
  const start = at > 0 ? Math.max(0, at - 3000) : 0;
  return s.slice(start, start + max);
}

const AMOUNT_LINE = /^\s*(?:[-•▢]\s*)?(?:\d|[¼-¾⅓-⅞]|one |two |a pinch|pinch)/i;
const STEP_LINE = /^\s*(?:step\s*)?\d+\s*[.):]\s+[A-Za-z]/i; // "1. Whisk the eggs" is a method step, not an amount
const isAmount = (l) => AMOUNT_LINE.test(l) && !STEP_LINE.test(l);

/**
 * Where the recipe's ingredient list starts: the earliest block of amount lines at least half as dense as the densest
 * one. Candidates are every "ingredients" mention and every amount line, since some recipe cards have no heading.
 * Earliest wins because a recipe comes before its comments, and readers often post their own amount lists there.
 */
export function bestIngredientsAt(text) {
  // One pass: each line's start offset and a running count of amount lines, so scoring a candidate is two binary
  // searches rather than a fresh scan (a hostile page full of amount lines stays linear).
  const lineAt = [];
  const counts = [0];
  let at = 0;
  for (const line of text.split("\n")) {
    lineAt.push(at);
    counts.push(counts[counts.length - 1] + (isAmount(line) ? 1 : 0));
    at += line.length + 1;
  }
  const firstLineFrom = (pos) => { let lo = 0, hi = lineAt.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (lineAt[mid] < pos) lo = mid + 1; else hi = mid; } return lo; };
  // Amount lines starting in [pos, pos + 2500), plus the line pos sits inside when it is one ("Ingredients 2 cups...").
  const score = (pos) => {
    const a = firstLineFrom(pos);
    const inside = a > 0 && lineAt[a - 1] < pos && isAmount(text.slice(pos, lineAt[a] ?? text.length)) ? 1 : 0;
    return counts[firstLineFrom(pos + 2500)] - counts[a] + inside;
  };
  const starts = [...text.matchAll(/\bingredients\b/gi)].map((m) => m.index);
  for (let i = 0; i < lineAt.length; i++) if (counts[i + 1] > counts[i]) starts.push(lineAt[i]);
  const scored = [...new Set(starts)].sort((a, b) => a - b).map((i) => [i, score(i)]);
  const top = scored.reduce((m, [, s]) => (s > m ? s : m), 0);
  if (top < 3) return text.search(/\bingredients\b/i); // a list written "Flour, 2 cups": the heading is the best guess
  const enough = Math.max(Math.min(4, top), Math.ceil(top * 0.5));
  return scored.find(([, s]) => s >= enough)[0];
}
