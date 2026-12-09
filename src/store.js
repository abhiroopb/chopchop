// Chop Chop's store on Cloudflare D1 (schema.sql). Every read and write the Worker makes goes through here.
// D1's free plan allows 100,000 rows written and 5 million rows read a day, per database, with no card on file,
// and none of it is shared with Workers KV, so a busy day here can never block another Worker's KV writes.
//
// Read-only switch: with writes off (WRITES = "off" in wrangler.toml) every write method throws WritesPaused,
// except deleteDevice, so a lost device can still be unpaired.

export class WritesPaused extends Error {
  constructor() { super("Writes are paused (WRITES=off)"); this.name = "WritesPaused"; }
}

export const PHOTO_MAX_BASE64 = 1_950_000; // D1 refuses a row over 2,000,000 bytes
const IN_CHUNK = 90; // D1 allows 100 bound parameters per statement

export function toBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof u8.toBase64 === "function") return u8.toBase64();
  if (typeof Buffer !== "undefined") return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString("base64");
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(text) {
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(text);
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(text, "base64"));
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

export class Store {
  /** db: a D1 binding. writes: false makes every write but deleteDevice throw WritesPaused. now: a clock for tests. */
  constructor(db, { writes = true, now = () => Date.now() } = {}) {
    if (!db) throw new Error("no D1 binding (DB) on this Worker");
    this.db = db;
    this.writes = writes;
    this.now = now;
  }

  w() { if (!this.writes) throw new WritesPaused(); }

  q(sql, ...args) { return this.db.prepare(sql).bind(...args); }

  // ---------- devices and pairing ----------

  async device(id) {
    const row = await this.q("SELECT name, paired, seen, operator FROM devices WHERE id = ? AND expires > ?", id, this.now()).first();
    return row ? { name: row.name, paired: row.paired, seen: row.seen, operator: !!row.operator } : null;
  }

  async putDevice(id, dev, ttlS) {
    this.w();
    await this.q("INSERT OR REPLACE INTO devices (id, name, paired, seen, operator, expires) VALUES (?, ?, ?, ?, ?, ?)",
      id, String(dev.name || "device"), String(dev.paired || ""), dev.seen || null, dev.operator ? 1 : 0, this.now() + ttlS * 1000).run();
  }

  /** The sliding expiry: a device in use keeps going, a lost one lapses. */
  async touchDevice(id, seen, ttlS) {
    this.w();
    await this.q("UPDATE devices SET seen = ?, expires = ? WHERE id = ?", seen, this.now() + ttlS * 1000, id).run();
  }

  /** Allowed in read-only mode too. */
  async deleteDevice(id) {
    await this.q("DELETE FROM devices WHERE id = ?", id).run();
  }

  async putPairCode(id, uses, expiresMs) {
    this.w();
    await this.q("INSERT OR REPLACE INTO pair_codes (id, uses, expires) VALUES (?, ?, ?)", id, uses, expiresMs).run();
  }

  /** Spend one use of a pairing code, atomically. True when the code was valid. */
  async usePairCode(id) {
    this.w();
    const row = await this.q("UPDATE pair_codes SET uses = uses - 1 WHERE id = ? AND uses > 0 AND expires > ? RETURNING uses", id, this.now()).first();
    if (!row) return false;
    if (row.uses <= 0) await this.q("DELETE FROM pair_codes WHERE id = ?", id).run();
    return true;
  }

  // ---------- counters and flags ----------

  async count(k) {
    const row = await this.q("SELECT n FROM counters WHERE k = ? AND expires > ?", k, this.now()).first();
    return row ? row.n : 0;
  }

  /** Add one to a windowed counter and return the new value. A lapsed window starts again at 1. */
  async bump(k, ttlS) {
    this.w();
    const now = this.now();
    const row = await this.q(
      `INSERT INTO counters (k, n, expires) VALUES (?1, 1, ?2)
       ON CONFLICT (k) DO UPDATE SET n = CASE WHEN expires <= ?3 THEN 1 ELSE n + 1 END,
                                     expires = CASE WHEN expires <= ?3 THEN ?2 ELSE expires END
       RETURNING n`, k, now + ttlS * 1000, now).first();
    return row ? row.n : 1;
  }

