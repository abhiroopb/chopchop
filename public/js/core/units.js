// Chop Chop units: scaling, metric and imperial, friendly rounding, pan maths. Deterministic, never the AI.

const ML = { tsp: 4.93, tbsp: 14.79, cup: 236.6, ml: 1, l: 1000, floz: 29.57 };
const G = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };

export const COUNT_UNITS = new Set([null, "", "can", "clove", "stick", "bunch", "slice", "piece", "handful", "sprig", "package", "pinch"]);

const NICE = [
  [0, ""], [0.125, "⅛"], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""],
];

/** 1.5 -> "1½", 0.33 -> "⅓", 2 -> "2". Snaps to the nearest kitchen fraction. */
export function niceFraction(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "";
  if (value >= 10) return String(Math.round(value));
  const whole = Math.floor(value);
  const frac = value - whole;
  let best = NICE[0];
  for (const n of NICE) if (Math.abs(n[0] - frac) < Math.abs(best[0] - frac)) best = n;
  if (best[0] === 1) return String(whole + 1);
  if (!best[1]) return String(whole || (value > 0 ? "a pinch of" : "0"));
  return whole ? `${whole}${best[1]}` : best[1];
}

function roundGrams(g) {
  if (g >= 1000) return Math.round(g / 10) * 10;
  if (g >= 100) return Math.round(g / 5) * 5;
  if (g >= 10) return Math.round(g);
  return Math.round(g * 2) / 2;
}

function roundMl(ml) {
  if (ml >= 1000) return Math.round(ml / 10) * 10;
  if (ml >= 100) return Math.round(ml / 5) * 5;
  return Math.round(ml);
}

/** Round a count of whole things (eggs, cans): halves below 3, wholes above. */
export function roundCount(n) {
  if (n <= 0) return 0;
  if (n < 3) return Math.max(0.5, Math.round(n * 2) / 2);
  return Math.round(n);
}

const UNIT_LABEL = {
  tsp: "tsp", tbsp: "tbsp", cup: "cup", ml: "ml", l: "l", floz: "fl oz", g: "g", kg: "kg", oz: "oz", lb: "lb",
  pinch: "pinch", can: "can", clove: "clove", stick: "stick", bunch: "bunch", slice: "slice", piece: "piece",
  handful: "handful", sprig: "sprig", package: "pack",
};

function plural(unit, qty) {
  const label = UNIT_LABEL[unit] || unit || "";
  if (!label || ["tsp", "tbsp", "ml", "l", "g", "kg", "oz", "lb", "fl oz"].includes(label)) return label;
  if (qty > 1) return label === "pinch" ? "pinches" : label === "bunch" ? "bunches" : `${label}s`;
  return label;
}

/**
 * Convert one amount to the chosen system and round it for the kitchen.
 * Spoons stay spoons in both systems (everyone owns them). Returns {qty, unit, text}.
 */
export function convert(qty, unit, system) {
  if (qty === null || qty === undefined) return { qty: null, unit, text: "" };
  let q = qty;
  let u = unit || null;
  if (system === "metric") {
    if (u === "cup" || u === "floz") { q = q * ML[u]; u = "ml"; }
    if (u === "oz") { q = q * G.oz; u = "g"; }
    if (u === "lb") { q = q * G.lb; u = "g"; }
    if (u === "ml" && q >= 1000) { q = q / 1000; u = "l"; }
    if (u === "g" && q >= 1000) { q = q / 1000; u = "kg"; }
  } else if (system === "imperial") {
    if (u === "ml" || u === "l") {
      const ml = u === "l" ? q * 1000 : q;
      if (ml < 15) { q = ml / ML.tsp; u = "tsp"; }
      else if (ml < 60) { q = ml / ML.tbsp; u = "tbsp"; }
      else { q = ml / ML.cup; u = "cup"; }
    }
    if (u === "g" || u === "kg") {
      const g = u === "kg" ? q * 1000 : q;
      // Under 5 g (salt, yeast) stays in grams: an ounce fraction that small is unreadable.
      if (g >= 454) { q = g / G.lb; u = "lb"; } else if (g >= 5) { q = g / G.oz; u = "oz"; } else { q = g; u = "g"; }
    }
  }
  let shown;
  if (u === "g") { q = roundGrams(q); shown = String(q); }
  else if (u === "ml") { q = roundMl(q); shown = String(q); }
  else if (u === "kg" || u === "l") { q = Math.round(q * 100) / 100; shown = String(q); }
  else if (u === "oz" && q >= 4) { q = Math.round(q); shown = String(q); }
  else if (COUNT_UNITS.has(u) && u !== "pinch") { q = roundCount(q); shown = niceFraction(q); }
  else { shown = niceFraction(q); }
  // Amounts too small to measure read as a pinch, never "0 g" or "a pinch of tsp".
  if (qty > 0 && (q === 0 || shown === "0" || shown.startsWith("a pinch"))) return { qty: q, unit: "pinch", text: "a pinch" };
  const unitText = plural(u, q);
  return { qty: q, unit: u, text: unitText ? `${shown} ${unitText}` : shown };
}

