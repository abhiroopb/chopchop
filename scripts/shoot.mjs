// Screenshot Chop Chop pages in a throwaway headless Chrome (own temp profile, never a person's profile).
// Usage: node scripts/shoot.mjs <plan.json>
// plan: { chrome, profileDir, base, shots: [{ name, path, width, height, mobile, setup?: "<js run before load>", after?: "<js run after load>", wait?: ms, out }] }
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

const plan = JSON.parse(readFileSync(process.argv[2], "utf8"));
// A device token for the run is read from a file and swapped in for __TOKEN__, so it never sits in the plan or a log.
const runToken = plan.tokenFile ? readFileSync(plan.tokenFile, "utf8").trim() : "";
const fill = (js) => (js || "").replaceAll("__TOKEN__", runToken);
if (existsSync(plan.profileDir)) rmSync(plan.profileDir, { recursive: true, force: true });
mkdirSync(plan.profileDir, { recursive: true });

const chrome = spawn(plan.chrome, [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${plan.profileDir}`,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let port = null;
for (let i = 0; i < 100 && !port; i++) {
  await sleep(150);
  const f = join(plan.profileDir, "DevToolsActivePort");
  if (existsSync(f)) port = readFileSync(f, "utf8").split("\n")[0].trim();
}
if (!port) { chrome.kill(); throw new Error("Chrome did not start"); }

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
const errors = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") errors.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
  if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") errors.push(`${msg.params.entry.text} ${msg.params.entry.url || ""}`);
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});

await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
const results = [];
for (const s of plan.shots) {
  errors.length = 0;
  await send("Emulation.setDeviceMetricsOverride", { width: s.width, height: s.height, deviceScaleFactor: s.scale || 2, mobile: !!s.mobile });
  if (s.mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  if (s.reducedMotion) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  else await send("Emulation.setEmulatedMedia", { features: [] });
  await send("Page.navigate", { url: plan.base + (s.preload || "/") });
  await sleep(700);
  if (s.setup) await send("Runtime.evaluate", { expression: fill(s.setup), awaitPromise: true });
  await send("Page.navigate", { url: plan.base + s.path });
  await sleep(300);
  await send("Page.reload", { ignoreCache: true });
  await sleep(s.wait || 1500);
  if (s.after) { await send("Runtime.evaluate", { expression: fill(s.after), awaitPromise: true }); await sleep(s.afterWait || 800); }
  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: !!s.full });
  mkdirSync(dirname(s.out), { recursive: true });
  writeFileSync(s.out, Buffer.from(shot.data, "base64"));
  const info = s.probe ? (await send("Runtime.evaluate", { expression: s.probe, returnByValue: true })).result.value : null;
  results.push({ name: s.name, out: s.out, errors: [...errors], info });
}
ws.close();
chrome.kill();
await sleep(500);
try { rmSync(plan.profileDir, { recursive: true, force: true }); } catch { /* Chrome may still hold a file */ }
console.log(JSON.stringify(results, null, 1));
