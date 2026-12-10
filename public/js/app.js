// Chop Chop app: library, import, prep round, cook mode, finish. Vanilla modules, no build step.
import { ACTION_LABEL, ACTION_LOOP, UNITS } from "./core/parse.js";
import { amount, convertTemps, COMMON_PANS, panFactor, panAdvice } from "./core/units.js";
import { loopSvg, dishSvg, vesselName, measureArt, looksFor, swatchSvg } from "./art.js";
import { dishKey, gearKey, miseKey } from "./core/artkeys.js";
import { DEMOS } from "./demo.js";
import { applyEdit, dropAmountBeforePlaceholder, validateRecipe } from "./core/recipe.js";
import { staleRecipes, isStale, statusForError } from "./core/sync.js";

const $ = (sel, el = document) => el.querySelector(sel);
const app = $("#app");
const sheet = $("#sheet");

// ---------- storage ----------

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(`cc.${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(`cc.${key}`, JSON.stringify(value)); },
  del(key) { localStorage.removeItem(`cc.${key}`); },
};

const settings = () => ({ system: "metric", calm: false, wake: true, ...store.get("settings", {}) });
const saveSettings = (patch) => { store.set("settings", { ...settings(), ...patch }); applyCalm(); };

function applyCalm() {
  const calm = settings().calm || matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.body.classList.toggle("calm", calm);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ---------- API ----------

async function api(path, init = {}) {
  const token = store.get("token", null);
  const headers = { "content-type": "application/json", ...(init.headers || {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...init, headers });
  let body = {};
  try { body = await res.json(); } catch { /* empty */ }
  if (res.status === 401) { store.del("token"); }
  if (!res.ok) { const e = new Error(body.error || `Server answered ${res.status}`); e.status = res.status; throw e; }
  return body;
}

const paired = () => !!store.get("token", null);

// ---------- recipes ----------

function cachedRecipes() { return store.get("recipes", {}); }

function cacheRecipe(r) {
  const all = cachedRecipes();
  all[r.id] = r;
  store.set("recipes", all);
}

async function getRecipe(id) {
  const demo = DEMOS.find((d) => d.id === id);
  const cached = cachedRecipes()[id];
  if (demo) return cached && cached.edits ? cached : demo;
  if (cached) return cached;
  const r = await api(`/api/recipes/${id}`);
  cacheRecipe(r);
  return r;
}

function session(id) {
  return { step: 0, servings: null, panId: null, confirmed: [], used: [], started: null, ...store.get(`session.${id}`, {}) };
}
function saveSession(id, patch) { store.set(`session.${id}`, { ...session(id), ...patch }); }

function factorFor(recipe, s) {
  let f = 1;
  if (recipe.servings && s.servings) f *= s.servings / recipe.servings;
  if (recipe.pan && s.panId) {
    const to = COMMON_PANS.find((p) => p.id === s.panId);
    if (to) f *= panFactor(recipe.pan, to);
  }
  return f;
}

function ingMap(recipe) { return Object.fromEntries(recipe.ingredients.map((i) => [i.id, i])); }

function confirmedSet(recipe) {
  return new Set([...(recipe.confirmed || []), ...session(recipe.id).confirmed]);
}

/**
 * What the cook should check before cooking, worked out fresh from the recipe (older imports carry an older
 * validation). amounts: amounts the AI guessed or split. places: ingredients whose amount is in no step.
 */
function checksFor(recipe) {
  if (!recipe.ingredients || !Array.isArray(recipe.steps)) {
    const n = recipe.flags || 0;
    return { amounts: [], places: [], total: n, lite: true };
  }
  const v = validateRecipe(recipe);
  const confirmed = confirmedSet(recipe);
  const amounts = [...new Map([...(v.changed || []), ...v.guessed].map((g) => [g.ref, g])).values()].filter((g) => !confirmed.has(g.ref));
  const places = [...v.missing, ...(v.unplaced || [])].filter((m) => !confirmed.has(`missing:${m}`));
  return { amounts, places, total: amounts.length + places.length };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "1 amount to check", "2 amounts to check · 1 ingredient to place". */
function checkLabel(c) {
  if (c.lite) return c.total ? plural(c.total, "amount to check", "amounts to check") : "";
  return [c.amounts.length ? plural(c.amounts.length, "amount to check", "amounts to check") : "",
    c.places.length ? plural(c.places.length, "ingredient to place", "ingredients to place") : ""].filter(Boolean).join(" · ");
}

// ---------- saved recipes ----------
// Kept on the device and on the server, so the phone and the tablet share one list. Each heart tap is queued
// (cc.savedOps) and sent in order, also after pairing, so a quick on-off or two devices never lose a change.

function savedList() { return store.get("saved", []); }
function isSaved(id) { return savedList().some((x) => x.id === id); }
function savedOps() { return store.get("savedOps", []); }

function toggleSaved(id) {
  const on = !isSaved(id);
  const list = on ? [{ id, at: new Date().toISOString() }, ...savedList()] : savedList().filter((x) => x.id !== id);
  store.set("saved", list);
  store.set("savedOps", [...savedOps().filter((o) => o.id !== id), { id, op: on ? "put" : "del", at: Date.now(), sent: 0 }]);
  flushSaved();
  return on;
}

let savedFlush = null;
/** Send queued heart taps one at a time. A failure stops the run; the next sync tries again. */
function flushSaved() {
  if (!paired()) return Promise.resolve();
  if (savedFlush) return savedFlush;
  savedFlush = (async () => {
    for (let guard = 0; guard < 100; guard++) {
      const next = savedOps().find((o) => !o.sent);
      if (!next) break;
      try {
        await api(`/api/saved/${encodeURIComponent(next.id)}`, { method: next.op === "put" ? "PUT" : "DELETE" });
      } catch (e) {
        // A refusal (a bad id) will never succeed: drop it so later taps still go. Offline or 5xx: try next sync.
        if (!(e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429)) break;
      }
      store.set("savedOps", savedOps().map((o) => (o.id === next.id && o.at === next.at ? { ...o, sent: Date.now() } : o)));
    }
  })().finally(() => { savedFlush = null; });
  return savedFlush;
}

async function syncSaved() {
  if (!paired()) return false;
  await flushSaved();
  try {
    const before = JSON.stringify(savedList());
    const r = await api("/api/saved", quiet());
    // The server's list can lag a fresh change by up to a minute: recent and unsent taps win over it.
    const ops = savedOps().filter((o) => !o.sent || o.sent > Date.now() - 120000);
    store.set("savedOps", ops);
    const list = r.saved.filter((s) => !ops.some((o) => o.id === s.id));
    for (const o of ops) if (o.op === "put") list.push({ id: o.id, at: new Date(o.at).toISOString() });
    list.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    store.set("saved", list);
    return JSON.stringify(list) !== before;
  } catch { return false; }
}

function saveButton(id, big = false) {
  const on = isSaved(id);
  return `<button class="${big ? "ctl " : ""}save${on ? " on" : ""}" data-save="${esc(id)}" aria-pressed="${on}" aria-label="${on ? "Remove from saved" : "Save this recipe"}">${on ? "♥" : "♡"}${big ? (on ? " Saved" : " Save") : ""}</button>`;
}

function bindSaveButtons(root, after) {
  root.querySelectorAll("[data-save]").forEach((b) => b.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    toggleSaved(b.dataset.save);
    after();
  }));
}

/** Amount text for one step ingredient, scaled and converted. */
function stepAmount(si, ing, f, system) {
  if (si.qty === null || si.qty === undefined) return "";
  return amount({ qty: si.qty, unit: si.unit || ing?.unit || "" }, f, system).text;
}

function chip(si, ing, recipe, f, system, confirmed) {
  const amt = si ? stepAmount(si, ing, f, system) : "";
  const name = ing ? ing.name : "";
  const guess = si && si.qty !== null && !si.certain && !confirmed.has(`${si.ref}`);
  if (!amt) return `<span class="ing-name">${esc(name)}</span>`;
  return `<button class="amt${guess ? " guess" : ""}" data-ref="${esc(si.ref)}" aria-label="${esc(`${amt} ${name}${guess ? ", amount to check" : ""}`)}">${esc(amt)}</button> ${esc(name)}`;
}

/** Step text with {id} placeholders turned into amount chips. */
function renderStepText(step, recipe, f, system) {
  const map = ingMap(recipe);
  const confirmed = confirmedSet(recipe);
  const byRef = Object.fromEntries((step.ingredients || []).map((x) => [x.ref, x]));
  const text = dropAmountBeforePlaceholder(convertTemps(step.text, system));
  let html = "";
  let last = 0;
  for (const m of text.matchAll(/\{([a-z0-9-]+)\}/g)) {
    html += esc(text.slice(last, m.index));
    const ing = map[m[1]];
    html += ing ? chip(byRef[m[1]], ing, recipe, f, system, confirmed) : esc(m[1].replace(/-/g, " "));
    last = m.index + m[0].length;
  }
  html += esc(text.slice(last));
  return html;
}

// ---------- pictures ----------
// Gear, prepped items and finished dishes come from the shared library at /art/<kind>/<slug>.svg. A picture not
// drawn yet asks the Worker once per recipe to draw what is missing, then swaps in.

function artImg(key, cls = "") {
  if (!key) return `<span class="art ${cls} none" aria-hidden="true"></span>`;
  return `<img class="art ${cls}" src="/art/${esc(key)}.svg" alt="" loading="lazy" decoding="async" data-art="${esc(key)}">`;
}

const artAsked = new Set();
function bindArt(recipe) {
  let asked = false;
  const askOnce = () => {
    if (asked || recipe.demo || !paired() || artAsked.has(recipe.id)) return;
    asked = true;
    artAsked.add(recipe.id);
    api(`/api/recipes/${encodeURIComponent(recipe.id)}/art`, { method: "POST", body: "{}" }).then((r) => {
      const have = new Set(r.have || []);
      app.querySelectorAll("img.art.missing[data-art]").forEach((im) => {
        if (!have.has(im.dataset.art)) return;
        im.classList.remove("missing");
        im.src = `/art/${im.dataset.art}.svg?v=${Date.now()}`;
      });
    }).catch(() => {});
  };
  app.querySelectorAll("img.art[data-art]").forEach((im) => {
    const fail = () => { im.classList.add("missing"); askOnce(); };
    if (im.complete && im.naturalWidth === 0 && im.currentSrc) fail();
    else im.addEventListener("error", fail, { once: true });
  });
}

// ---------- the original recipe and the cook's fixes ----------

/** A link to the creator's page that scrolls to the line and highlights it (a text fragment), or "" for demos. */
function originalHref(recipe, line) {
  const url = recipe.credit && recipe.credit.url;
  if (!url) return "";
  const words = String(line || "").replace(/[\[\]()*_]/g, " ").split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
  if (!words) return url;
  const frag = encodeURIComponent(words).replace(/-/g, "%2D").replace(/,/g, "%2C").replace(/&/g, "%26");
  return `${url.split("#")[0]}#:~:text=${frag}`;
}

