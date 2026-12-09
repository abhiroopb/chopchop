// Chop Chop art: action loops, the dish strip and the measure visualiser, all as inline SVG.
// The AI never draws: it only picks an action, a vessel and ingredient categories; these pictures are fixed.

const INK = "#111";
const S = `stroke="${INK}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"`;

// ---------- action loops (72 x 72) ----------

const LOOPS = {
  chop: `
    <rect x="6" y="46" width="60" height="16" rx="4" fill="#F2C48D" ${S}/>
    <path d="M12 46 a11 11 0 0 1 22 0 z" fill="#F7E6FF" ${S}/>
    <rect class="a-bit" x="40" y="38" width="6" height="6" rx="1.5" fill="#F7E6FF" stroke="${INK}" stroke-width="1.6"/>
    <rect class="a-bit d2" x="47" y="40" width="6" height="6" rx="1.5" fill="#F7E6FF" stroke="${INK}" stroke-width="1.6"/>
    <rect class="a-bit d3" x="43" y="40" width="5" height="5" rx="1.5" fill="#F7E6FF" stroke="${INK}" stroke-width="1.6"/>
    <g class="a-knife">
      <path d="M36 44 L58 16 L64 22 L42 46 Z" fill="#E8EEF2" ${S}/>
      <rect x="56" y="6" width="9" height="18" rx="3" transform="rotate(40 60 15)" fill="#FF6B6B" ${S}/>
    </g>`,
  pour: `
    <path d="M18 58 h40 l-4 10 h-32 z" fill="#fff" ${S}/>
    <rect x="20" y="52" width="36" height="7" rx="2" fill="#E2553F" stroke="${INK}" stroke-width="2"/>
    <rect class="a-stream" x="34" y="30" width="5" height="22" rx="2" fill="#E2553F"/>
    <g class="a-tilt"><rect x="30" y="6" width="24" height="26" rx="3" fill="#C8D3DA" ${S}/><rect x="30" y="14" width="24" height="10" fill="#FFD93D" stroke="${INK}" stroke-width="2"/></g>`,
  stir: `
    <path d="M10 40 h52 v18 a8 8 0 0 1 -8 8 h-36 a8 8 0 0 1 -8 -8 z" fill="#5a5a5a" ${S}/>
    <ellipse cx="36" cy="40" rx="26" ry="6" fill="#E2553F" ${S}/>
    <g class="a-stir"><rect x="34" y="6" width="5" height="38" rx="2.5" fill="#C98B4B" ${S}/><ellipse cx="36.5" cy="42" rx="6" ry="3.5" fill="#C98B4B" ${S}/></g>
    <circle class="a-steam" cx="22" cy="26" r="3" fill="#fff" stroke="${INK}" stroke-width="1.6"/>
    <circle class="a-steam d2" cx="52" cy="24" r="3" fill="#fff" stroke="${INK}" stroke-width="1.6"/>`,
  whisk: `
    <path d="M8 40 q28 34 56 0 z" fill="#fff" ${S}/>
    <ellipse cx="36" cy="40" rx="28" ry="5" fill="#FFF1B8" ${S}/>
    <g class="a-whisk">
      <rect x="33" y="4" width="6" height="18" rx="3" fill="#FF6B6B" ${S}/>
      <path d="M36 22 C 24 30, 26 44, 36 46 C 46 44, 48 30, 36 22 Z" fill="none" ${S}/>
      <path d="M36 22 C 30 32, 31 42, 36 46 C 41 42, 42 32, 36 22" fill="none" stroke="${INK}" stroke-width="2"/>
    </g>`,
  measure: `
    <path d="M14 34 h44 l-4 30 h-36 z" fill="#fff" ${S}/>
    <g class="a-scoop"><ellipse cx="44" cy="20" rx="10" ry="6" fill="#E8EEF2" ${S}/><rect x="52" y="10" width="16" height="5" rx="2.5" transform="rotate(-25 52 12)" fill="#E8EEF2" ${S}/></g>
    <circle class="a-grain" cx="40" cy="30" r="2" fill="${INK}"/>
    <circle class="a-grain d2" cx="45" cy="31" r="2" fill="${INK}"/>
    <circle class="a-grain d3" cx="42" cy="33" r="2" fill="${INK}"/>`,
  bake: `
    <rect x="8" y="10" width="56" height="54" rx="6" fill="#fff" ${S}/>
    <rect x="15" y="26" width="42" height="30" rx="3" fill="#2b2b2b" ${S}/>
    <circle cx="20" cy="17" r="3" fill="#FF6B6B" stroke="${INK}" stroke-width="2"/><circle cx="30" cy="17" r="3" fill="#FFD93D" stroke="${INK}" stroke-width="2"/>
    <rect x="22" y="44" width="28" height="9" rx="2" fill="#C98B4B" stroke="${INK}" stroke-width="2"/>
    <path class="a-heat" d="M24 40 q3 -4 0 -8 q-3 -4 0 -8" fill="none" stroke="#FF6B6B" stroke-width="2.5"/>
    <path class="a-heat d2" d="M36 40 q3 -4 0 -8 q-3 -4 0 -8" fill="none" stroke="#FF6B6B" stroke-width="2.5"/>
    <path class="a-heat d3" d="M48 40 q3 -4 0 -8 q-3 -4 0 -8" fill="none" stroke="#FF6B6B" stroke-width="2.5"/>`,
  do: `
    <circle cx="36" cy="38" r="20" fill="#FFD93D" ${S}/>
    <path class="a-pop" d="M36 8 v8 M60 18 l-6 6 M12 18 l6 6 M64 40 h-8 M8 40 h8" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
    <path d="M27 38 l6 6 l12 -13" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`,
};

