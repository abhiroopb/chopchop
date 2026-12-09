// The one-time move of Chop Chop's data from Workers KV to D1. Runs inside the Worker, one page at a time, through
// POST /api/admin/migrate (operator only, and only while the old namespace is bound as LEGACY_KV); the laptop drives
// it with `chopchop.py migrate`. It only reads KV and only adds rows (INSERT OR IGNORE), so it can run again safely
// and never overwrites a row the Worker already wrote to D1. Short-lived keys (rate counters, failed-pairing counts,
// drawing locks, failed-drawing markers) are not copied: they lapse within a day anyway.
import { openChecks } from "../public/js/core/recipe.js";
import { PHOTO_MAX_BASE64, toBase64 } from "./store.js";

/** Set when the device step has finished: from then on, devices are read from D1 only. */
export const DEVICES_MOVED = "migrated:devices";

/** Set when the cost step has finished, so the spend cap sees the whole month; `writes on` waits for both markers. */
export const COSTS_MOVED = "migrated:costs";

// The cost log goes right after devices, so the cap never runs on a partial month.
export const MIGRATE_STEPS = ["dev", "cost", "pair", "recipe", "src", "alt", "fav", "saved-legacy", "art", "hero"];

const PREFIX = { dev: "dev:", pair: "pair:", recipe: "recipe:", src: "src:", alt: "alt:", fav: "fav:", art: "art:", hero: "hero:", cost: "cost:" };
// Small pages keep each call inside the free plan's 10 ms of CPU and 50 D1 queries per request.
const PAGE = { hero: 1 }; // one photo (up to 1.5 MB) per call
const DEFAULT_PAGE = 40;
const DEVICE_TTL_MS = 90 * 86400 * 1000;

const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const checksOf = (r) => { try { return openChecks(r); } catch { return 0; } };

async function inParallel(items, n, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += n) out.push(...(await Promise.all(items.slice(i, i + n).map(fn))));
  return out;
}

/** Copy one page of one step. Returns {step, copied, skipped, cursor} with cursor null when the step is done. */
export async function migrateStep(env, kv, db, step, cursor, now = Date.now()) {
  const q = (sql, ...args) => db.prepare(sql).bind(...args);
  const notes = [];
  if (step === "saved-legacy") {
    const list = await kv.get("saved:list", "json");
    const rows = Array.isArray(list) ? list.filter((x) => x && /^[\w-]{1,40}$/.test(String(x.id))).slice(0, 500) : [];
    if (rows.length) await db.batch(rows.map((x) => q("INSERT OR IGNORE INTO saved (id, at) VALUES (?, ?)", String(x.id), String(x.at || "").slice(0, 30))));
    return { step, copied: rows.length, skipped: 0, cursor: null, notes };
  }
  const page = await kv.list({ prefix: PREFIX[step], cursor, limit: PAGE[step] || DEFAULT_PAGE });
  const keys = page.keys;
  const stmts = [];
  let skipped = 0;

  if (step === "cost") {
    // The whole row lives in the key's metadata: no reads needed.
    for (const k of keys) {
      const m = k.name.match(/^cost:(\d{4}-\d{2}):(.+)$/);
      const meta = k.metadata;
      if (!m || !meta) { skipped++; continue; }
      const row = { month: m[1], ...meta };
      stmts.push(q("INSERT OR IGNORE INTO costs (id, month, at, usd, recipe, purpose, meta) VALUES (?, ?, ?, ?, ?, ?, ?)",
        m[2], m[1], String(meta.at || ""), Number(meta.usd) || 0, meta.recipe || null, meta.purpose || null, JSON.stringify(row)));
    }
  } else if (step === "fav") {
    for (const k of keys) {
      const id = k.name.slice(4);
      if (!/^[\w-]{1,40}$/.test(id)) { skipped++; continue; }
      stmts.push(q("INSERT OR IGNORE INTO saved (id, at) VALUES (?, ?)", id, String((k.metadata && k.metadata.at) || "").slice(0, 30)));
    }
  } else {
    const values = await inParallel(keys, 20, async (k) => {
      if (step === "hero" || step === "art") return kv.getWithMetadata(k.name, step === "hero" ? "arrayBuffer" : "text");
      return { value: await kv.get(k.name), metadata: null };
    });
    keys.forEach((k, n) => {
      const { value, metadata } = values[n] || {};
      const rest = k.name.slice(PREFIX[step].length);
      if (value === null || value === undefined) { skipped++; return; }
      if (step === "dev") {
        const dev = parse(value);
        const expires = k.expiration ? k.expiration * 1000 : now + DEVICE_TTL_MS;
        if (!dev || expires <= now || !/^[0-9a-f]{64}$/.test(rest)) { skipped++; return; }
        stmts.push(q("INSERT OR IGNORE INTO devices (id, name, paired, seen, operator, expires) VALUES (?, ?, ?, ?, ?, ?)",
          rest, String(dev.name || "device"), String(dev.paired || ""), dev.seen || null, dev.operator ? 1 : 0, expires));
      } else if (step === "pair") {
        const pair = parse(value);
        const expires = pair ? Date.parse(pair.expires) : NaN;
        if (!pair || !(pair.uses > 0) || !(expires > now)) { skipped++; return; }
        stmts.push(q("INSERT OR IGNORE INTO pair_codes (id, uses, expires) VALUES (?, ?, ?)", rest, pair.uses, expires));
      } else if (step === "recipe") {
        const r = parse(value);
        if (!r || !r.id) { skipped++; return; }
        stmts.push(q("INSERT OR IGNORE INTO recipes (id, title, site, created_at, updated_at, steps, flags, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          r.id, r.title || null, r.credit?.site || "", r.created_at || null, r.updated_at || r.created_at || null,
          (r.steps || []).length, checksOf(r), value));
      } else if (step === "src" || step === "alt") {
        if (!parse(value)) { skipped++; return; }
        stmts.push(q(`INSERT OR IGNORE INTO ${step === "src" ? "sources" : "alts"} (id, body) VALUES (?, ?)`, rest, value));
      } else if (step === "art") {
        stmts.push(q("INSERT OR IGNORE INTO art (key, svg, at, model, label) VALUES (?, ?, ?, ?, ?)",
          rest, value, metadata?.at || null, metadata?.model || null, metadata?.label || null));
      } else if (step === "hero") {
        // Only photos under random tokens; the older id-keyed copies were replaced by them.
        if (!/^[0-9a-f]{32}$/.test(rest)) { skipped++; return; }
        const data = toBase64(new Uint8Array(value));
        if (data.length > PHOTO_MAX_BASE64) { skipped++; notes.push(`photo ${rest.slice(0, 6)}… is too big for one row`); return; }
        stmts.push(q("INSERT OR IGNORE INTO photos (token, recipe, type, at, data) VALUES (?, ?, ?, ?, ?)",
          rest, metadata?.recipe || null, metadata?.type || "image/jpeg", metadata?.at || null, data));
      }
    });
  }
  // Once every device is copied, the Worker stops reading devices from KV, so a device revoked in D1 afterwards
  // can never come back from its old KV copy.
  const marker = page.list_complete && { dev: DEVICES_MOVED, cost: COSTS_MOVED }[step];
  if (marker) stmts.push(q("INSERT OR REPLACE INTO flags (k, expires) VALUES (?, ?)", marker, Number.MAX_SAFE_INTEGER));
  if (stmts.length) await db.batch(stmts);
  const copied = stmts.length - (marker ? 1 : 0);
  return { step, copied, skipped, cursor: page.list_complete ? null : page.cursor, notes };
}