function originalButton(recipe, line) {
  const href = originalHref(recipe, line);
  return href
    ? `<a class="btn small" href="${esc(href)}" target="_blank" rel="noopener noreferrer">See original ↗</a>`
    : `<button class="btn small" type="button" data-orig-line="${esc(line || "")}">See original</button>`;
}

function unitOptions(current) {
  return ["", ...UNITS].map((u) => `<option value="${esc(u)}" ${u === (current || "") ? "selected" : ""}>${u ? esc(u) : "no unit"}</option>`).join("");
}

/** The inline fix form for one check. kind "amount": the amount a step uses. kind "place": put the ingredient in a step. */
function fixForm(recipe, kind, ref, stepNo) {
  const ing = ingMap(recipe)[ref] || {};
  if (kind === "amount") {
    const step = recipe.steps[stepNo - 1] || { text: "", ingredients: [] };
    const si = (step.ingredients || []).find((x) => x.ref === ref) || {};
    return `<form class="fix" data-form="${esc(ref)}" data-kind="amount" data-step="${stepNo}" hidden>
      <div class="fix-row"><label>Amount<input name="qty" inputmode="decimal" value="${si.qty ?? ""}"></label>
      <label>Unit<select name="unit">${unitOptions(si.unit || ing.unit)}</select></label></div>
      <label>Ingredient<input name="name" value="${esc(ing.name || "")}" maxlength="120"></label>
      <label>Step ${stepNo} words<textarea name="text" rows="3" maxlength="600">${esc(step.text)}</textarea></label>
      <p class="hint">Words in {braces} show the amount chip. Keep {${esc(ref)}} where the ${esc(ing.name || "ingredient")} goes.</p>
      <p class="fix-err" role="alert"></p>
      <div class="fix-row"><button class="btn small primary" type="submit">Save fix</button><button class="btn small" type="button" data-cancel>Cancel</button></div>
    </form>`;
  }
  const name = String(ing.name || "").toLowerCase().split(" ").pop();
  const guess = Math.max(1, recipe.steps.findIndex((s) => name && s.text.toLowerCase().includes(name)) + 1);
  return `<form class="fix" data-form="${esc(ref)}" data-kind="place" hidden>
    <label>Which step uses it?<select name="step">${recipe.steps.map((s, i) => `<option value="${i + 1}" ${i + 1 === guess ? "selected" : ""}>Step ${i + 1}: ${esc(s.text.replace(/\{([a-z0-9-]+)\}/g, (_, r) => ingMap(recipe)[r]?.name || r).slice(0, 50))}</option>`).join("")}</select></label>
    <div class="fix-row"><label>Amount<input name="qty" inputmode="decimal" value="${ing.qty ?? ""}"></label>
    <label>Unit<select name="unit">${unitOptions(ing.unit)}</select></label></div>
    <p class="fix-err" role="alert"></p>
    <div class="fix-row"><button class="btn small primary" type="submit">Save fix</button><button class="btn small" type="button" data-cancel>Cancel</button></div>
  </form>`;
}

let savingFix = null; // a fix in flight: "Looks right" waits for it, so it never writes back an older copy

/** Save the edits: on the server for imported recipes, on this device for demos. Returns the fixed recipe. */
async function saveEdits(recipe, edits) {
  let r = recipe;
  if (recipe.demo || !paired()) {
    for (const e of edits) r = { ...applyEdit(r, e), demo: recipe.demo };
  } else {
    savingFix = api(`/api/recipes/${encodeURIComponent(recipe.id)}`, { method: "PATCH", body: JSON.stringify({ edits }) });
    try { r = await savingFix; } finally { savingFix = null; }
  }
  cacheRecipe(r);
  return r;
}

