// Chop Chop shared parsing: ingredient lines, quantities, times, verbs, vessels.
// Pure functions, used by the Worker (stub rewrite, validator) and the app (scaling, display).

const UNICODE_FRACTIONS = {
  "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅕": 0.2, "⅖": 0.4, "⅗": 0.6, "⅘": 0.8,
  "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
};
const FRACTION_CHARS = Object.keys(UNICODE_FRACTIONS).join("");

// Canonical unit -> aliases.
export const UNIT_ALIASES = {
  tsp: ["teaspoons", "teaspoon", "tsps", "tsp", "t"],
  tbsp: ["tablespoons", "tablespoon", "tbsps", "tbsp", "tbs", "tbl", "T"],
  cup: ["cups", "cup", "c"],
  ml: ["millilitres", "milliliters", "millilitre", "milliliter", "mls", "ml"],
  l: ["litres", "liters", "litre", "liter", "l"],
  floz: ["fluid ounces", "fluid ounce", "fl oz", "fl. oz."],
  g: ["grams", "gram", "gr", "g"],
  kg: ["kilograms", "kilogram", "kgs", "kg"],
  oz: ["ounces", "ounce", "oz"],
  lb: ["pounds", "pound", "lbs", "lb"],
  pinch: ["pinches", "pinch"],
  can: ["cans", "can", "tins", "tin"],
  clove: ["cloves", "clove"],
  stick: ["sticks", "stick"],
  bunch: ["bunches", "bunch"],
  slice: ["slices", "slice"],
  piece: ["pieces", "piece"],
  handful: ["handfuls", "handful"],
  sprig: ["sprigs", "sprig"],
  package: ["packages", "package", "packets", "packet", "pkg"],
};

export const UNITS = Object.keys(UNIT_ALIASES);

const ALIAS_LIST = Object.entries(UNIT_ALIASES)
  .flatMap(([unit, aliases]) => aliases.map((a) => [a, unit]))
  .sort((a, b) => b[0].length - a[0].length);

const SIZE_WORDS = ["small", "medium", "large", "big", "extra-large", "heaped", "heaping", "level", "scant", "generous"];

/** Parse a number token: "1", "1.5", "1/2", "1 1/2", "1½", "½". Returns null when none. */
export function parseNumber(text) {
  const s = String(text || "").trim();
  if (!s) return null;
  let m = s.match(new RegExp(`^(\\d+)\\s*([${FRACTION_CHARS}])`));
  if (m) return Number(m[1]) + UNICODE_FRACTIONS[m[2]];
  m = s.match(new RegExp(`^([${FRACTION_CHARS}])`));
  if (m) return UNICODE_FRACTIONS[m[1]];
  m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/);
  if (m && Number(m[3])) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = s.match(/^(\d+)\s*\/\s*(\d+)/);
  if (m && Number(m[2])) return Number(m[1]) / Number(m[2]);
  m = s.match(/^(\d+(?:[.,]\d+)?)/);
  if (m) return Number(m[1].replace(",", "."));
  return null;
}

const NUM_RE = `(?:\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*/\\s*\\d+|\\d+\\s*[${FRACTION_CHARS}]|[${FRACTION_CHARS}]|\\d+(?:[.,]\\d+)?)`;
const LEAD_RE = new RegExp(`^\\s*(${NUM_RE})(?:\\s*(?:-|–|to)\\s*(${NUM_RE}))?\\s*`);

/** Words in a name that carry no identity ("fresh", "chopped"...). */
const NOISE = new Set([
  "fresh", "freshly", "chopped", "finely", "roughly", "diced", "minced", "sliced", "thinly", "grated", "ground",
  "large", "small", "medium", "of", "the", "a", "an", "to", "taste", "for", "and", "or", "plus", "more", "extra",
  "about", "approx", "approximately", "peeled", "crushed", "softened", "melted", "room", "temperature", "cold",
  "warm", "hot", "packed", "lightly", "beaten", "whole", "halved", "quartered", "cut", "into", "pieces", "piece",
  "optional", "divided", "good", "quality", "best", "unsalted", "salted", "dried", "kosher", "sea", "fine",
  "coarse", "boneless", "skinless", "raw", "cooked", "ripe", "x", "inch", "cm", "in", "can", "tin", "cans",
  "drained", "rinsed", "trimmed", "stemmed", "seeded", "plain", "all-purpose", "all", "purpose", "extra-virgin",
  "virgin", "low-sodium", "sodium", "store-bought", "homemade", "shredded", "torn", "leaves", "leaf", "stalks",
  "stalk", "sprigs", "sprig", "bunch", "handful", "pinch", "spray", "cooking", "frozen", "thawed", "smashed",
]);