/** Area of a pan in square cm. {shape:'round', dims:[diameter]} or {shape:'rect'|'square', dims:[w, l]}; unit cm or in. */
export function panArea(pan) {
  if (!pan || !Array.isArray(pan.dims) || !pan.dims.length) return null;
  const k = pan.unit === "in" ? 2.54 : 1;
  const [a, b] = pan.dims.map((d) => Number(d) * k);
  if (!(a > 0)) return null;
  if (pan.shape === "round") return Math.PI * (a / 2) ** 2;
  if (pan.shape === "square") return a * a;
  return b > 0 ? a * b : a * a;
}

/** Scale factor for a different pan at the same batter depth: new area over old area. */
export function panFactor(fromPan, toPan) {
  const a = panArea(fromPan);
  const b = panArea(toPan);
  if (!a || !b) return 1;
  return b / a;
}

export const COMMON_PANS = [
  { id: "round20", label: "20 cm (8 in) round", shape: "round", dims: [20], unit: "cm" },
  { id: "round23", label: "23 cm (9 in) round", shape: "round", dims: [23], unit: "cm" },
  { id: "square20", label: "20 cm (8 in) square", shape: "square", dims: [20], unit: "cm" },
  { id: "square23", label: "23 cm (9 in) square", shape: "square", dims: [23], unit: "cm" },
  { id: "rect23x33", label: "23 × 33 cm (9 × 13 in)", shape: "rect", dims: [23, 33], unit: "cm" },
  { id: "loaf23x13", label: "23 × 13 cm (9 × 5 in) loaf", shape: "rect", dims: [23, 13], unit: "cm" },
  { id: "loaf21x11", label: "21 × 11 cm (8½ × 4½ in) loaf", shape: "rect", dims: [21, 11], unit: "cm" },
];

/** Advice when a pan change moves batter depth or bake time. */
export function panAdvice(fromPan, toPan) {
  const f = panFactor(fromPan, toPan);
  if (Math.abs(f - 1) < 0.05) return null;
  if (f > 1) return `Bigger pan: amounts scaled ×${f.toFixed(2)}. Check for doneness about 5 minutes early.`;
  return `Smaller pan: amounts scaled ×${f.toFixed(2)}. Start checking at the recipe's time, it may need a little longer if deeper.`;
}

/** Temperatures inside step text, converted: "180°C" -> "350°F" (and back). */
export function convertTemps(text, system) {
  return String(text || "").replace(/(\d{2,3})\s?°\s?([CF])\b/g, (whole, n, scale) => {
    const v = Number(n);
    if (system === "imperial" && scale === "C") return `${Math.round((v * 9) / 5 / 5 + 32 / 5) * 5}°F`;
    if (system === "metric" && scale === "F") return `${Math.round(((v - 32) * 5) / 9 / 5) * 5}°C`;
    return whole;
  });
}

/** Scale and convert one ingredient amount. */
export function amount(ing, factor, system) {
  if (!ing || ing.qty === null || ing.qty === undefined) return { qty: null, unit: ing && ing.unit, text: "" };
  return convert(Number(ing.qty) * factor, ing.unit, system);
}
