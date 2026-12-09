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

function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function rng(seed) {
  let x = seed || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1000) / 1000; };
}

// Each ingredient gets its own look in the dish: a shape that says what it is (rings for onion, wedges for tomato,
// leaves for herbs) and its real colour. Two items in one dish never share a look: a clash takes the next colour.
const LOOKS = [
  [/\bpur[eé]e|passata|tomato paste/, "liquid", "#C0392B", "#E2553F"],
  [/\bwine|port\b|sherry/, "liquid", "#8E1B3A", "#B03A5B"],
  [/\bsoy|tamari|worcestershire|fish sauce|oyster sauce|balsamic|vinegar/, "liquid", "#5A2E0E", "#7B3F00"],
  [/\bstock|broth|dashi/, "liquid", "#E8B96A", "#F5D28A"],
  [/\bcoconut milk|milk|cream|yogurt|yoghurt|buttermilk/, "liquid", "#FFFFFF", "#FFF4D6"],
  [/\bwater/, "liquid", "#8EC5FF", "#BFE0FF"],
  [/\bsauce|paste|curry|salsa|gochujang|miso/, "liquid", "#C0392B", "#E2553F"],
  [/\bred onion|shallot/, "ring", "#C4B5FD", "#E2553F"],
  [/\bonion|leek|scallion|spring onion|green onion/, "ring", "#F7E6FF", "#FFFFFF"],
  [/\bgarlic/, "clove", "#FFF4D6", "#F3EEE3"],
  [/\bginger|galangal/, "chunk", "#F5D28A", "#E9C46A"],
  [/\bcherry tomato/, "round", "#E2553F", "#FF6B6B"],
  [/\btomato|passata/, "wedge", "#E2553F", "#FF6B6B"],
  [/\bcarrot|sweet potato|squash|pumpkin/, "round", "#FF9F43", "#F4A261"],
  [/\bred (bell )?pepper|capsicum/, "strip", "#E2553F", "#FF6B6B"],
  [/\bchil(l)?i|jalape|chile/, "ring", "#E2553F", "#3DAA5C"],
  [/\b(green|bell) pepper|zucchini|courgette|cucumber|celery|broccoli|bean sprout|pea\b|peas\b|edamame/, "cube", "#7BC96F", "#9BD45A"],
  [/\bpotato/, "cube", "#F5D28A", "#FFF4D6"],
  [/\bmushroom/, "cap", "#C9A27E", "#8E6B4E"],
  [/\bbeef|lamb|pork|steak|mince|sausage|bacon|pancetta|chorizo|ham\b/, "chunk", "#8B4A2B", "#B5651D"],
  [/\bchicken|turkey|tofu/, "chunk", "#F2C48D", "#FFE3B8"],
  [/\bsalmon|fish|shrimp|prawn|tuna|cod/, "chunk", "#FF9E80", "#FFC9A8"],
  [/\bpasta|noodle|spaghetti|linguine|macaroni|lasagn/, "noodle", "#F5D28A", "#E9C46A"],
  [/\brice|quinoa|couscous|bulgur|barley|oat/, "grain", "#FFF4D6", "#F3EEE3"],
  [/\bchickpea/, "bean", "#E9C46A", "#F5D28A"],
  [/\bblack bean/, "bean", "#333333", "#555555"],
  [/\bbean|lentil/, "bean", "#B5651D", "#8E5A2B"],
  [/\bspinach|kale|chard|lettuce|cabbage|basil|parsley|cilantro|coriander leaves|mint|dill|thyme|rosemary|oregano|herb|bay/, "leaf", "#3DAA5C", "#6CCB5F"],
  [/\bcheese|parmesan|parmigiano|pecorino|mozzarella|cheddar|gruy/, "shred", "#FFE08A", "#FFD93D"],
  [/\bbutter|ghee/, "pat", "#FFD93D", "#FFE08A"],
  [/\begg/, "egg", "#FFC93C", "#FFFFFF"],
  [/\bflour|cornstarch|cornflour|icing|powdered|baking (soda|powder)|yeast/, "dust", "#FFFFFF", "#F3EEE3"],
  [/\bsugar|honey|syrup/, "dust", "#F4A261", "#FFF4D6"],
  [/\bchocolate|cocoa/, "chunk", "#5A2E0E", "#7B3F00"],
  [/\blemon/, "wedge", "#FFD93D", "#FFF4D6"],
  [/\blime/, "wedge", "#9BD45A", "#7BC96F"],
  [/\bapple|pear/, "wedge", "#F7E6A0", "#7BC96F"],
  [/\bbanana/, "round", "#FFF4D6", "#FFD93D"],
  [/\bberr|raspberr|strawberr|blueberr|cherr/, "round", "#C0392B", "#6A4C93"],
  [/\bnut|almond|pecan|walnut|peanut|pistachio|cashew|sesame/, "bean", "#C89F6A", "#B5651D"],
  [/\boil\b|olive oil/, "sheen", "#FFD93D", "#FFE08A"],
  [/\bsalt|pepper|cumin|paprika|turmeric|cinnamon|spice|masala|chili powder|nutmeg|clove|cardamom|seasoning/, "dot", "#8E5A2B", "#C0392B"],
];
const CATEGORY_LOOK = {
  veg: ["cube", "#7BC96F"], aromatic: ["clove", "#FFF4D6"], herb: ["leaf", "#3DAA5C"], liquid: ["liquid", "#8EC5FF"],
  dairy: ["shred", "#FFF4D6"], fat: ["sheen", "#FFD93D"], grain: ["grain", "#F5D28A"], protein: ["chunk", "#B5651D"],
  sweet: ["dust", "#F4A261"], flour: ["dust", "#FFFFFF"], spice: ["dot", "#8E5A2B"], egg: ["egg", "#FFC93C"],
  sauce: ["liquid", "#C0392B"], other: ["cube", "#C4B5FD"],
};
const SPARE = ["#C4B5FD", "#7BE0C3", "#FF9F43", "#8EC5FF", "#FFC9A8", "#E2553F", "#3DAA5C", "#FFD93D", "#B5651D"];
const POOLED = new Set(["liquid", "sheen"]);

