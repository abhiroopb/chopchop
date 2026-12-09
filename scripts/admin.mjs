// Chop Chop admin for your own deploy, through wrangler (signed in with `npx wrangler login`).
//
//   node scripts/admin.mjs pair-link [--hours 2] [--uses 1]   one-use pairing link (at most 24 hours, 3 devices)
//   node scripts/admin.mjs devices [--revoke <short id|name>]  list paired devices, or remove one
//   node scripts/admin.mjs costs                              this month's AI spend against the cap
//
// Pairing codes and device tokens are stored in KV only as SHA-256 hashes.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const host = (toml.match(/^OWN_HOST\s*=\s*"([^"]+)"/m) || [])[1];
const cap = (toml.match(/^MONTHLY_CAP_USD\s*=\s*"([^"]+)"/m) || [])[1] || "20";
const sha = (s) => createHash("sha256").update(s).digest("hex");
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const wrangler = (...args) => execFileSync(npx, ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], shell: process.platform === "win32" });
const kv = (...args) => wrangler("kv", "key", ...args, "--binding", "CHOP", "--remote");
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };

const cmd = process.argv[2];
if (cmd === "pair-link") {
  const hours = Number(arg("hours", 2));
  const uses = Number(arg("uses", 1));
  if (!(hours > 0 && hours <= 24) || !(uses >= 1 && uses <= 3)) throw new Error("a pairing link lasts at most 24 hours and pairs at most 3 devices");
  if (!host) throw new Error("set OWN_HOST in wrangler.toml first");
  const code = randomBytes(24).toString("base64url");
  const seconds = Math.round(hours * 3600);
  const expires = new Date(Date.now() + seconds * 1000).toISOString().replace(/\.\d+Z$/, "Z");
  kv("put", `pair:${sha(code)}`, JSON.stringify({ uses, expires }), "--ttl", String(Math.max(60, seconds)));
  console.log(`https://${host}/#pair=${code}`);
  console.log(`Works for ${uses} device(s), for ${hours} hours. Open it on the phone or tablet, then tap Pair.`);
} else if (cmd === "devices") {
  const revoke = arg("revoke");
  const keys = JSON.parse(kv("list", "--prefix", "dev:"));
  let removed = 0;
  for (const k of keys) {
    const short = k.name.slice(4, 12);
    const dev = JSON.parse(kv("get", k.name) || "{}");
    if (revoke && (revoke === short || revoke === dev.name)) { kv("delete", k.name); removed++; }
    else console.log(`${short}  ${(dev.name || "?").padEnd(20)} paired ${dev.paired || "?"}  last seen ${dev.seen || "?"}`);
  }
  if (revoke) console.log(`removed ${removed} device(s) matching ${revoke}`);
} else if (cmd === "costs") {
  const month = new Date().toISOString().slice(0, 7);
  const rows = JSON.parse(kv("list", "--prefix", `cost:${month}:`)).map((k) => k.metadata || {});
  const total = rows.reduce((s, r) => s + (r.usd || 0), 0);
  console.log(`${month}: $${total.toFixed(4)} of the $${cap} cap, ${rows.length} calls`);
} else {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 7).join("\n"));
  process.exit(cmd ? 1 : 0);
}