export function loopSvg(loop) {
  const body = LOOPS[loop] || LOOPS.do;
  return `<svg viewBox="0 0 72 72" class="loop-svg loop-${loop}" aria-hidden="true">${body}</svg>`;
}

// ---------- dish strip ----------

const SPRITE_COLORS = {
  veg: ["#E2553F", "#FF9F43", "#7BC96F"], aromatic: ["#F7E6FF", "#FFF4D6"], herb: ["#3DAA5C", "#6CCB5F"],
  liquid: ["#8EC5FF"], dairy: ["#FFF4D6", "#FFE08A"], fat: ["#FFD93D"], grain: ["#F5D28A", "#E9C46A"],
  protein: ["#B5651D", "#D9895B"], sweet: ["#7B3F00", "#F4A261"], flour: ["#FFFFFF", "#F3EEE3"], spice: ["#C0392B", "#8E5A2B", "#333"],
  egg: ["#FFC93C"], sauce: ["#C0392B"], other: ["#C4B5FD", "#FFC9A8"],
};

function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function rng(seed) {
  let x = seed || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1000) / 1000; };
}

/** Sprites for one ingredient, scattered inside an ellipse (cx, cy, rx, ry). */
function sprites(item, area, idx) {
  const cat = item.category || "other";
  const colors = SPRITE_COLORS[cat] || SPRITE_COLORS.other;
  const r = rng(hash(item.id || item.name) + idx * 97);
  const pick = () => {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.78;
    return [area.cx + Math.cos(a) * area.rx * d, area.cy + Math.sin(a) * area.ry * d];
  };
  const col = () => colors[Math.floor(r() * colors.length)];
  let out = "";
  const n = cat === "liquid" || cat === "sauce" || cat === "fat" ? 1 : cat === "spice" ? 6 : 5;
  for (let i = 0; i < n; i++) {
    const [x, y] = pick();
    switch (cat) {
      case "liquid": case "sauce": case "fat":
        out += `<ellipse cx="${area.cx}" cy="${area.cy}" rx="${area.rx * (cat === "fat" ? 0.55 : 0.85)}" ry="${area.ry * (cat === "fat" ? 0.45 : 0.75)}" fill="${col()}" opacity="${cat === "fat" ? 0.55 : 0.8}"/>`;
        break;
      case "herb":
        out += `<path d="M${x} ${y} q5 -7 10 0 q-5 7 -10 0z" fill="${col()}" stroke="${INK}" stroke-width="1.2" transform="rotate(${Math.floor(r() * 180)} ${x + 5} ${y})"/>`;
        break;
      case "grain":
        out += `<path d="M${x} ${y} q8 -6 16 2" fill="none" stroke="${col()}" stroke-width="4" stroke-linecap="round"/><path d="M${x} ${y} q8 -6 16 2" fill="none" stroke="${INK}" stroke-width="1" stroke-linecap="round" opacity=".5"/>`;
        break;
      case "spice":
        out += `<circle cx="${x}" cy="${y}" r="1.6" fill="${col()}"/>`;
        break;
      case "egg":
        out += i ? "" : `<ellipse cx="${x}" cy="${y}" rx="10" ry="8" fill="#fff" stroke="${INK}" stroke-width="1.4"/><circle cx="${x}" cy="${y}" r="4.5" fill="${col()}" stroke="${INK}" stroke-width="1.2"/>`;
        break;
      case "flour": case "dairy":
        out += `<circle cx="${x}" cy="${y}" r="${4 + r() * 3}" fill="${col()}" stroke="${INK}" stroke-width="1.2"/>`;
        break;
      case "protein": case "sweet":
        out += `<rect x="${x - 5}" y="${y - 4}" width="10" height="8" rx="2.5" fill="${col()}" stroke="${INK}" stroke-width="1.3" transform="rotate(${Math.floor(r() * 60) - 30} ${x} ${y})"/>`;
        break;
      default:
        out += `<rect x="${x - 3.5}" y="${y - 3.5}" width="7" height="7" rx="1.8" fill="${col()}" stroke="${INK}" stroke-width="1.2"/>`;
    }
  }
  return out;
}