/** The look for each item in a dish, distinct within the dish: {shape, fill, fill2}. */
export function looksFor(items) {
  const used = new Set();
  return items.map((it) => {
    const name = String(it.name || it.id || "").toLowerCase();
    const hit = LOOKS.find(([re]) => re.test(name));
    let [shape, fill, fill2] = hit ? hit.slice(1) : [...(CATEGORY_LOOK[it.category] || CATEGORY_LOOK.other), null];
    fill2 = fill2 || fill;
    let n = hash(name) % SPARE.length;
    for (let tries = 0; used.has(`${shape}|${fill}`) && tries < SPARE.length; tries++) { fill = SPARE[n]; fill2 = fill; n = (n + 1) % SPARE.length; }
    used.add(`${shape}|${fill}`);
    return { shape, fill, fill2 };
  });
}

/** One piece of an ingredient at (x, y), size about 10. */
function piece(look, x, y, r, i) {
  const k = `stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"`;
  const col = i % 2 ? look.fill2 : look.fill;
  const rot = Math.floor(r() * 180);
  switch (look.shape) {
    case "ring": return `<ellipse cx="${x}" cy="${y}" rx="6" ry="4.5" fill="none" stroke="${INK}" stroke-width="4.4"/><ellipse cx="${x}" cy="${y}" rx="6" ry="4.5" fill="none" stroke="${col}" stroke-width="2.4"/>`;
    case "clove": return `<path d="M${x - 4} ${y + 3} q4 -10 8 0 q-4 3 -8 0z" fill="${col}" ${k}/>`;
    case "wedge": return `<path d="M${x - 6} ${y + 3} a6 6 0 0 1 12 0 z" fill="${col}" ${k} transform="rotate(${rot} ${x} ${y})"/>`;
    case "round": return `<circle cx="${x}" cy="${y}" r="5" fill="${col}" ${k}/><circle cx="${x}" cy="${y}" r="1.6" fill="${INK}" opacity=".25"/>`;
    case "strip": return `<rect x="${x - 7}" y="${y - 2}" width="14" height="4" rx="2" fill="${col}" ${k} transform="rotate(${rot} ${x} ${y})"/>`;
    case "cube": return `<rect x="${x - 3.5}" y="${y - 3.5}" width="7" height="7" rx="1.6" fill="${col}" ${k} transform="rotate(${rot % 30} ${x} ${y})"/>`;
    case "cap": return `<path d="M${x - 6} ${y} a6 5 0 0 1 12 0 z" fill="${col}" ${k}/><rect x="${x - 1.6}" y="${y}" width="3.2" height="4" fill="#F3EEE3" ${k}/>`;
    case "chunk": return `<rect x="${x - 5.5}" y="${y - 4}" width="11" height="8" rx="2.5" fill="${col}" ${k} transform="rotate(${(rot % 60) - 30} ${x} ${y})"/>`;
    case "noodle": return `<path d="M${x - 9} ${y} q4 -6 9 0 t9 0" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><path d="M${x - 9} ${y} q4 -6 9 0 t9 0" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>`;
    case "grain": return `<ellipse cx="${x}" cy="${y}" rx="3" ry="1.6" fill="${col}" stroke="${INK}" stroke-width="1" transform="rotate(${rot} ${x} ${y})"/>`;
    case "bean": return `<ellipse cx="${x}" cy="${y}" rx="4.5" ry="3.2" fill="${col}" ${k} transform="rotate(${rot} ${x} ${y})"/>`;
    case "leaf": return `<path d="M${x} ${y} q5 -7 10 0 q-5 7 -10 0z" fill="${col}" ${k} transform="rotate(${rot} ${x + 5} ${y})"/>`;
    case "shred": return `<path d="M${x - 5} ${y - 2} l10 3" stroke="${INK}" stroke-width="3.6" stroke-linecap="round"/><path d="M${x - 5} ${y - 2} l10 3" stroke="${col}" stroke-width="1.8" stroke-linecap="round"/>`;
    case "pat": return `<rect x="${x - 6}" y="${y - 4}" width="12" height="8" rx="1.5" fill="${col}" ${k}/>`;
    case "egg": return `<ellipse cx="${x}" cy="${y}" rx="9" ry="7" fill="#fff" ${k}/><circle cx="${x}" cy="${y}" r="4" fill="${look.fill}" ${k}/>`;
    case "dust": return `<circle cx="${x}" cy="${y}" r="${2 + r() * 2}" fill="${col}" stroke="${INK}" stroke-width="1"/>`;
    case "dot": return `<circle cx="${x}" cy="${y}" r="1.7" fill="${col}"/>`;
    default: return `<rect x="${x - 3.5}" y="${y - 3.5}" width="7" height="7" rx="1.8" fill="${col}" ${k}/>`;
  }
}

