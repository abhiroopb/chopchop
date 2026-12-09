// Chop Chop admin for your own deploy, through wrangler (signed in with `npx wrangler login`).
//
//   node scripts/admin.mjs pair-link [--hours 2] [--uses 1]   one-use pairing link (at most 24 hours, 3 devices)
//   node scripts/admin.mjs devices [--revoke <short id|name>]  list paired devices, or remove one
//   node scripts/admin.mjs costs                              this month's AI spend against the cap
//
// Pairing codes and device tokens are stored in D1 only as SHA-256 hashes.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const host = (toml.match(/^OWN_HOST\s*=\s*"([^"]+)"/m) || [])[1];
const cap = (toml.match(/^MONTHLY_CAP_USD\s*=\s*"([^"]+)"/m) || [])[1] || "20";
const sha = (s) => createHash("sha256").update(s).digest("hex");
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const wrangler = (...args) => execFileSync(npx, ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], shell: process.platform === "win32" });
// Every value put into SQL here is a hex hash, a number or a month, checked before use.
// The SQL goes in a file: on Windows the shell would split a --command argument at its spaces.
const sql = (command) => {
  const dir = mkdtempSync(join(tmpdir(), "chopchop-"));
  try {
    writeFileSync(join(dir, "q.sql"), command);
    return JSON.parse(wrangler("d1", "execute", "DB", "--remote", "--json", "--file", join(dir, "q.sql")))[0].results || [];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const hex = (s) => { if (!/^[0-9a-f]+$/.test(s)) throw new Error("not a hex value"); return s; };
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };

const cmd = process.argv[2];
if (cmd === "pair-link") {
  const hours = Number(arg("hours", 2));
  const uses = Number(arg("uses", 1));
  if (!(hours > 0 && hours <= 24) || !(uses >= 1 && uses <= 3)) throw new Error("a pairing link lasts at most 24 hours and pairs at most 3 devices");
  if (!host) throw new Error("set OWN_HOST in wrangler.toml first");
  const code = randomBytes(24).toString("base64url");
  const expires = Date.now() + Math.round(hours * 3600) * 1000;
  sql(`INSERT OR REPLACE INTO pair_codes (id, uses, expires) VALUES ('${hex(sha(code))}', ${Math.trunc(uses)}, ${Math.trunc(expires)})`);
  console.log(`https://${host}/#pair=${code}`);
  console.log(`Works for ${uses} device(s), for ${hours} hours. Open it on the phone or tablet, then tap Pair.`);
} else if (cmd === "devices") {
  const revoke = arg("revoke");
  let removed = 0;
  for (const d of sql("SELECT id, name, paired, seen FROM devices ORDER BY paired")) {
    const short = d.id.slice(0, 8);
    if (revoke && (revoke === short || revoke === d.name)) { sql(`DELETE FROM devices WHERE id = '${hex(d.id)}'`); removed++; }
    else console.log(`${short}  ${(d.name || "?").padEnd(20)} paired ${d.paired || "?"}  last seen ${d.seen || "?"}`);
  }
  if (revoke) console.log(`removed ${removed} device(s) matching ${revoke}`);
} else if (cmd === "costs") {
  const month = new Date().toISOString().slice(0, 7);
  const [row] = sql(`SELECT COUNT(*) AS n, COALESCE(SUM(usd), 0) AS usd FROM costs WHERE month = '${month}'`);
  console.log(`${month}: $${row.usd.toFixed(4)} of the $${cap} cap, ${row.n} calls`);
} else {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 7).join("\n"));
  process.exit(cmd ? 1 : 0);
}