function bindFixes(recipe, after) {
  app.querySelectorAll("[data-fix]").forEach((b) => b.addEventListener("click", () => {
    const f = app.querySelector(`form.fix[data-form="${CSS.escape(b.dataset.fix)}"]`);
    if (!f) return;
    f.hidden = !f.hidden;
    if (!f.hidden) f.querySelector("input, select, textarea")?.focus();
  }));
  app.querySelectorAll("[data-orig-line]").forEach((b) => b.addEventListener("click", () => openOriginal(recipe, b.dataset.origLine)));
  app.querySelectorAll("form.fix").forEach((f) => {
    f.querySelector("[data-cancel]").addEventListener("click", () => { f.hidden = true; });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const ref = f.dataset.form;
      const qtyRaw = String(fd.get("qty") || "").trim().replace(",", ".");
      const qty = qtyRaw === "" ? null : Number(qtyRaw);
      const err = f.querySelector(".fix-err");
      if (qtyRaw !== "" && !Number.isFinite(qty)) { err.textContent = "The amount must be a number, like 1.5."; return; }
      const edits = [];
      if (f.dataset.kind === "amount") {
        const stepNo = Number(f.dataset.step);
        const text = String(fd.get("text") || "").trim();
        if (text && text !== recipe.steps[stepNo - 1].text) edits.push({ op: "text", step: stepNo, text });
        edits.push({ op: "amount", ref, step: stepNo, qty, unit: fd.get("unit") || "", name: String(fd.get("name") || "") });
      } else {
        edits.push({ op: "place", ref, step: Number(fd.get("step")), qty, unit: fd.get("unit") || "" });
      }
      f.querySelector("[type=submit]").disabled = true;
      try {
        await saveEdits(recipe, edits);
        after();
      } catch (x) {
        err.textContent = x.message || "Could not save the fix.";
        f.querySelector("[type=submit]").disabled = false;
      }
    });
  });
}

// ---------- screens ----------

let wakeLock = null;
let timerTick = null;
let timerOffer = null; // the current step's timer, offered in the top bar until it runs

let wakeWanted = false;
let wakePending = null;

// Inside the Android app the screen is kept on natively, and vibration goes through the app.
const native = window.ChopChopAndroid || null;
let nativeWake = false;
function buzz(pattern) {
  if (native && native.vibrate) { try { native.vibrate(JSON.stringify([].concat(pattern))); } catch { /* ignore */ } return; }
  if ("vibrate" in navigator && navigator.userActivation?.hasBeenActive) navigator.vibrate(pattern);
}

async function wake(on) {
  wakeWanted = on;
  if (native && native.keepScreenOn) {
    try { native.keepScreenOn(!!on); nativeWake = !!on; } catch { nativeWake = false; }
    renderWakeButton();
    return;
  }
  try {
    if (on && "wakeLock" in navigator && !wakeLock && !wakePending) {
      wakePending = navigator.wakeLock.request("screen");
      const lock = await wakePending;
      wakePending = null;
      if (!wakeWanted) { await lock.release(); }
      else {
        wakeLock = lock;
        lock.addEventListener("release", () => { if (wakeLock === lock) wakeLock = null; renderWakeButton(); });
      }
    } else if (!on && wakeLock) {
      const lock = wakeLock;
      wakeLock = null;
      await lock.release();
    }
  } catch { wakePending = null; wakeLock = null; }
  renderWakeButton();
}

function renderWakeButton() {
  const b = $("#wake-btn");
  if (!b) return;
  const on = native ? nativeWake : !!wakeLock;
  b.classList.toggle("on", on);
  b.innerHTML = `☀<span class="lbl"> ${on ? "On" : "Off"}</span>`;
  b.setAttribute("aria-label", `Keep the screen on: ${on ? "on" : "off"}`);
  b.setAttribute("aria-pressed", on ? "true" : "false");
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && location.hash.startsWith("#/cook/") && settings().wake) wake(true);
  if (document.visibilityState === "visible") tickTimers();
  // Back in front on the library: refresh quietly (each is skipped if it ran in the last minute).
  const tab = location.hash === "#/saved" ? "saved" : /^#?\/?$/.test(location.hash) ? "all" : null;
  if (document.visibilityState === "visible" && tab && paired()) { refreshStatus(); syncLibrary(); }
});

function logo() {
  return `<div class="logo"><img class="logo-mark" src="/icons/logo.svg" alt="" width="44" height="44">Chop <span>Chop</span></div>`;
}

// The status line under the link box remembers its last answer, so a re-render (a heart tap, a sync, coming back
// from a recipe) shows it at once instead of flashing "Checking…". "Checking…" appears only if the first answer
// takes longer than a second, and the server is asked again at most once a minute.
let statusText = "";
let statusNote = ""; // a one-off line (a shared link waiting) that the status answer must not overwrite
let statusAt = 0;
let statusAsking = null;
const CHECKING_DELAY_MS = 1000;
// Background calls give up after 15 s, so one hung request can never block later refreshes.
const quiet = () => ({ signal: AbortSignal.timeout(15000) });

/** A new pairing or an unpair starts the status line and the library sync from scratch. */
function resetFreshness() {
  statusText = ""; statusNote = ""; statusAt = 0; syncedAt = 0;
}

function showStatus(text) {
  const line = $("#status-line");
  if (line && line.textContent !== text) line.textContent = text;
}

function refreshStatus() {
  if (statusAsking || !isStale(statusAt)) return;
  const slow = statusText ? null : setTimeout(() => { if (!statusText && !statusNote) showStatus("Checking…"); }, CHECKING_DELAY_MS);
  statusAsking = api("/api/me", quiet()).then((me) => {
    statusText = `${me.device} · ${me.ai === "claude" ? "AI rewrite on" : "built-in rewrite (no AI key yet)"} · $${Number(me.month_spend_usd).toFixed(2)} of $${me.cap_usd} this month`;
  }).catch((e) => { statusText = statusForError(e); }).finally(() => {
    clearTimeout(slow);
    statusAt = Date.now();
    statusAsking = null;
    showStatus(statusNote || statusText);
  });
}