const VESSEL_ART = {
  pan: { area: { cx: 120, cy: 52, rx: 52, ry: 26 }, back: `<rect x="176" y="46" width="58" height="12" rx="6" fill="${INK}"/><ellipse cx="120" cy="52" rx="64" ry="36" fill="#3a3a3a" ${S}/><ellipse cx="120" cy="52" rx="54" ry="28" fill="#555"/>` },
  pot: { area: { cx: 120, cy: 44, rx: 50, ry: 14 }, back: `<rect x="44" y="38" width="16" height="8" rx="3" fill="${INK}"/><rect x="180" y="38" width="16" height="8" rx="3" fill="${INK}"/><path d="M58 40 h124 v38 a10 10 0 0 1 -10 10 h-104 a10 10 0 0 1 -10 -10 z" fill="#5a5a5a" ${S}/><ellipse cx="120" cy="42" rx="62" ry="14" fill="#444" ${S}/>` },
  bowl: { area: { cx: 120, cy: 40, rx: 54, ry: 12 }, back: `<path d="M56 38 q64 66 128 0 z" fill="#fff" ${S}/><ellipse cx="120" cy="38" rx="64" ry="14" fill="#F3EEE3" ${S}/>` },
  tin: { area: { cx: 120, cy: 50, rx: 56, ry: 20 }, back: `<path d="M52 26 h136 l-8 58 h-120 z" fill="#C8D3DA" ${S}/><rect x="62" y="32" width="116" height="44" rx="3" fill="#B0BCC4" stroke="${INK}" stroke-width="2"/>` },
  board: { area: { cx: 120, cy: 52, rx: 60, ry: 18 }, back: `<rect x="40" y="28" width="160" height="50" rx="10" fill="#F2C48D" ${S}/><circle cx="186" cy="40" r="5" fill="#fff" stroke="${INK}" stroke-width="2"/>` },
};

const VESSEL_NAME = { pan: "In the pan", pot: "In the pot", bowl: "In the bowl", tin: "In the tin", board: "On the board" };

/** The dish strip: the vessel with what is in it now. items: [{id, name, category}]. */
export function dishSvg(vessel, items) {
  const art = VESSEL_ART[vessel] || VESSEL_ART.bowl;
  // Liquids first so solids sit on top.
  const order = [...items].sort((a, b) => (["liquid", "sauce", "fat"].includes(b.category) ? 1 : 0) - (["liquid", "sauce", "fat"].includes(a.category) ? 1 : 0));
  const inner = order.map((it, i) => sprites(it, art.area, i)).join("");
  return `<svg viewBox="0 0 240 100" class="dish-svg" role="img" aria-label="${VESSEL_NAME[vessel] || "Dish"}">${art.back}${inner}</svg>`;
}

export function vesselName(vessel) {
  return VESSEL_NAME[vessel] || "In the dish";
}

// ---------- measure visualiser ----------

// Typical weights, for "about 1 large onion" captions.
const ITEM_GRAMS = [
  ["onion", 150, "onion"], ["shallot", 40, "shallot"], ["garlic", 5, "clove"], ["tomato", 120, "tomato"], ["carrot", 70, "carrot"],
  ["potato", 200, "potato"], ["egg", 50, "egg"], ["lemon", 100, "lemon"], ["butter", 113, "US stick of butter"], ["apple", 180, "apple"],
  ["banana", 120, "banana"], ["pepper", 150, "pepper"], ["zucchini", 200, "zucchini"], ["courgette", 200, "courgette"], ["chicken breast", 200, "chicken breast"],
];