/** Pieces for one ingredient, scattered inside an ellipse (cx, cy, rx, ry). */
function sprites(item, look, area, idx) {
  const r = rng(hash(item.id || item.name) + idx * 97);
  if (POOLED.has(look.shape)) {
    const big = look.shape === "liquid";
    return `<ellipse cx="${area.cx}" cy="${area.cy}" rx="${area.rx * (big ? 0.85 : 0.5)}" ry="${area.ry * (big ? 0.75 : 0.4)}" fill="${look.fill}" opacity="${big ? 0.85 : 0.6}"/>`;
  }
  const n = look.shape === "dot" || look.shape === "grain" ? 9 : look.shape === "egg" ? 1 : look.shape === "dust" ? 6 : 5;
  let out = "";
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.75;
    out += piece(look, area.cx + Math.cos(a) * area.rx * d, area.cy + Math.sin(a) * area.ry * d, r, i);
  }
  return out;
}

/** A small key swatch for one look, for the list beside the dish. */
export function swatchSvg(look) {
  const r = rng(7);
  const inner = POOLED.has(look.shape)
    ? `<circle cx="12" cy="12" r="8" fill="${look.fill}" ${S.replace("2.5", "2")}/>`
    : look.shape === "egg" || look.shape === "dot" || look.shape === "grain" || look.shape === "dust"
      ? [[8, 9], [15, 10], [11, 15]].map(([x, y], i) => piece(look, x, y, r, i)).join("").replace(/rx="9" ry="7"/, 'rx="7" ry="5.5"')
      : piece(look, 12, 12, r, 0);
  return `<svg viewBox="0 0 24 24" class="swatch" aria-hidden="true">${inner}</svg>`;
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
  const looks = looksFor(items);
  const order = items.map((it, i) => ({ it, look: looks[i] })).sort((a, b) => (POOLED.has(b.look.shape) ? 1 : 0) - (POOLED.has(a.look.shape) ? 1 : 0));
  const inner = order.map(({ it, look }, i) => sprites(it, look, art.area, i)).join("");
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
