// Build every Chop Chop icon from brand/logo.svg: web app icons, favicon, Apple touch icon, the Android launcher
// icon (adaptive layers plus legacy PNGs) and the GitHub social preview. Renders in a throwaway headless Chrome with
// its own temporary profile.
//   node scripts/make_icons.mjs [--chrome <path to chrome>]
// brand/logo.svg is the 108-unit Android adaptive canvas: <rect id="bg"> is the background layer, <g id="fg"> the
// artwork, kept inside the 66-unit safe circle. Launchers show the middle 72 units, so the tile crops to that.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const CHROME = arg("chrome", process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
  : process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");

const logo = readFileSync(join(APP, "brand/logo.svg"), "utf8");
const bg = logo.match(/<rect id="bg"[^>]*fill="([^"]+)"/)[1];
const inner = logo.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<!--[\s\S]*?-->/g, "");
const fgOnly = inner.replace(/<rect id="bg"[^>]*\/>/, "");
const svg = (viewBox, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`;
// The tile: the middle 72 units with rounded corners, as a launcher shows it. Used for the header and favicon.
const tile = svg("18 18 72 72", `<defs><clipPath id="t"><rect x="18" y="18" width="72" height="72" rx="16"/></clipPath></defs><g clip-path="url(#t)">${inner}</g>`);
const square = svg("18 18 72 72", inner); // Apple rounds the corners itself
const full = svg("0 0 108 108", inner); // maskable: the whole canvas, artwork inside the safe zone
const fg = svg("0 0 108 108", fgOnly); // Android foreground layer
writeFileSync(join(APP, "public/icons/logo.svg"), tile + "\n");

const page = (s, size) => `<!doctype html><style>html,body{margin:0;background:transparent}img{display:block;width:${size}px;height:${size}px}</style><img src="data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}">`;
const head = readFileSync(join(APP, "public/fonts/archivo-black.woff2")).toString("base64");
const social = `<!doctype html><style>@font-face{font-family:H;src:url(data:font/woff2;base64,${head})}
html,body{margin:0;width:1280px;height:640px;background:#FFFDF5;font-family:H;color:#111;overflow:hidden}
.w{display:flex;align-items:center;gap:56px;height:100%;padding:0 96px;box-sizing:border-box}
.m{width:300px;height:300px;border:6px solid #111;border-radius:64px;box-shadow:14px 14px 0 #111;overflow:hidden;flex:none}
.m img{width:100%;height:100%;display:block}.t{font-size:112px;line-height:.95;letter-spacing:-3px}
.t span{background:#FF6B6B;border:6px solid #111;border-radius:16px;padding:0 16px;display:inline-block;transform:rotate(-2deg);box-shadow:10px 10px 0 #111}
.s{font:600 34px system-ui,sans-serif;margin-top:36px;max-width:640px;line-height:1.25}</style>
<div class="w"><div class="m"><img src="data:image/svg+xml;base64,${Buffer.from(square).toString("base64")}"></div>
<div><div class="t">Chop<br><span>Chop</span></div><div class="s">Paste any recipe link. Cook it one step at a time.</div></div></div>`;

const jobs = [
  ["public/icons/icon-192.png", page(tile, 192), 192, 192, true],
  ["public/icons/icon-512.png", page(tile, 512), 512, 512, true],
  ["public/icons/icon-512-maskable.png", page(full, 512), 512, 512, false],
  ["public/icons/apple-touch-icon.png", page(square, 180), 180, 180, false],
  ["public/icons/favicon-32.png", page(tile, 32), 32, 32, true],
  ["public-docs/docs/social-preview.png", social, 1280, 640, false],
];
for (const [dpi, n] of [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]]) {
  jobs.push([`android/res/mipmap-${dpi}/ic_launcher.png`, page(tile, n), n, n, true]);
  jobs.push([`android/res/mipmap-${dpi}/ic_launcher_fg.png`, page(fg, n * 2.25), n * 2.25, n * 2.25, true]);
}

// The adaptive icon's background colour, kept in step with the logo.
const styles = join(APP, "android/res/values/styles.xml");
let xml = readFileSync(styles, "utf8");
xml = /name="icon_bg"/.test(xml) ? xml.replace(/<color name="icon_bg">[^<]*<\/color>/, `<color name="icon_bg">${bg}</color>`)
  : xml.replace(/(<color name="paper">[^<]*<\/color>)/, `$1\n    <color name="icon_bg">${bg}</color>`);
writeFileSync(styles, xml);

const prof = mkdtempSync(join(tmpdir(), "chopchop-icons-"));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "--no-first-run",
  "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--force-color-profile=srgb", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const html = join(prof, "icon.html");
let ws = null;
try {
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { await sleep(150); const f = join(prof, "DevToolsActivePort"); if (existsSync(f)) port = readFileSync(f, "utf8").split("\n")[0].trim(); }
  if (!port) throw new Error("Chrome did not start; pass --chrome <path>");
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(10000) })).json()).find((t) => t.type === "page");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); setTimeout(() => j(new Error("Chrome did not answer")), 10000); });
  let seq = 0; const pending = new Map();
  ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`${method}: no answer in 20 s`)); }, 20000);
    pending.set(id, (m) => { clearTimeout(timer); m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send("Page.enable");
  for (const [out, doc, w, h, transparent] of jobs) {
    writeFileSync(html, doc);
    await send("Emulation.setDeviceMetricsOverride", { width: Math.round(w), height: Math.round(h), deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setDefaultBackgroundColorOverride", transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {});
    await send("Page.navigate", { url: pathToFileURL(html).href });
    await sleep(400);
    const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: Math.round(w), height: Math.round(h), scale: 1 } });
    mkdirSync(dirname(join(APP, out)), { recursive: true });
    writeFileSync(join(APP, out), Buffer.from(shot.data, "base64"));
  }
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  chrome.kill(); await sleep(500);
  try { rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome may still hold a file */ }
}
console.log(`wrote public/icons/logo.svg and ${jobs.length} PNGs; adaptive background ${bg}`);