function spoonSvg(fill, label) {
  const f = Math.max(0.05, Math.min(1, fill));
  return `<svg viewBox="0 0 96 56" class="measure-svg" aria-hidden="true">
    <rect x="52" y="22" width="40" height="10" rx="5" fill="#E8EEF2" ${S}/>
    <ellipse cx="30" cy="27" rx="24" ry="15" fill="#E8EEF2" ${S}/>
    <clipPath id="sp${label}"><ellipse cx="30" cy="27" rx="21" ry="12"/></clipPath>
    <rect x="6" y="${39 - 24 * f}" width="48" height="${24 * f}" fill="#FFD93D" clip-path="url(#sp${label})"/>
    <ellipse cx="30" cy="27" rx="21" ry="12" fill="none" stroke="${INK}" stroke-width="1.5"/>
  </svg>`;
}

function cupSvg(fill) {
  const f = Math.max(0.04, Math.min(1, fill));
  const top = 10;
  const bottom = 52;
  const y = bottom - (bottom - top) * f;
  return `<svg viewBox="0 0 70 60" class="measure-svg" aria-hidden="true">
    <path d="M10 8 h40 l-4 46 h-32 z" fill="#fff" ${S}/>
    <path d="M${10 + (y - 8) * 0.087} ${y} h${40 - 2 * (y - 8) * 0.087} l${-(bottom - y) * 0.087} ${bottom - y} h-${32 - 0} z" fill="#8EC5FF" opacity=".9"/>
    <path d="M50 16 q14 2 12 14 q-2 10 -14 10" fill="none" ${S}/>
    <line x1="${8 + (y - 8) * 0.087}" y1="${y}" x2="${52 - (y - 8) * 0.087}" y2="${y}" stroke="${INK}" stroke-width="2.5" stroke-dasharray="4 3"/>
  </svg>`;
}

function canSvg(count) {
  const n = Math.min(4, Math.max(1, Math.ceil(count)));
  let out = "";
  for (let i = 0; i < n; i++) {
    const x = 6 + i * 26;
    const partial = i === n - 1 && count % 1 > 0.01;
    out += `<g opacity="${partial ? 0.55 : 1}"><rect x="${x}" y="10" width="22" height="34" rx="3" fill="#C8D3DA" ${S}/><rect x="${x}" y="18" width="22" height="16" fill="#E2553F" stroke="${INK}" stroke-width="2"/></g>`;
  }
  return `<svg viewBox="0 0 ${12 + n * 26} 54" class="measure-svg" aria-hidden="true">${out}</svg>`;
}

function stickSvg(count) {
  const f = Math.max(0.1, Math.min(1, count % 1 || 1));
  const n = Math.max(1, Math.ceil(count));
  return `<svg viewBox="0 0 110 ${14 + n * 18}" class="measure-svg" aria-hidden="true">${Array.from({ length: n }, (_, i) => {
    const last = i === n - 1;
    const w = last ? 96 * f : 96;
    return `<rect x="6" y="${6 + i * 18}" width="96" height="14" rx="3" fill="#FFF7CC" stroke="${INK}" stroke-width="1.5" stroke-dasharray="3 3"/><rect x="6" y="${6 + i * 18}" width="${w}" height="14" rx="3" fill="#FFD93D" ${S}/>`;
  }).join("")}</svg>`;
}

function countSvg(count) {
  const n = Math.min(12, Math.max(1, Math.round(count)));
  const dots = Array.from({ length: n }, (_, i) => `<circle cx="${12 + (i % 6) * 20}" cy="${12 + Math.floor(i / 6) * 20}" r="8" fill="#FFD93D" stroke="${INK}" stroke-width="2"/>`).join("");
  return `<svg viewBox="0 0 ${4 + Math.min(n, 6) * 20} ${n > 6 ? 44 : 24}" class="measure-svg" aria-hidden="true">${dots}</svg>`;
}