async function renderLibrary(message = "", tab = "all", { sync = true } = {}) {
  wake(false);
  const all = Object.values(cachedRecipes()).filter((r) => !r.demo).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const saved = savedList();
  const byId = Object.fromEntries([...all, ...DEMOS].map((r) => [r.id, r]));
  const savedRecipes = saved.map((x) => byId[x.id]).filter(Boolean);
  const pending = store.get("pendingLink", "");
  const typed = $("#link")?.value || pending; // a redraw keeps what is in the box
  const onSaved = tab === "saved";
  app.innerHTML = `
    <section class="screen library${onSaved ? " saved-tab" : ""}">
      <div class="lib-side">
        <header class="hero">${logo()}
          <p class="tagline">Paste any recipe link. Cook it one step at a time.</p>
          <button class="ctl icon settings-btn" id="settings-btn" aria-label="Settings">⚙</button>
        </header>
        <form class="import card-flat" id="import-form">
          <label for="link" class="label">Recipe link</label>
          <div class="import-row">
            <input id="link" type="url" inputmode="url" placeholder="https://…" autocomplete="off" value="${esc(typed)}" required>
            <button class="btn primary" type="submit" ${paired() ? "" : "disabled"}>Import</button>
          </div>
          <p class="hint" id="status-line" aria-live="polite">${paired() ? esc(statusNote || statusText) : "This device is not paired yet, so importing is off. The two demo recipes work now."}</p>
        </form>
        <div id="import-state">${message || importHtml}</div>
      </div>
      <div class="lib-main">
        <nav class="tabs" aria-label="Recipe lists">
          <a class="tab${onSaved ? "" : " on"}" href="#/" ${onSaved ? "" : `aria-current="page"`}>All recipes <b>${all.length}</b></a>
          <a class="tab${onSaved ? " on" : ""}" href="#/saved" ${onSaved ? `aria-current="page"` : ""}>♥ Saved <b>${savedRecipes.length}</b></a>
        </nav>
        ${onSaved ? `
          <div class="cards">${savedRecipes.map(cardHtml).join("") || `<p class="hint empty">Nothing saved yet. Tap ♡ on any recipe to keep it here.</p>`}</div>` : `
          <div class="cards">${all.map(cardHtml).join("") || `<p class="hint">Nothing imported yet.</p>`}</div>
          <h2 class="section">Try a demo</h2>
          <div class="cards">${DEMOS.map(cardHtml).join("")}</div>`}
      </div>
    </section>`;
  $("#import-form").addEventListener("submit", (e) => { e.preventDefault(); statusNote = ""; showStatus(statusText); doImport($("#link").value); });
  $("#settings-btn").addEventListener("click", openSettings);
  bindSaveButtons(app, () => renderLibrary($("#import-state")?.innerHTML || "", tab, { sync: false }));
  if (paired()) {
    refreshStatus();
    if (sync) syncLibrary();
  }
  // A shared link only fills the box: a link from another site must never start an import on its own.
  if (pending) { store.del("pendingLink"); if (paired()) { statusNote = "Shared link ready. Check it, then tap Import."; showStatus(statusNote); } }
}

function cardHtml(r) {
  const site = r.credit ? r.credit.site : r.site;
  const label = checkLabel(checksFor(r));
  const steps = Array.isArray(r.steps) ? r.steps.length : r.steps;
  return `<div class="rcard">
    <a class="rlink" href="#/r/${esc(r.id)}"><span class="rtitle">${esc(r.title)}</span></a>
    <span class="rmeta">${esc(site || "")} · ${steps} steps</span>
    <span class="rfoot">${label ? `<a class="flag" href="#/r/${esc(r.id)}/check" aria-label="${esc(label)}: show them">${esc(label)} ▸</a>` : ""}${saveButton(r.id)}</span>
  </div>`;
}

// One library sync at a time, at most once a minute. Its re-render never starts another sync, and it re-renders only
// when a recipe or the saved list really changed, so the library can never refresh itself in a loop.
let syncing = null;
let syncedAt = 0;