const IRREGULAR_PLURALS = { tomatoes: "tomato", potatoes: "potato", leaves: "leaf", cloves: "clove", knives: "knife" };

export function singular(word) {
  const w = word.toLowerCase();
  if (IRREGULAR_PLURALS[w]) return IRREGULAR_PLURALS[w];
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("oes") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("ches") || w.endsWith("shes")) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) return w.slice(0, -1);
  return w;
}

/** Key words that identify an ingredient in step text ("red onion, finely chopped" -> ["onion", "red"]). */
export function keyWords(name) {
  const head = String(name || "").toLowerCase().split(/[,(;]/)[0];
  const words = head.match(/[a-z][a-z'-]+/g) || [];
  const keep = words.filter((w) => !NOISE.has(w)).map(singular);
  // The last word is usually the noun ("red onion" -> onion); keep the others as weaker hints.
  return keep.length ? [keep[keep.length - 1], ...keep.slice(0, -1).reverse()] : [];
}

export function slug(text) {
  return String(text || "item").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "item";
}

/**
 * Parse one ingredient line ("2 1/2 cups (300 g) plain flour, sifted").
 * Returns {qty, qty_max, unit, name, note, source_text}. qty is null for "salt to taste".
 */
export function parseIngredientLine(line) {
  const source_text = String(line || "").replace(/\s+/g, " ").trim();
  let rest = source_text.replace(/^[-•▢□☐]\s?/, "").trim();
  let qty = null;
  let qty_max = null;
  let unit = null;
  const lead = rest.match(LEAD_RE);
  if (lead) {
    qty = parseNumber(lead[1]);
    qty_max = lead[2] ? parseNumber(lead[2]) : null;
    rest = rest.slice(lead[0].length);
  } else if (/^(a|an|one)\s+/i.test(rest)) {
    qty = 1;
    rest = rest.replace(/^(a|an|one)\s+/i, "");
  }
  // A parenthesised size after the number: "1 (14 oz) can tomatoes"
  let sizeNote = "";
  const paren = rest.match(/^\(([^)]+)\)\s?/);
  if (paren) {
    sizeNote = paren[1];
    rest = rest.slice(paren[0].length).trim();
  }
  for (const size of SIZE_WORDS) {
    const re = new RegExp(`^${size}\\s+`, "i");
    if (re.test(rest)) {
      sizeNote = sizeNote ? `${sizeNote}, ${size}` : size;
      rest = rest.replace(re, "");
      break;
    }
  }
  if (qty !== null) {
    for (const [alias, canon] of ALIAS_LIST) {
      const caseSensitive = alias === "T" || alias === "t";
      const escaped = alias.replace(/[.]/g, "\\.");
      const re = new RegExp(`^${escaped}(?![a-z])\\.?\\s?`, caseSensitive ? "" : "i");
      if (re.test(rest)) {
        unit = canon;
        rest = rest.replace(re, "").trim();
        break;
      }
    }
    rest = rest.replace(/^of\s+/i, "");
    const after = rest.match(/^\(([^)]+)\)\s?/);
    if (after) {
      sizeNote = sizeNote ? `${sizeNote}, ${after[1]}` : after[1];
      rest = rest.slice(after[0].length).trim();
    }
  }
  let name = rest;
  let note = "";
  const cut = rest.search(/[,(]/);
  if (cut > 0) {
    name = rest.slice(0, cut);
    note = rest.slice(cut + 1).replace(/\)\s?$/, "").trim();
  }
  if (sizeNote) note = note ? `${sizeNote}; ${note}` : sizeNote;
  name = name.replace(/\s+/g, " ").trim();
  return { qty, qty_max, unit, name, note, source_text };
}

/** Longest duration in a step, in seconds ("simmer 10-12 minutes" -> 720). */
export function parseTimerSec(text) {
  const re = /(\d+(?:[.,]\d+)?)(?:\s?(?:-|–|to)\s?(\d+(?:[.,]\d+)?))?\s?(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/gi;
  let best = null;
  for (const m of String(text || "").matchAll(re)) {
    const n = Number((m[2] || m[1]).replace(",", "."));
    const u = m[3].toLowerCase();
    const sec = u.startsWith("h") ? n * 3600 : u.startsWith("m") ? n * 60 : n;
    if (best === null || sec > best) best = sec;
  }
  return best === null ? null : Math.round(best);
}

// The fixed verb list (plan: about 15 verbs). Each maps to one of the animated loops.
export const ACTIONS = [
  "chop", "dice", "mince", "slice", "whisk", "stir", "fold", "knead", "pour", "measure", "saute", "boil", "simmer",
  "bake", "rest", "season", "do",
];

// Which loop animation each action plays (6 loops in milestone 0 plus a generic one).
export const ACTION_LOOP = {
  chop: "chop", dice: "chop", mince: "chop", slice: "chop",
  whisk: "whisk", fold: "stir", stir: "stir", knead: "stir", saute: "stir", simmer: "stir", boil: "stir",
  pour: "pour", measure: "measure", season: "measure",
  bake: "bake", rest: "do", do: "do",
};

// Display word for each action (the big verb on the step card).
export const ACTION_LABEL = {
  chop: "Chop", dice: "Dice", mince: "Mince", slice: "Slice", whisk: "Whisk", stir: "Stir", fold: "Fold",
  knead: "Knead", pour: "Pour", measure: "Add", saute: "Sauté", boil: "Boil", simmer: "Simmer", bake: "Bake",
  rest: "Rest", season: "Season", do: "Do",
};

const VERB_WORDS = [
  ["chop", ["chop", "cut", "quarter", "halve"]],
  ["dice", ["dice", "cube"]],
  ["mince", ["mince", "grate", "zest", "crush"]],
  ["slice", ["slice", "shred", "julienne"]],
  ["whisk", ["whisk", "beat", "whip", "cream"]],
  ["fold", ["fold"]],
  ["knead", ["knead", "shape", "roll"]],
  ["pour", ["pour", "drizzle", "transfer", "spoon", "scrape", "spread", "drain"]],
  ["measure", ["measure", "weigh", "combine", "mix", "add", "place", "put", "line", "grease", "arrange", "toss"]],
  ["saute", ["saute", "sauté", "fry", "brown", "sear", "cook", "heat", "melt", "toast", "warm", "caramelize", "caramelise"]],
  ["boil", ["boil", "blanch", "bring"]],
  ["simmer", ["simmer", "reduce", "braise", "stew", "poach"]],
  ["stir", ["stir"]],
  ["bake", ["bake", "roast", "broil", "grill", "preheat"]],
  ["rest", ["rest", "cool", "chill", "set", "let", "refrigerate", "leave", "marinate", "proof", "rise"]],
  ["season", ["season", "salt", "sprinkle", "garnish", "serve", "taste"]],
];

/** The action of a step: the first known verb in its text. */
export function detectAction(text) {
  const words = (String(text || "").toLowerCase().match(/[a-zé]+/g) || []);
  for (const w of words) {
    for (const [action, list] of VERB_WORDS) {
      if (list.includes(w) || list.some((v) => w === `${v}s` || w === `${v}ed`)) return action;
    }
  }
  return "do";
}

export const VESSELS = ["board", "pan", "pot", "bowl", "tin"];

const VESSEL_WORDS = [
  ["tin", ["tin", "loaf", "cake pan", "baking dish", "baking pan", "baking sheet", "sheet pan", "tray", "springform", "muffin", "casserole", "ramekin", "pie dish", "oven-proof", "ovenproof"]],
  ["pot", ["pot", "saucepan", "stockpot", "dutch oven"]],
  ["pan", ["pan", "skillet", "frying pan", "wok", "griddle"]],
  ["bowl", ["bowl", "jug", "blender", "food processor", "stand mixer", "mixer"]],
  ["board", ["board", "chopping"]],
];

/** The vessel a step names, or null. Longer phrases win ("cake pan" -> tin, "pan" -> pan). */
export function detectVessel(text) {
  const s = String(text || "").toLowerCase();
  let best = null;
  for (const [vessel, phrases] of VESSEL_WORDS) {
    for (const p of phrases) {
      const idx = s.search(new RegExp(`\\b${p}`));
      if (idx >= 0 && (!best || p.length > best.len)) best = { vessel, len: p.length };
    }
  }
  return best ? best.vessel : null;
}

/** "until golden, about 5 minutes" -> the cook's cue, or null. */
export function detectCue(text) {
  const m = String(text || "").match(/\b(until [^.;]+)/i);
  return m ? m[1].trim().replace(/[,\s]+$/, "") : null;
}

/** Split method text into sentences. */
export function splitSentences(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}