  async flag(k) {
    return !!(await this.q("SELECT 1 AS x FROM flags WHERE k = ? AND expires > ?", k, this.now()).first());
  }

  /** Which of these flags are set and not lapsed. */
  async flagsLive(keys) {
    const live = new Set();
    for (let i = 0; i < keys.length; i += IN_CHUNK) {
      const part = keys.slice(i, i + IN_CHUNK);
      const { results } = await this.q(`SELECT k FROM flags WHERE expires > ? AND k IN (${part.map(() => "?").join(",")})`, this.now(), ...part).all();
      for (const r of results) live.add(r.k);
    }
    return live;
  }

  async setFlag(k, ttlS) {
    this.w();
    await this.q("INSERT OR REPLACE INTO flags (k, expires) VALUES (?, ?)", k, this.now() + ttlS * 1000).run();
  }

  /** Take a lock unless someone holds a live one. True when this caller got it. */
  async lock(k, ttlS) {
    this.w();
    const now = this.now();
    const row = await this.q(
      `INSERT INTO flags (k, expires) VALUES (?1, ?2)
       ON CONFLICT (k) DO UPDATE SET expires = ?2 WHERE flags.expires <= ?3
       RETURNING k`, k, now + ttlS * 1000, now).first();
    return !!row;
  }

  async clearFlag(k) {
    this.w();
    await this.q("DELETE FROM flags WHERE k = ?", k).run();
  }

  /** Delete lapsed devices, codes, counters and flags. The Worker runs it at most once a day. */
  async sweep() {
    this.w();
    const now = this.now();
    await this.db.batch(["devices", "pair_codes", "counters", "flags"].map((t) => this.q(`DELETE FROM ${t} WHERE expires <= ?`, now)));
  }

  // ---------- the cost log ----------

