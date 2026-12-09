// A small stand-in for a Cloudflare D1 binding over Node's built-in SQLite, with schema.sql applied, so the tests
// run the Worker's real SQL. It covers the calls the Worker makes: prepare().bind().first()/all()/run() and batch().
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) {
    for (const a of args) if (a === undefined) throw new TypeError("D1_TYPE_ERROR: undefined is not a supported bind value");
    return new Stmt(this.db, this.sql, args.map((a) => (typeof a === "boolean" ? Number(a) : a)));
  }
  async first() { this.db.reads++; return this.db.sqlite.prepare(this.sql).get(...this.args) ?? null; }
  async all() { this.db.reads++; return { results: this.db.sqlite.prepare(this.sql).all(...this.args).map((r) => ({ ...r })), success: true }; }
  async run() {
    this.db.writes++;
    if (/\bRETURNING\b/i.test(this.sql)) return { results: this.db.sqlite.prepare(this.sql).all(...this.args), success: true };
    const r = this.db.sqlite.prepare(this.sql).run(...this.args);
    return { success: true, meta: { changes: r.changes } };
  }
}

export class MemD1 {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec(SCHEMA); this.reads = 0; this.writes = 0; }
  prepare(sql) { return new Stmt(this, sql); }
  async batch(stmts) {
    this.sqlite.exec("BEGIN");
    try {
      const out = [];
      for (const s of stmts) out.push(/^\s*(SELECT|WITH)/i.test(s.sql) ? await s.all() : await s.run());
      this.sqlite.exec("COMMIT");
      return out;
    } catch (e) {
      this.sqlite.exec("ROLLBACK");
      throw e;
    }
  }
  async exec(sql) { this.sqlite.exec(sql); return { count: 1 }; }
  /** Test helper: rows in a table. */
  count(table) { return this.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n; }
}