function scaleSvg(grams) {
  const turn = Math.min(300, (grams / 1000) * 300);
  return `<svg viewBox="0 0 70 60" class="measure-svg" aria-hidden="true">
    <rect x="6" y="20" width="58" height="34" rx="8" fill="#fff" ${S}/>
    <rect x="12" y="10" width="46" height="8" rx="3" fill="#E8EEF2" ${S}/>
    <circle cx="35" cy="37" r="12" fill="#FFF7CC" stroke="${INK}" stroke-width="2"/>
    <line x1="35" y1="37" x2="35" y2="27" stroke="#FF6B6B" stroke-width="3" stroke-linecap="round" transform="rotate(${turn} 35 37)"/>
  </svg>`;
}

/**
 * A picture people already know for an amount, plus a caption. qty and unit are already scaled and converted.
 * Returns null when no picture helps (a pinch, "to taste").
 */
export function measureArt(qty, unit, name, gramsHint = null) {
  if (qty === null || qty === undefined) return null;
  const lname = String(name || "").toLowerCase();
  const id = Math.floor(Math.random() * 1e6);
  if (unit === "tsp" || unit === "tbsp") {
    const whole = Math.floor(qty);
    const frac = qty - whole;
    const label = unit === "tsp" ? "teaspoon" : "tablespoon";
    const parts = [];
    for (let i = 0; i < Math.min(whole, 4); i++) parts.push(spoonSvg(1, `${id}${i}`));
    if (frac > 0.05 || !whole) parts.push(spoonSvg(frac || 1, `${id}f`));
    const caption = frac > 0.05 && whole ? `${whole} full ${label}${whole > 1 ? "s" : ""} and one part-filled` : whole ? `${whole} level ${label}${whole > 1 ? "s" : ""}` : `a ${label}, filled to the line`;
    return { svg: parts.join(""), caption };
  }
  if (unit === "cup") {
    const whole = Math.floor(qty);
    const frac = qty - whole;
    const parts = [];
    for (let i = 0; i < Math.min(whole, 4); i++) parts.push(cupSvg(1));
    if (frac > 0.05 || !whole) parts.push(cupSvg(frac || 1));
    return { svg: parts.join(""), caption: frac > 0.05 ? `fill to the dashed line on the last cup` : `${whole} full cup${whole > 1 ? "s" : ""}` };
  }
  if (unit === "ml" || unit === "l" || unit === "floz") {
    const ml = unit === "l" ? qty * 1000 : unit === "floz" ? qty * 29.6 : qty;
    if (ml <= 20) return { svg: spoonSvg(Math.min(1, ml / 15), `${id}m`), caption: `about ${Math.round(ml / 5) || 1} teaspoon${ml >= 10 ? "s" : ""}` };
    return { svg: cupSvg(Math.min(1, ml / 500)), caption: `a 500 ml jug filled to the line (${Math.round(ml)} ml)` };
  }
  if (unit === "can") return { svg: canSvg(qty), caption: qty === 1 ? "one standard can" : `${qty} standard cans` };
  if (unit === "stick" && /butter|margarine/.test(lname)) return { svg: stickSvg(qty), caption: "US butter sticks; cut at the mark" };
  if (unit === "stick") return qty >= 1 && qty <= 12 ? { svg: countSvg(qty), caption: `${qty} ${qty === 1 ? "stick" : "sticks"}` } : null;
  if (unit === "g" || unit === "kg" || unit === "oz" || unit === "lb" || gramsHint) {
    const g = gramsHint || (unit === "kg" ? qty * 1000 : unit === "oz" ? qty * 28.35 : unit === "lb" ? qty * 453.6 : qty);
    const item = ITEM_GRAMS.find(([word]) => lname.includes(word));
    if (item) {
      const n = g / item[1];
      const nice = n < 0.4 ? "a small piece of a" : n < 0.75 ? "about half a" : n < 1.3 ? "about 1" : `about ${Math.round(n)}`;
      return { svg: n >= 0.75 && n < 12.5 ? countSvg(n) : scaleSvg(g), caption: `${nice} ${item[2]}${n >= 1.5 ? "s" : ""}`.replace("1 US stick", "1 US stick") };
    }
    return { svg: scaleSvg(g), caption: "on the scale" };
  }
  if (!unit || unit === "clove" || unit === "piece" || unit === "slice") {
    if (qty >= 1 && qty <= 12) return { svg: countSvg(qty), caption: `${qty % 1 ? qty.toFixed(1) : qty} ${unit || "whole"}` };
  }
  return null;
}