  /** Write a cost row, or replace the one with this id. meta must carry month, at and usd. */
  async putCost(id, meta) {
    this.w();
    const { month, at, usd = 0, recipe = null, purpose = null } = meta;
    await this.q("INSERT OR REPLACE INTO costs (id, month, at, usd, recipe, purpose, meta) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, month, at, Number(usd) || 0, recipe, purpose, JSON.stringify(meta)).run();
  }

  async monthSpend(month) {
    const row = await this.q("SELECT COALESCE(SUM(usd), 0) AS usd FROM costs WHERE month = ?", month).first();
    return Math.round((row ? row.usd : 0) * 1e6) / 1e6;
  }

  async monthCosts(month) {
    const { results } = await this.q("SELECT meta, usd FROM costs WHERE month = ? ORDER BY at", month).all();
    return results.map((r) => ({ ...(parse(r.meta) || {}), usd: r.usd }));
  }

  /** What one recipe's import cost this month, comparison samples left out. */
  async recipeSpend(month, recipe) {
    const row = await this.q("SELECT COALESCE(SUM(usd), 0) AS usd FROM costs WHERE month = ? AND recipe = ? AND COALESCE(purpose, '') <> 'sonnet-sample'", month, recipe).first();
    return Math.round((row ? row.usd : 0) * 1e6) / 1e6;
  }

  // ---------- recipes ----------

  async recipe(id) {
    const row = await this.q("SELECT body FROM recipes WHERE id = ?", id).first();
    return row ? parse(row.body) : null;
  }

  /** summary: {title, site, created_at, updated_at, steps, flags}. */
  async putRecipe(recipe, summary) {
    this.w();
    await this.q("INSERT OR REPLACE INTO recipes (id, title, site, created_at, updated_at, steps, flags, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      recipe.id, summary.title ?? null, summary.site ?? null, summary.created_at ?? null, summary.updated_at ?? null,
      summary.steps ?? 0, summary.flags ?? 0, JSON.stringify(recipe)).run();
  }

  /** The library list, newest change first. */
  async library(limit = 500) {
    const { results } = await this.q("SELECT id, title, site, created_at, updated_at, steps, flags FROM recipes ORDER BY updated_at DESC LIMIT ?", limit).all();
    return results;
  }

  /** Remove a recipe and everything kept for it, in one transaction. */
  async deleteRecipe(id, photoToken = null) {
    this.w();
    const stmts = [
      this.q("DELETE FROM recipes WHERE id = ?", id),
      this.q("DELETE FROM sources WHERE id = ?", id),
      this.q("DELETE FROM alts WHERE id = ?", id),
      this.q("DELETE FROM saved WHERE id = ?", id),
    ];
    if (photoToken) stmts.push(this.q("DELETE FROM photos WHERE token = ?", photoToken));
    await this.db.batch(stmts);
  }

  async source(id) {
    const row = await this.q("SELECT body FROM sources WHERE id = ?", id).first();
    return row ? parse(row.body) : null;
  }

  async putSource(id, value) {
    this.w();
    await this.q("INSERT OR REPLACE INTO sources (id, body) VALUES (?, ?)", id, JSON.stringify(value)).run();
  }

  async alt(id) {
    const row = await this.q("SELECT body FROM alts WHERE id = ?", id).first();
    return row ? parse(row.body) : null;
  }

  async putAlt(id, value) {
    this.w();
    await this.q("INSERT OR REPLACE INTO alts (id, body) VALUES (?, ?)", id, JSON.stringify(value)).run();
  }

  // ---------- saved recipes ----------

  async savedList(limit = 500) {
    const { results } = await this.q("SELECT id, at FROM saved ORDER BY at DESC LIMIT ?", limit).all();
    return results.map((r) => ({ id: r.id, at: r.at }));
  }

  async setSaved(id, on, at) {
    this.w();
    if (on) await this.q("INSERT OR REPLACE INTO saved (id, at) VALUES (?, ?)", id, at).run();
    else await this.q("DELETE FROM saved WHERE id = ?", id).run();
  }

  // ---------- the picture library ----------

  async art(key) {
    const row = await this.q("SELECT svg FROM art WHERE key = ?", key).first();
    return row ? row.svg : null;
  }

  /** Which of these keys are already drawn. */
  async artHave(keys) {
    const have = new Set();
    for (let i = 0; i < keys.length; i += IN_CHUNK) {
      const part = keys.slice(i, i + IN_CHUNK);
      const { results } = await this.q(`SELECT key FROM art WHERE key IN (${part.map(() => "?").join(",")})`, ...part).all();
      for (const r of results) have.add(r.key);
    }
    return have;
  }

  async putArt(key, svg, meta = {}) {
    this.w();
    await this.q("INSERT OR REPLACE INTO art (key, svg, at, model, label) VALUES (?, ?, ?, ?, ?)",
      key, svg, meta.at || new Date(this.now()).toISOString(), meta.model || null, meta.label || null).run();
  }

  // ---------- recipe photos ----------

  async photo(token) {
    const row = await this.q("SELECT type, data FROM photos WHERE token = ?", token).first();
    return row ? { type: row.type, bytes: fromBase64(row.data) } : null;
  }

  /** False when the photo is too big for one row (it is then simply not kept). */
  async putPhoto(token, bytes, type, recipe) {
    this.w();
    const data = toBase64(bytes);
    if (data.length > PHOTO_MAX_BASE64) return false;
    await this.q("INSERT OR REPLACE INTO photos (token, recipe, type, at, data) VALUES (?, ?, ?, ?, ?)",
      token, recipe, type, new Date(this.now()).toISOString(), data).run();
    return true;
  }

  async deletePhoto(token) {
    this.w();
    await this.q("DELETE FROM photos WHERE token = ?", token).run();
  }
}