function syncLibrary() {
  if (syncing || !isStale(syncedAt)) return syncing;
  syncing = (async () => {
    const savedSync = syncSaved();
    let fetched = 0;
    try {
      const { recipes } = await api("/api/recipes", quiet());
      const missing = staleRecipes(recipes, cachedRecipes(), 600);
      for (let i = 0; i < missing.length; i += 6) {
        const got = (await Promise.all(missing.slice(i, i + 6).map((r) => api(`/api/recipes/${r.id}`, quiet()).catch(() => null)))).filter(Boolean);
        got.forEach(cacheRecipe);
        fetched += got.length;
      }
    } catch { /* offline: the cached library stays as it is */ }
    const savedChanged = await savedSync;
    const here = location.hash.replace(/^#\/?$/, "") === "" ? "all" : location.hash === "#/saved" ? "saved" : null;
    if ((fetched || savedChanged) && here) renderLibrary("", here, { sync: false });
  })().finally(() => { syncedAt = Date.now(); syncing = null; });
  return syncing;
}

// The import panel's content lives here, so a library re-render during an import (a heart tap, a sync) keeps it.
let importHtml = "";
function setImportState(html) {
  importHtml = html;
  const el = $("#import-state");
  if (el) el.innerHTML = html;
}

async function doImport(link) {
  const steps = ["Fetching the page", "Reading the recipe", "Rewriting into steps", "Checking every amount"];
  let i = 0;
  const busy = () => `<div class="work busy"><b>Importing…</b><ul>${steps.map((s, n) => `<li class="${n < i ? "done" : n === i ? "now" : ""}">${esc(s)}</li>`).join("")}</ul></div>`;
  setImportState(busy());
  const timer = setInterval(() => {
    i = Math.min(steps.length - 1, i + 1);
    setImportState(busy());
  }, 1800);
  try {
    const { recipe, cached } = await api("/api/import", { method: "POST", body: JSON.stringify({ url: link.trim() }) });
    clearInterval(timer);
    cacheRecipe(recipe);
    const onLibrary = location.hash === "#/saved" ? "saved" : /^#?\/?$/.test(location.hash) ? "all" : null;
    const c = checksFor(recipe);
    const label = checkLabel(c);
    setImportState(`<a class="work ${c.total ? "check" : "ready"}" href="#/r/${recipe.id}${c.total ? "/check" : ""}">
      <b>${esc(recipe.title)} · ${c.total ? `ready, ${esc(label)}` : "ready"}</b>
      <ul>
        <li><span class="tick">✓</span>${recipe.ingredients.length} ingredients, ${recipe.steps.length} steps${cached ? " (already in your library)" : ""}</li>
        ${c.amounts.length ? `<li><span class="tick flag">?</span>The AI guessed or split ${plural(c.amounts.length, "amount", "amounts")}. Check ${c.amounts.length === 1 ? "it" : "them"} against the original line.</li>` : ""}
        ${c.places.length ? `<li><span class="tick flag">?</span>${plural(c.places.length, "ingredient's amount is", "ingredients' amounts are")} in no step. Add ${c.places.length === 1 ? "it" : "them"} where the original says.</li>` : ""}
        <li><span class="tick">✓</span>${recipe.model === "stub" ? "Built-in rewrite (no AI)" : `Rewritten by ${recipe.model.includes("haiku") ? "Haiku" : "Sonnet"} for $${recipe.cost_usd.toFixed(4)}`}</li>
        ${(recipe.notes || []).map((n) => `<li><span class="tick flag">!</span>${esc(n)}</li>`).join("")}
      </ul><span class="go">Open ▶</span></a>`);
    if (onLibrary) renderLibrary("", onLibrary, { sync: false }); // the new card and count appear now
  } catch (e) {
    clearInterval(timer);
    setImportState(`<div class="work failed"><b>Could not import that link</b><p>${esc(e.message)}</p><p class="hint">Try another site's version of the recipe.</p></div>`);
  }
}

// ---------- prep round ----------

async function renderPrep(id, focus = "") {
  wake(false);
  let recipe;
  try { recipe = await getRecipe(id); } catch (e) { return renderLibrary(`<div class="work failed"><b>${esc(e.message)}</b></div>`); }
  const s = session(id);
  const sys = settings().system;
  const servings = s.servings || recipe.servings;
  const f = factorFor(recipe, s);
  const map = ingMap(recipe);
  const checks = checksFor(recipe);
  const toCheck = checks.amounts;
  const missing = checks.places;
  const panTo = s.panId ? COMMON_PANS.find((p) => p.id === s.panId) : null;
  const advice = recipe.pan && panTo ? panAdvice(recipe.pan, panTo) : null;
  app.innerHTML = `
    <section class="screen prep">
      <div class="bar"><a class="ctl" href="#/" aria-label="Back to library">◀</a><span class="bar-title">Prep round</span>${saveButton(recipe.id, true)}<button class="ctl" id="orig-btn">Original</button></div>
      <div class="prep-grid"><div class="prep-a">
      <h1 class="title">${esc(recipe.title)}</h1>
      <p class="credit">Recipe by <b>${esc(recipe.credit.author || recipe.credit.site || "the creator")}</b>${recipe.credit.url ? ` · <a href="${esc(recipe.credit.url)}" target="_blank" rel="noopener noreferrer">open the creator's page ↗</a>` : ""}</p>
      ${checks.total ? `<div class="checkbox-panel" id="checks" tabindex="-1">
        <b>${esc(checkLabel(checks))} before you cook</b>
        ${toCheck.length ? `<p class="hint">The AI guessed or split ${toCheck.length === 1 ? "this amount" : "these amounts"}. Compare with the creator's line, then confirm.</p>` : ""}
        ${toCheck.map((g) => `<div class="checkrow"><span class="amt guess">${esc(stepAmount(recipe.steps[g.step - 1].ingredients.find((x) => x.ref === g.ref) || {}, map[g.ref], f, sys) || "?")}</span> ${esc(map[g.ref]?.name || g.ref)} <span class="where">step ${g.step}</span><small>original: “${esc(map[g.ref]?.source_text || "")}”</small>
          <div class="row-actions">${originalButton(recipe, map[g.ref]?.source_text)}<button class="btn small" type="button" data-fix="${esc(g.ref)}">Edit</button><button class="btn small primary" data-confirm="${esc(g.ref)}">Looks right</button></div>
          ${fixForm(recipe, "amount", g.ref, g.step)}</div>`).join("")}
        ${missing.map((m) => `<div class="checkrow"><span class="tick flag">?</span> ${esc(map[m]?.source_text || m)} <small>This amount is in no step, so cook mode will not show it. Add it where the original says.</small>
          <div class="row-actions">${originalButton(recipe, map[m]?.source_text)}<button class="btn small" type="button" data-fix="${esc(m)}">Add to a step</button><button class="btn small" data-confirm="missing:${esc(m)}">Got it</button></div>
          ${fixForm(recipe, "place", m)}</div>`).join("")}
      </div>` : ""}
      <div class="controls">
        ${recipe.servings ? `<div class="control"><span class="label">Serves</span><div class="stepper"><button class="ctl" data-serv="-1" aria-label="Fewer servings">−</button><b id="serv">${servings}</b><button class="ctl" data-serv="1" aria-label="More servings">+</button></div></div>` : ""}
        <div class="control"><span class="label">Units</span><div class="seg"><button class="${sys === "metric" ? "on" : ""}" data-sys="metric">Metric</button><button class="${sys === "imperial" ? "on" : ""}" data-sys="imperial">Imperial</button></div></div>
        ${recipe.pan ? `<div class="control wide"><span class="label">Your pan</span><select id="pan"><option value="">The recipe's pan (${esc(recipe.pan.dims.join(" × "))} ${esc(recipe.pan.unit)} ${esc(recipe.pan.shape)})</option>${COMMON_PANS.map((p) => `<option value="${p.id}" ${s.panId === p.id ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select>${advice ? `<p class="hint">${esc(advice)}</p>` : ""}</div>` : ""}
      </div>
      ${Math.abs(f - 1) > 0.01 ? `<p class="scaled">Amounts scaled ×${f.toFixed(2)}</p>` : ""}
      <h2 class="section">Gear</h2>
      <div class="gear">${(recipe.gear || []).map((g) => `<figure class="gearcard">${artImg(gearKey(g))}<figcaption>${esc(g)}</figcaption></figure>`).join("")}</div>
      </div><div class="prep-b">
      <h2 class="section">Mise en place</h2>
      <ul class="mise">
        ${recipe.ingredients.map((ing) => {
          const a = amount(ing, f, sys).text;
          const done = s.used.includes(ing.id);
          return `<li><label><input type="checkbox" data-mise="${esc(ing.id)}" ${done ? "checked" : ""}><span class="box"></span>${artImg(miseKey(ing.name, ing.note), "thumb")}<span>${a ? `<button class="amt" data-ref="${esc(ing.id)}" data-total="1">${esc(a)}</button> ` : ""}${esc(ing.name)}${ing.note ? ` <small>${esc(ing.note)}</small>` : ""}</span></label></li>`;
        }).join("")}
      </ul>
      </div></div>
      <div class="foot"><a class="next" href="#/cook/${esc(id)}/${s.step || 0}">${s.step ? `Carry on from step ${s.step + 1} ▶` : "Start cooking ▶"}</a></div>
    </section>`;
  app.querySelectorAll("[data-serv]").forEach((b) => b.addEventListener("click", () => {
    const n = Math.max(1, Math.min(48, servings + Number(b.dataset.serv)));
    saveSession(id, { servings: n }); renderPrep(id);
  }));
  app.querySelectorAll("[data-sys]").forEach((b) => b.addEventListener("click", () => { saveSettings({ system: b.dataset.sys }); renderPrep(id); }));
  const pan = $("#pan");
  if (pan) pan.addEventListener("change", () => { saveSession(id, { panId: pan.value || null }); renderPrep(id); });
  app.querySelectorAll("[data-confirm]").forEach((b) => b.addEventListener("click", () => confirmRef(recipe, b.dataset.confirm, () => renderPrep(id))));
  app.querySelectorAll("[data-mise]").forEach((c) => c.addEventListener("change", () => {
    const used = new Set(session(id).used);
    if (c.checked) used.add(c.dataset.mise); else used.delete(c.dataset.mise);
    saveSession(id, { used: [...used] });
  }));
  $("#orig-btn").addEventListener("click", () => openOriginal(recipe));
  bindAmountTaps(recipe, f, sys);
  bindSaveButtons(app, () => renderPrep(id));
  bindFixes(recipe, () => renderPrep(id, "check"));
  bindArt(recipe);
  const panel = $("#checks");
  if (focus === "check" && panel) {
    panel.scrollIntoView({ block: "center" });
    panel.classList.add("flash");
    panel.focus({ preventScroll: true });
  }
}

function confirmRef(recipe, ref, after) {
  const s = session(recipe.id);
  saveSession(recipe.id, { confirmed: [...new Set([...s.confirmed, ref])] });
  if (!recipe.demo && paired()) {
    Promise.resolve(savingFix).catch(() => {})
      .then(() => api(`/api/recipes/${recipe.id}/checks`, { method: "PUT", body: JSON.stringify({ add: [ref] }) }))
      .then((r) => { const c = cachedRecipes()[recipe.id] || recipe; c.confirmed = r.confirmed; cacheRecipe(c); }).catch(() => {});
  }
  after();
}

function openOriginal(recipe, mark = "") {
  const lines = recipe.source_ingredient_lines || recipe.ingredients.map((i) => i.source_text).filter(Boolean);
  openSheet(`<h2>Original recipe</h2>
    <p class="hint">The creator's ingredient lines, as published. The method is on their page.</p>
    <ul class="orig">${lines.map((l) => `<li class="${mark && l.trim() === mark.trim() ? "mark" : ""}">${esc(l)}</li>`).join("")}</ul>
    ${recipe.credit.url ? `<a class="btn primary block" href="${esc(recipe.credit.url)}" target="_blank" rel="noopener noreferrer">Open ${esc(recipe.credit.site || "the creator's page")} ↗</a>` : `<p class="hint">Demo recipe: invented for Chop Chop.</p>`}
    ${recipe.model ? `<p class="hint">Steps rewritten by ${recipe.model === "stub" ? "Chop Chop's built-in rewrite" : esc(recipe.model)}. AI can make mistakes: check dashed amounts against these lines.</p>` : ""}`);
}

function bindAmountTaps(recipe, f, sys) {
  const map = ingMap(recipe);
  app.querySelectorAll("button.amt[data-ref]").forEach((b) => b.addEventListener("click", () => {
    const ing = map[b.dataset.ref];
    if (!ing) return;
    const conv = b.dataset.total ? amount(ing, f, sys) : (() => {
      const stepNo = Number(b.closest("[data-step]")?.dataset.step || 0);
      const si = recipe.steps[stepNo]?.ingredients.find((x) => x.ref === ing.id) || ing;
      return amount({ qty: si.qty, unit: si.unit || ing.unit }, f, sys);
    })();
    const art = measureArt(conv.qty, conv.unit, ing.name);
    const guess = b.classList.contains("guess");
    openSheet(`<h2>${esc(conv.text)} ${esc(ing.name)}</h2>
      ${art ? `<div class="measure big">${art.svg}<p>${esc(art.caption)}</p></div>` : ""}
      <p class="orig-line">Original line: “${esc(ing.source_text)}”</p>
      ${guess ? `<p class="hint">This amount was guessed or split from the original line. Check it, then confirm.</p><button class="btn primary block" id="sheet-confirm">Looks right</button>` : ""}`);
    const c = $("#sheet-confirm");
    if (c) c.addEventListener("click", () => { closeSheet(); confirmRef(recipe, ing.id, () => route()); });
  }));
}

// ---------- cook mode ----------

function stepIngredients(recipe, step) {
  const map = ingMap(recipe);
  return step.dish_after.contents.map((id) => map[id]).filter(Boolean);
}

async function renderCook(id, n) {
  let recipe;
  try { recipe = await getRecipe(id); } catch (e) { return renderLibrary(`<div class="work failed"><b>${esc(e.message)}</b></div>`); }
  const total = recipe.steps.length;
  if (!total) return renderLibrary(`<div class="work failed"><b>${esc(recipe.title)} has no steps to cook.</b></div>`);
  if (n >= total) return renderDone(id);
  const s = session(id);
  if (!s.started) saveSession(id, { started: Date.now() });
  saveSession(id, { step: n });
  const sys = settings().system;
  const f = factorFor(recipe, s);
  const step = recipe.steps[n];
  const map = ingMap(recipe);
  const loop = ACTION_LOOP[step.action] || "do";
  const verb = ACTION_LABEL[step.action] || "Do";
  const prev = n > 0 ? recipe.steps[n - 1] : null;
  const prevSet = new Set(prev && prev.dish_after.vessel === step.dish_after.vessel ? prev.dish_after.contents : []);
  const contents = stepIngredients(recipe, step);
  const looks = looksFor(contents);
  const measures = (step.ingredients || [])
    .filter((si) => si.qty !== null && si.qty !== undefined)
    .slice(0, 3)
    .map((si) => {
      const ing = map[si.ref];
      const conv = amount({ qty: si.qty, unit: si.unit || ing?.unit }, f, sys);
      const art = measureArt(conv.qty, conv.unit, ing?.name);
      return art ? `<div class="measure"><div class="pics">${art.svg}</div><div class="cap"><b>${esc(conv.text)} ${esc(ing?.name || "")}</b><span>${esc(art.caption)}</span></div></div>` : "";
    }).join("");
  // When the step already opens with its verb ("Dice the onion"), the text itself is the headline.
  const lead = step.text.trim().toLowerCase().startsWith(verb.toLowerCase());
  timerOffer = step.timer_sec ? { recipeId: id, step: n, label: `${recipe.title.slice(0, 28)}, step ${n + 1}: ${verb}`, seconds: step.timer_sec } : null;
  app.innerHTML = `
    <section class="screen cook" data-step="${n}">
      <div class="bar">
        <a class="ctl" href="${n ? `#/cook/${esc(id)}/${n - 1}` : `#/r/${esc(id)}`}" aria-label="Previous step">◀</a>
        <button class="ctl grow" id="drawer-btn" aria-label="Ingredients"><span class="ic" aria-hidden="true">☰</span><span class="lbl">Ingredients</span></button>
        <div class="bar-timer" id="bar-timer"></div>
        <button class="ctl" id="wake-btn" aria-pressed="false">☀</button>
      </div>
      <button class="progress" id="progress" aria-label="Step ${n + 1} of ${total}. Show all steps.">
        ${recipe.steps.map((_, i) => `<i class="${i < n ? "done" : i === n ? "now" : ""}">${i < n ? "✓" : i + 1}</i>`).join("")}
      </button>
      <div class="cook-grid">
        <div class="col-main">
          <article class="card step-card flip">
            <span class="stepno">STEP ${n + 1}</span>
            <div class="txt">
              ${lead ? "" : `<div class="verb">${esc(verb)}</div>`}
              <div class="instr${lead ? " lead" : ""}">${renderStepText(step, recipe, f, sys)}</div>
              ${step.cue ? `<div class="cue">${esc(convertTemps(step.cue, sys))}</div>` : ""}
            </div>
            <div class="loop">${loopSvg(loop)}</div>
          </article>
          ${(step.tips || []).map((t) => `<div class="tipchip"><span class="h">${t.source === "recipe" ? "Tip from the recipe" : "AI tip"}</span>${esc(t.text)}</div>`).join("")}
        </div>
        <div class="col-side">
          ${measures ? `<div class="measures">${measures}</div>` : ""}
          <div class="dish">
            <div class="dish-text"><b>${esc(vesselName(step.dish_after.vessel))}</b>
              ${contents.length ? `<ul class="legend">${contents.map((c, i) => `<li class="${prevSet.has(c.id) ? "" : "new"}">${swatchSvg(looks[i])}<span>${prevSet.has(c.id) ? "" : "+ "}${esc(c.name)}</span></li>`).join("")}</ul>` : `<span class="empty">Empty for now</span>`}</div>
            ${dishSvg(step.dish_after.vessel, contents)}
          </div>
        </div>
      </div>
      <div class="foot"><a class="next" href="#/cook/${esc(id)}/${n + 1}">${n + 1 < total ? "Done, next ▶" : "Finish ▶"}</a></div>
    </section>`;
  if (settings().wake) wake(true); else renderWakeButton();
  $("#wake-btn").addEventListener("click", () => { const on = !(native ? nativeWake : wakeLock); saveSettings({ wake: on }); wake(on); });
  $("#drawer-btn").addEventListener("click", () => openDrawer(recipe, f, sys));
  $("#progress").addEventListener("click", () => openStepList(recipe, n));
  bindAmountTaps(recipe, f, sys);
  // Each tap on Next unlocks sound again, so a timer still running after the app reloads can still beep.
  app.querySelector(".foot .next")?.addEventListener("click", unlockAudio);
  tickTimers();
  if (n > 0) buzz(15);
}

function openDrawer(recipe, f, sys) {
  const s = session(recipe.id);
  openSheet(`<h2>Ingredients</h2><ul class="mise">${recipe.ingredients.map((ing) => {
    const a = amount(ing, f, sys).text;
    return `<li><label><input type="checkbox" data-mise="${esc(ing.id)}" ${s.used.includes(ing.id) ? "checked" : ""}><span class="box"></span><span>${a ? `<b>${esc(a)}</b> ` : ""}${esc(ing.name)}</span></label></li>`;
  }).join("")}</ul><p class="hint">Tick what you have used.</p>`);
  sheet.querySelectorAll("[data-mise]").forEach((c) => c.addEventListener("change", () => {
    const used = new Set(session(recipe.id).used);
    if (c.checked) used.add(c.dataset.mise); else used.delete(c.dataset.mise);
    saveSession(recipe.id, { used: [...used] });
  }));
}

function openStepList(recipe, current) {
  const map = ingMap(recipe);
  openSheet(`<h2>All steps</h2><ol class="steplist">${recipe.steps.map((st, i) => `<li class="${i === current ? "now" : i < current ? "done" : ""}"><a href="#/cook/${esc(recipe.id)}/${i}">${esc(st.text.replace(/\{([a-z0-9-]+)\}/g, (_, r) => map[r]?.name || r))}</a></li>`).join("")}</ol>`);
  sheet.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeSheet));
}

// ---------- timers ----------

function fmt(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

// A finished timer beeps as well as vibrating: the tablet has no vibration motor. The sound is unlocked on the tap.
let audio = null;
function unlockAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); } catch { audio = null; }
}
function beep() {
  if (!audio) return;
  const t = audio.currentTime;
  for (let i = 0; i < 3; i++) {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t + i * 0.5);
    g.gain.exponentialRampToValueAtTime(0.4, t + i * 0.5 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.5 + 0.35);
    o.connect(g).connect(audio.destination);
    o.start(t + i * 0.5);
    o.stop(t + i * 0.5 + 0.4);
  }
}

function startTimer({ recipeId, step, label, seconds }) {
  unlockAudio();
  const timers = store.get("timers", []).filter((t) => !(t.recipeId === recipeId && t.step === step));
  timers.push({ id: Date.now(), recipeId, step, label, endsAt: Date.now() + seconds * 1000, total: seconds });
  store.set("timers", timers);
  tickTimers();
}

function stopTimer(id) {
  store.set("timers", store.get("timers", []).filter((t) => String(t.id) !== String(id)));
  tickTimers();
}

function openTimerList() {
  const now = Date.now();
  const live = store.get("timers", []);
  openSheet(`<h2>Timers</h2>${live.length ? live.map((t) => `<div class="timerbar${t.endsAt <= now ? " ring" : ""}"><span>${esc(t.label)}</span><span class="t" data-tleft="${t.id}">${t.endsAt <= now ? "Done" : fmt((t.endsAt - now) / 1000)}</span><button class="x" data-stop="${t.id}" aria-label="Stop timer">✕</button></div>`).join("") : `<p class="hint">No timers running.</p>`}
    <p class="hint">Timers keep running when you move between steps.</p>`);
  sheet.querySelectorAll("[data-stop]").forEach((b) => b.addEventListener("click", () => { stopTimer(b.dataset.stop); openTimerList(); }));
}

// Timers live in the top bar on every cook screen: the soonest one counts down, and the current step's own timer
// waits there as a Start button. The bar is rebuilt only when its buttons change, so a tap is never lost mid-press.
function tickTimers() {
  const timers = store.get("timers", []);
  const now = Date.now();
  // Drop timers that finished more than 10 minutes ago.
  const live = timers.filter((t) => t.endsAt > now - 600000);
  if (live.length !== timers.length) store.set("timers", live);
  const el = $("#bar-timer");
  if (el) {
    const running = [...live].sort((a, b) => a.endsAt - b.endsAt);
    const offer = timerOffer && !live.some((t) => t.recipeId === timerOffer.recipeId && t.step === timerOffer.step) ? timerOffer : null;
    const sig = `${running.map((t) => t.id).join(",")}|${offer ? `${offer.recipeId}:${offer.step}` : ""}`;
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.innerHTML = (running.length ? `<button class="tpill" id="timer-list"><span class="ic">⏱</span><b></b>${running.length > 1 ? `<i>+${running.length - 1}</i>` : ""}</button>` : "")
        + (offer ? `<button class="tpill start" id="timer-start" aria-label="Start a ${fmt(offer.seconds)} timer"><span class="ic">▶</span><b>${fmt(offer.seconds)}</b></button>` : "");
      $("#timer-list")?.addEventListener("click", openTimerList);
      $("#timer-start")?.addEventListener("click", () => startTimer(timerOffer));
    }
    if (running.length) {
      const t = running[0];
      const left = (t.endsAt - now) / 1000;
      const b = $("#timer-list");
      b.querySelector("b").textContent = left <= 0 ? "Done" : fmt(left);
      b.classList.toggle("ring", left <= 0);
      b.setAttribute("aria-label", `${t.label}: ${left <= 0 ? "done" : `${fmt(left)} left`}. Show timers.`);
    }
  }
  sheet.querySelectorAll("[data-tleft]").forEach((s) => {
    const t = live.find((x) => String(x.id) === s.dataset.tleft);
    if (t) s.textContent = t.endsAt <= now ? "Done" : fmt((t.endsAt - now) / 1000);
  });
  for (const t of live) {
    if (t.endsAt <= now && !t.rang) {
      t.rang = true;
      store.set("timers", live);
      buzz([300, 150, 300, 150, 300]);
      beep();
    }
  }
  clearTimeout(timerTick);
  if (live.length) timerTick = setTimeout(tickTimers, 1000 - (Date.now() % 1000));
}

// ---------- finish ----------

const heroBroken = new Set();
async function renderDone(id) {
  wake(false);
  const recipe = await getRecipe(id);
  const s = session(id);
  const last = recipe.steps[recipe.steps.length - 1];
  if (!last) return renderLibrary();
  const mins = s.started ? Math.round((Date.now() - s.started) / 60000) : null;
  app.innerHTML = `
    <section class="screen done">
      <div class="plated card">
        <span class="stepno mint">PLATED</span>
        <h1 class="title">${esc(recipe.title)}</h1>
        ${/^\/art\/hero\/[0-9a-f]{32}$/.test(recipe.image || "") && !heroBroken.has(id)
          ? `<figure class="finished"><img class="hero-photo" src="${esc(recipe.image)}" alt="${esc(recipe.title)}, as the creator served it"><figcaption>Photo: ${esc(recipe.credit.site || "the creator")}</figcaption></figure>`
          : `<figure class="finished drawn">${artImg(dishKey(recipe.title), "dishart")}<div class="dish big">${dishSvg(last.dish_after.vessel, stepIngredients(recipe, last))}</div></figure>`}
        <p>${recipe.steps.length} steps${mins !== null ? ` in ${mins} minute${mins === 1 ? "" : "s"}` : ""}.</p>
        <p class="credit">Recipe by <b>${esc(recipe.credit.author || recipe.credit.site || "the creator")}</b>${recipe.credit.url ? ` · <a href="${esc(recipe.credit.url)}" target="_blank" rel="noopener noreferrer">their page ↗</a>` : ""}</p>
        <label class="label" for="note">Note for next time</label>
        <textarea id="note" rows="3" placeholder="Less chili, more garlic…">${esc(store.get(`note.${id}`, ""))}</textarea>
      </div>
      <div class="foot two"><a class="btn" href="#/r/${esc(id)}" id="again">Cook again</a>${saveButton(id, true)}<a class="next" href="#/">Library ▶</a></div>
    </section>`;
  bindSaveButtons(app, () => renderDone(id));
  // A photo that will not load gives way to the drawn dish.
  $(".hero-photo")?.addEventListener("error", () => { heroBroken.add(id); renderDone(id); }, { once: true });
  bindArt(recipe);
  $("#note").addEventListener("input", (e) => store.set(`note.${id}`, e.target.value));
  $("#again").addEventListener("click", () => saveSession(id, { step: 0, started: null, used: [] }));
  saveSession(id, { step: 0, started: null });
}

// ---------- pairing and settings ----------

function guessDeviceName() {
  const ua = navigator.userAgent;
  if (/SM-X|SM-T|Tab/i.test(ua)) return "Galaxy Tab";
  if (/Pixel/i.test(ua)) return "Pixel";
  return /Android/i.test(ua) ? "Android" : "Laptop";
}

function renderPair(code, name = "", go = false) {
  app.innerHTML = `
    <section class="screen pair">
      <header class="hero">${logo()}<p class="tagline">Pair this device so it can import recipes.</p></header>
      <form class="card-flat" id="pair-form">
        <label class="label" for="dev">Name this device</label>
        <input id="dev" value="${esc(name || guessDeviceName())}" maxlength="40">
        <button class="btn primary block" type="submit">Pair this device</button>
        <p class="hint" id="pair-msg">The pairing link works once per device and expires.</p>
      </form>
    </section>`;
  $("#pair-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const r = await api("/api/pair", { method: "POST", body: JSON.stringify({ code, name: $("#dev").value }) });
      store.set("token", r.token);
      resetFreshness();
      history.replaceState(null, "", "/#/");
      route();
    } catch (err) {
      $("#pair-msg").textContent = err.message;
    }
  });
  if (go) $("#pair-form").requestSubmit();
}

async function openSettings() {
  const st = settings();
  openSheet(`<h2>Settings</h2>
    <label class="switch"><input type="checkbox" id="set-calm" ${st.calm ? "checked" : ""}><span class="box"></span>Calm mode: still pictures, no loops</label>
    <label class="switch"><input type="checkbox" id="set-wake" ${st.wake ? "checked" : ""}><span class="box"></span>Keep the screen on while cooking</label>
    <div class="seg wide"><button class="${st.system === "metric" ? "on" : ""}" data-sys="metric">Metric</button><button class="${st.system === "imperial" ? "on" : ""}" data-sys="imperial">Imperial</button></div>
    <h3>This month's AI cost</h3><div id="costs" class="hint">${paired() ? "Loading…" : "Pair this device to see costs."}</div>
    ${paired() ? `<button class="btn block" id="unpair">Unpair this device</button>` : ""}`);
  $("#set-calm").addEventListener("change", (e) => saveSettings({ calm: e.target.checked }));
  $("#set-wake").addEventListener("change", (e) => saveSettings({ wake: e.target.checked }));
  sheet.querySelectorAll("[data-sys]").forEach((b) => b.addEventListener("click", () => { saveSettings({ system: b.dataset.sys }); sheet.querySelectorAll("[data-sys]").forEach((x) => x.classList.toggle("on", x === b)); }));
  const un = $("#unpair");
  if (un) un.addEventListener("click", async () => {
    try { await api("/api/me", { method: "DELETE" }); } catch { /* already unpaired or offline: forget it here anyway */ }
    store.del("token"); store.del("recipes"); resetFreshness(); closeSheet(); route();
  });
  if (paired()) {
    try {
      const c = await api("/api/costs");
      const by = {};
      for (const r of c.rows) {
        const k = `${r.model} · ${r.purpose}`;
        by[k] = by[k] || { n: 0, usd: 0 };
        by[k].n += 1; by[k].usd += r.usd || 0;
      }
      $("#costs").innerHTML = `<p><b>$${c.spent_usd.toFixed(4)}</b> of the $${c.cap_usd} cap in ${esc(c.month)}</p><table class="costs"><tr><th>Model and use</th><th>Calls</th><th>Avg</th></tr>${Object.entries(by).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>$${(v.usd / v.n).toFixed(4)}</td></tr>`).join("") || `<tr><td colspan="3">No AI calls yet.</td></tr>`}</table>`;
    } catch (e) { $("#costs").textContent = e.message; }
  }
}

// ---------- sheet ----------

function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-body" role="dialog" aria-modal="true"><button class="ctl close" id="sheet-close" aria-label="Close">✕</button>${html}</div>`;
  sheet.hidden = false;
  $("#sheet-close").addEventListener("click", closeSheet);
}
function closeSheet() { sheet.hidden = true; sheet.innerHTML = ""; }
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });

// ---------- routing ----------

function safeDecode(s) { try { return decodeURIComponent(s); } catch { return s.replace(/%/g, ""); } }

function route() {
  closeSheet();
  const h = location.hash;
  const pair = h.match(/^#pair=([A-Za-z0-9_-]{16,100})(?:&name=([\w%.' -]{1,60}))?(&go=1)?$/);
  if (pair && paired()) {
    // Already paired: a reopened or restored pairing link must not try a used code again.
    history.replaceState(null, "", "/#/");
    return renderLibrary("This device is already paired.");
  }
  if (pair) return renderPair(pair[1], pair[2] ? safeDecode(pair[2]) : "", !!pair[3]);
  if (h === "#/saved") return renderLibrary("", "saved");
  let m = h.match(/^#\/r\/([\w-]+)(\/check)?$/);
  if (m) return renderPrep(m[1], m[2] ? "check" : "");
  m = h.match(/^#\/cook\/([\w-]+)\/(\d+)$/);
  if (m) return renderCook(m[1], Number(m[2]));
  return renderLibrary();
}

function takeSharedLink() {
  if (location.pathname !== "/share") return;
  const p = new URLSearchParams(location.search);
  const text = `${p.get("url") || ""} ${p.get("text") || ""} ${p.get("title") || ""}`;
  const link = (text.match(/https?:\/\/[^\s]+/) || [])[0];
  if (link) store.set("pendingLink", link);
  history.replaceState(null, "", "/#/");
}

window.addEventListener("hashchange", route);
applyCalm();
takeSharedLink();
route();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
