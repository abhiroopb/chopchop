// Chop Chop recipe core: the step format, JSON-LD normalising, the stub rewrite and the amount validator.
import {
  ACTIONS, UNITS, VESSELS, detectAction, detectCue, detectVessel, keyWords, parseIngredientLine, parseTimerSec,
  singular, slug, splitSentences,
} from "./parse.js";

// A cook-mode timer is for active cooking. A wait longer than this (an overnight soak or rise) stays a cue, not a timer.
export const MAX_TIMER_SEC = 6 * 3600;

export const CATEGORIES = ["veg", "aromatic", "herb", "liquid", "dairy", "fat", "grain", "protein", "sweet", "flour", "spice", "egg", "sauce", "other"];

const CATEGORY_WORDS = [
  ["aromatic", ["onion", "garlic", "shallot", "ginger", "scallion", "leek", "chili", "chilli", "jalapeno", "celery"]],
  ["egg", ["egg", "yolk", "white"]],
  ["flour", ["flour", "cornstarch", "cornflour", "semolina", "cocoa", "baking powder", "baking soda", "bicarbonate", "yeast", "oats", "breadcrumb"]],
  ["sweet", ["sugar", "honey", "syrup", "chocolate", "banana", "vanilla", "jam", "molasses", "date", "raisin"]],
  ["fat", ["butter", "oil", "ghee", "lard", "shortening"]],
  ["dairy", ["milk", "cream", "cheese", "yogurt", "yoghurt", "parmesan", "mozzarella", "feta", "ricotta", "creme", "buttermilk"]],
  ["liquid", ["water", "stock", "broth", "wine", "juice", "vinegar", "beer", "coconut milk"]],
  ["sauce", ["sauce", "paste", "ketchup", "mustard", "mayonnaise", "pesto", "tomato puree", "passata"]],
  ["herb", ["basil", "parsley", "cilantro", "coriander leaves", "mint", "thyme", "rosemary", "dill", "oregano", "sage", "spinach", "kale", "lettuce", "rocket", "arugula", "bay"]],
  ["spice", ["salt", "pepper", "cumin", "paprika", "turmeric", "cinnamon", "nutmeg", "garam masala", "chili powder", "flakes", "coriander", "cardamom", "clove", "spice", "seasoning"]],
  ["grain", ["pasta", "spaghetti", "rice", "noodle", "penne", "quinoa", "couscous", "bread", "tortilla", "lentil", "bean", "chickpea"]],
  ["protein", ["chicken", "beef", "pork", "lamb", "sausage", "bacon", "fish", "salmon", "shrimp", "prawn", "tofu", "turkey", "mince", "steak", "thigh", "breast"]],
  ["veg", ["tomato", "carrot", "potato", "pepper", "zucchini", "courgette", "mushroom", "pea", "corn", "broccoli", "cauliflower", "cabbage", "eggplant", "aubergine", "squash", "pumpkin", "cucumber", "lemon", "lime", "apple", "berry", "berries"]],
];

/** Sprite category for an ingredient name (picks the dish-strip picture). */
export function categorize(name) {
  const s = String(name || "").toLowerCase();
  for (const [cat, words] of CATEGORY_WORDS) if (words.some((w) => s.includes(w))) return cat;
  return "other";
}

// ---------- JSON-LD ----------

function asArray(v) {
  return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
}

function hasRecipeType(node) {
  return asArray(node && node["@type"]).some((t) => String(t).toLowerCase() === "recipe");
}

/** Find the schema.org Recipe node in parsed JSON-LD blocks (handles @graph and arrays). */
export function findRecipeNode(blocks) {
  const queue = [...asArray(blocks)];
  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object") continue;
    if (hasRecipeType(node)) return node;
    if (Array.isArray(node)) queue.push(...node);
    if (node["@graph"]) queue.push(...asArray(node["@graph"]));
    if (node.mainEntity) queue.push(...asArray(node.mainEntity));
  }
  return null;
}

export function decodeEntities(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function instructionTexts(raw) {
  const out = [];
  for (const item of asArray(raw)) {
    if (typeof item === "string") out.push(...splitSentences(decodeEntities(item)).length ? [decodeEntities(item)] : []);
    else if (item && typeof item === "object") {
      const type = asArray(item["@type"]).map(String);
      if (type.includes("HowToSection")) out.push(...instructionTexts(item.itemListElement));
      else if (item.text) out.push(decodeEntities(item.text));
      else if (item.name) out.push(decodeEntities(item.name));
    }
  }
  return out.filter(Boolean);
}

function authorName(node) {
  const a = asArray(node.author)[0];
  if (!a) return "";
  return decodeEntities(typeof a === "string" ? a : a.name || "");
}

function servingsOf(node) {
  for (const y of asArray(node.recipeYield)) {
    const m = String(y).match(/\d+/);
    if (m) return { servings: Number(m[0]), yield_text: decodeEntities(String(y)) };
  }
  return { servings: null, yield_text: "" };
}

const noTags = (t) => String(t ?? "").replace(/[<>]/g, "");

/** The source recipe from a JSON-LD Recipe node: plain facts, nothing rewritten. */
export function sourceFromJsonLd(node, url) {
  const { servings, yield_text } = servingsOf(node);
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* not a URL */ }
  return {
    title: noTags(decodeEntities(node.name || "Untitled recipe")),
    author: noTags(authorName(node)),
    site: host,
    url: url || "",
    servings,
    yield_text,
    total_time: typeof node.totalTime === "string" ? node.totalTime : "",
    ingredient_lines: asArray(node.recipeIngredient || node.ingredients).map(decodeEntities).map(noTags).filter(Boolean),
    instructions: instructionTexts(node.recipeInstructions).map(noTags),
    image: imageOf(node.image, url),
  };
}

/** The recipe's own photo from JSON-LD: a string, a list, or an ImageObject. https only. */
export function imageOf(img, base = "") {
  const first = Array.isArray(img) ? img[img.length > 1 ? 1 : 0] || img[0] : img;
  const raw = typeof first === "string" ? first : first && typeof first === "object" ? first.url || first.contentUrl || "" : "";
  if (!raw || typeof raw !== "string") return "";
  try {
    const u = new URL(decodeEntities(raw.trim()), base || undefined);
    return u.protocol === "https:" ? u.toString().slice(0, 600) : "";
  } catch { return ""; }
}

// ---------- the step format ----------

export const STEP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["action", "text", "ingredients", "vessel", "dish_after", "timer_sec", "cue", "tips"],
  properties: {
    action: { type: "string", enum: ACTIONS },
    text: { type: "string" },
    ingredients: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ref", "qty", "unit", "certain"],
        properties: {
          ref: { type: "string" },
          qty: { anyOf: [{ type: "number" }, { type: "null" }] },
          unit: { type: "string", enum: ["", ...UNITS] },
          certain: { type: "boolean" },
        },
      },
    },
    vessel: { type: "string", enum: VESSELS },
    dish_after: {
      type: "object",
      additionalProperties: false,
      required: ["vessel", "contents"],
      properties: { vessel: { type: "string", enum: VESSELS }, contents: { type: "array", items: { type: "string" } } },
    },
    timer_sec: { anyOf: [{ type: "integer" }, { type: "null" }] },
    cue: { anyOf: [{ type: "string" }, { type: "null" }] },
    tips: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "source"],
        properties: { text: { type: "string" }, source: { type: "string", enum: ["recipe", "ai"] } },
      },
    },
  },
};

export const RECIPE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["servings", "gear", "pan", "ingredients", "steps"],
  properties: {
    servings: { anyOf: [{ type: "integer" }, { type: "null" }] },
    gear: { type: "array", items: { type: "string" } },
    pan: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: ["shape", "dims", "unit"],
          properties: {
            shape: { type: "string", enum: ["round", "square", "rect"] },
            dims: { type: "array", items: { type: "number" } },
            unit: { type: "string", enum: ["cm", "in"] },
          },
        },
      ],
    },
    ingredients: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "qty", "unit", "note", "source_text", "category"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          qty: { anyOf: [{ type: "number" }, { type: "null" }] },
          unit: { type: "string", enum: ["", ...UNITS] },
          note: { type: "string" },
          source_text: { type: "string" },
          category: { type: "string", enum: CATEGORIES },
        },
      },
    },
    steps: { type: "array", items: STEP_SCHEMA },
  },
};

// ---------- ingredients ----------

export function ingredientsFromLines(lines) {
  const used = new Set();
  return lines.map((line) => {
    const p = parseIngredientLine(line);
    let id = slug(keyWords(p.name)[0] || p.name);
    let n = 2;
    const base = id;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return {
      id, name: p.name || line, qty: p.qty, unit: p.unit || "", note: p.note, source_text: p.source_text,
      category: categorize(p.name),
    };
  });
}

/** Pan from the recipe text ("9x13-inch pan", "23cm round tin", "8-inch square"). */
export function detectPan(texts) {
  const s = texts.join(" ").toLowerCase();
  let m = s.match(/(\d+(?:\.\d+)?)\s?(?:x|×|by)\s?(\d+(?:\.\d+)?)\s?(-?\s?inch|in\b|"|cm)/);
  if (m) {
    const unit = m[3].includes("cm") ? "cm" : "in";
    return { shape: "rect", dims: [Number(m[1]), Number(m[2])], unit };
  }
  m = s.match(/(\d+(?:\.\d+)?)\s?(-?\s?inch|in\b|"|cm)[\s-]{0,3}(round|square|springform|cake|loaf|bundt)/);
  if (m) {
    const unit = m[2].includes("cm") ? "cm" : "in";
    return { shape: m[3] === "square" ? "square" : "round", dims: [Number(m[1])], unit };
  }
  return null;
}

// ---------- the stub rewrite (no AI) ----------

const PARTIAL = [
  [/\bhalf (?:of )?(?:the )?$/i, 0.5],
  [/\b(?:a|one) third (?:of )?(?:the )?$/i, 1 / 3],
  [/\b(?:a|one) quarter (?:of )?(?:the )?$/i, 0.25],
];

function phraseRe(words, strict = false) {
  const noun = words[0].replace(/[^a-z'-]/g, "");
  const adjs = words.slice(1).map((w) => w.replace(/[^a-z'-]/g, "")).filter(Boolean);
  const prefix = adjs.length ? `(?:(?:${adjs.join("|")})\\s+){${strict ? 1 : 0},3}` : "";
  return new RegExp(`\\b${prefix}${noun}(?:e?s)?\\b`, "i");
}

/** Where an ingredient is named: the full name first ("sesame oil"), then the bare noun ("the oil"). */
function mentionIndex(text, words, pass = "any") {
  if (!words.length || !words[0]) return null;
  const tries = words.length < 2 ? [false] : pass === "strict" ? [true] : pass === "loose" ? [false] : [true, false];
  for (const strict of tries) {
    const re = phraseRe(words, strict);
    const m = re.exec(text);
    if (m) return { index: m.index, re };
  }
  return null;
}

/**
 * Turn a source recipe into the step format with plain code: one sentence per step, ingredients matched by name,
 * vessels and dish contents tracked from the words. Every guessed amount is marked certain=false.
 */
export function stubRewrite(source) {
  const ingredients = ingredientsFromLines(source.ingredient_lines);
  // Most specific names first, so "sesame oil" is placed before "oil".
  const keys = ingredients.map((ing) => ({ ing, words: keyWords(ing.name) })).sort((a, b) => b.words.length - a.words.length || b.ing.name.length - a.ing.name.length);
  const remaining = new Map(ingredients.map((i) => [i.id, i.qty]));
  const mentions = new Map(ingredients.map((i) => [i.id, 0]));
  // Count mentions first, so an ingredient named in several steps is marked as split.
  const sentences = [];
  for (const block of source.instructions) {
    for (const s of splitSentences(block)) {
      if (sentences.length && s.length < 28 && detectAction(s) === "do") sentences[sentences.length - 1] += ` ${s}`;
      else sentences.push(s);
    }
  }
  for (const s of sentences) {
    const low = s.toLowerCase();
    for (const { ing, words } of keys) if (words.length && mentionIndex(low, words)) mentions.set(ing.id, mentions.get(ing.id) + 1);
  }
  const contents = new Map();
  let current = null;
  const steps = sentences.map((sentence) => {
    const action = detectAction(sentence);
    const named = detectVessel(sentence);
    let text = sentence;
    const stepIngs = [];
    // Two passes: every full name first ("brown butter", "butter"), then bare nouns ("the oil") for the rest.
    const placed = new Set();
    for (const pass of ["strict", "loose"]) for (const { ing, words } of keys) {
      if (!words.length || placed.has(ing.id)) continue;
      if (pass === "loose" && words.length < 2) continue;
      // Blank out placeholders already placed, so a later, shorter name cannot match inside one.
      const hit = mentionIndex(text.toLowerCase().replace(/\{[a-z0-9-]+\}/g, (m) => "#".repeat(m.length)), words, pass);
      if (!hit) continue;
      placed.add(ing.id);
      const before = text.slice(0, hit.index);
      let share = null;
      for (const [re, f] of PARTIAL) if (re.test(before)) share = f;
      const left = remaining.get(ing.id);
      let qty = null;
      let certain = true;
      if (left !== null && left !== undefined && left > 0) {
        if (share !== null) { qty = (ing.qty || 0) * share; certain = false; }
        else { qty = left; certain = mentions.get(ing.id) <= 1; }
        remaining.set(ing.id, Math.max(0, left - qty));
      } else {
        // No amount left (or none given): a later mention ("add the onion") places it with no new amount.
        certain = true;
      }
      text = text.slice(0, hit.index) + text.slice(hit.index).replace(hit.re, `{${ing.id}}`);
      stepIngs.push({ ref: ing.id, qty, unit: ing.unit, certain });
    }
    // Vessel bookkeeping for the dish strip.
    let vessel = named || (action === "chop" || action === "dice" || action === "mince" || action === "slice" ? "board" : current || "bowl");
    if (vessel !== "board") {
      if (current && current !== vessel && /\b(transfer|pour|tip|return|add|toss)\b/i.test(sentence) && (contents.get(current) || []).length && /\b(into|to|over)\b/i.test(sentence)) {
        const moved = contents.get(current) || [];
        contents.set(vessel, [...(contents.get(vessel) || []), ...moved]);
        contents.set(current, []);
      }
      current = vessel;
      const list = contents.get(vessel) || [];
      for (const si of stepIngs) if (!list.includes(si.ref)) list.push(si.ref);
      contents.set(vessel, list);
    }
    const dishVessel = current || "board";
    const dishContents = current ? [...(contents.get(current) || [])] : stepIngs.map((x) => x.ref);
    return {
      action,
      text,
      ingredients: stepIngs,
      vessel,
      dish_after: { vessel: dishVessel, contents: dishContents },
      timer_sec: parseTimerSec(sentence),
      cue: detectCue(sentence),
      tips: [],
    };
  });
  const pan = detectPan([...source.instructions, ...source.ingredient_lines, source.title]);
  return {
    servings: source.servings,
    gear: [...new Set(steps.map((s) => s.vessel).filter((v) => v !== "board"))].map((v) => ({ pan: "Frying pan", pot: "Pot", bowl: "Mixing bowl", tin: "Baking tin" })[v]),
    pan,
    ingredients,
    steps,
  };
}

// ---------- validation ----------

/**
 * Check that every source amount lands in a step exactly once.
 * missing: ingredients that no step uses. unplaced: ingredients with an amount that no step gives a number for,
 * so cook mode would never show it. doubled: used more than 105% of the amount.
 * guessed: step amounts (numbers) the rewrite marked uncertain. A later mention with no amount is not a guess.
 */
export function validateRecipe(recipe, sourceText = null, sourceSteps = null) {
  const ids = new Set(recipe.ingredients.map((i) => i.id));
  const units = new Map(recipe.ingredients.map((i) => [i.id, i.unit || ""]));
  const used = new Map();
  const unknownRefs = [];
  const guessed = [];
  recipe.steps.forEach((step, n) => {
    for (const si of step.ingredients || []) {
      if (!ids.has(si.ref)) { unknownRefs.push(si.ref); continue; }
      const entry = used.get(si.ref) || { qty: 0, count: 0, numbers: 0, mixed: false };
      entry.count += 1;
      // A step amount in another unit of the same kind ("2 tsp" of an oil listed in tbsp) counts in the list's unit.
      // One that cannot convert (1.5 lb of thighs listed as 4) makes the sum meaningless, so that ingredient is not summed.
      if (typeof si.qty === "number") {
        const to = units.get(si.ref);
        if (si.unit && si.unit !== to && !sameKind(si.unit, to)) entry.mixed = true;
        entry.qty += inUnit(si.qty, si.unit, to);
        entry.numbers += 1;
      }
      used.set(si.ref, entry);
      if (!si.certain && typeof si.qty === "number") guessed.push({ step: n + 1, ref: si.ref });
    }
  });
  const missing = [];
  const unplaced = [];
  const doubled = [];
  const short = [];
  for (const ing of recipe.ingredients) {
    const u = used.get(ing.id);
    if (!u) { if (!isNoteLine(ing)) missing.push(ing.id); continue; }
    if (typeof ing.qty === "number" && ing.qty > 0 && !u.numbers) unplaced.push(ing.id);
    if (typeof ing.qty === "number" && ing.qty > 0 && !u.mixed && u.qty > ing.qty * 1.05 + 1e-9) doubled.push(ing.id);
    // short: the steps use well under the listed total, as when the method makes one of two pizzas and never says so.
    // A use with no amount ("adjust with more fish sauce") may hold the rest, so only all-number uses are judged.
    if (typeof ing.qty === "number" && ing.qty > 0 && u.numbers && u.numbers === u.count && !u.mixed && u.qty < ing.qty * 0.9 - 1e-9) short.push(ing.id);
  }
  // changed: the amount or unit differs from what the ingredient's own source line says (a silent conversion,
  // a dropped range end, a wrong number). Only when the line parses to a known unit, to keep false alarms rare.
  const changed = [];
  for (const ing of recipe.ingredients) {
    if (typeof ing.qty !== "number" || !ing.source_text) continue;
    const p = parseIngredientLine(ing.source_text);
    if (typeof p.qty !== "number" || !p.unit || !ing.unit) continue;
    const differs = p.unit !== ing.unit || Math.abs(p.qty - ing.qty) > Math.max(0.02 * p.qty, 1e-6);
    if (!differs) continue;
    const n = recipe.steps.findIndex((st) => (st.ingredients || []).some((x) => x.ref === ing.id && typeof x.qty === "number"));
    if (n >= 0) changed.push({ step: n + 1, ref: ing.id, source: `${p.qty} ${p.unit}` });
  }
  const placeholders = [];
  recipe.steps.forEach((step) => {
    for (const m of String(step.text || "").matchAll(/\{([a-z0-9-]+)\}/g)) if (!ids.has(m[1])) placeholders.push(m[1]);
  });
  const stray = recipe.steps.filter((step) => /[{}]/.test(String(step.text || "").replace(/\{[a-z0-9-]+\}/g, ""))).length;
  if (stray) placeholders.push(`stray braces in ${stray} step${stray > 1 ? "s" : ""}`);
  const empty = !recipe.steps.length || !recipe.ingredients.length;
  // dropped_temps: an oven or oil temperature the source states that no step, cue or tip carries. Only checked when
  // the import passes the source text, so the cook's own edits are never judged against it.
  const droppedTemps = sourceText ? droppedTemperatures(recipe, sourceText) : [];
  // uncovered_steps: source method steps (1-based) that no run of rewrite steps carries. Structured sources only.
  const uncovered = sourceSteps ? uncoveredSteps(recipe, sourceSteps) : [];
  const ok = !empty && !missing.length && !unplaced.length && !doubled.length && !short.length && !unknownRefs.length
    && !placeholders.length && !droppedTemps.length && !uncovered.length;
  return { ok, empty, missing, unplaced, doubled, short, guessed, changed, unknown_refs: unknownRefs, bad_placeholders: placeholders, dropped_temps: droppedTemps, uncovered_steps: uncovered };
}

const ML_PER = { tsp: 4.93, tbsp: 14.79, cup: 236.6, ml: 1, l: 1000, floz: 29.57 };
const G_PER = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };

/** qty in unit `from`, expressed in unit `to` when both are volumes or both weights; otherwise unchanged. */
export function inUnit(qty, from, to) {
  if (!from || !to || from === to) return qty;
  for (const table of [ML_PER, G_PER]) if (table[from] && table[to]) return (qty * table[from]) / table[to];
  return qty;
}

/** Both volumes or both weights, so one converts to the other. */
function sameKind(a, b) {
  return [ML_PER, G_PER].some((t) => t[a] && t[b]);
}

/** An ingredient line that is a note, not something to cook with: "(See in post for other options)", "Option to stabilise". */
function isNoteLine(ing) {
  return ing.qty === null && !ing.unit && /^\s*(?:\(|options?\b|see\b|notes?\b|for the\b.*:$)/i.test(ing.source_text || ing.name || "");
}

// ---------- source step coverage ----------

const COVER_STOP = new Set(("the and a an of to in into on onto for with until then it is are be this that your you or as at by "
  + "from if so all any each over about around before after while will should can may not no up out off well very just more "
  + "some them they their its when once also too here there than what which who how but because using use our we my me see "
  + "note notes video post below above recipe step steps proceed optional ok okay make sure").split(" "));
const coverStems = (text) => new Set((String(text || "").toLowerCase().replace(/[’ʼ]/g, "'").match(/[a-z][a-z']{2,}/g) || [])
  .filter((w) => !COVER_STOP.has(w)).map((w) => singular(w).slice(0, 5)));

// A source step that is a note rather than a step: storage, serving ideas, variants, a question.
const NOTE_STEP = /^\s*(?:serve\b|gather\b|cover and store\b|optional\b|if\b|want\b|looking\b|for (?:a|an|added|the|more)\b|to make\b|tips?\b|notes?\b|stor(?:e|age)\b|make[- ]ahead\b|freez|leftover|try\b|watch\b|bake it better|don.t have|other\b|recipe\b|nutrition)/i;

/**
 * The cooking instructions in one source step: brackets, questions, first-person asides, tips and explanations taken
 * out ("I suggest pepperoni...", "If you're new to bread...", "Flour is like a sponge..."). Empty for a note step.
 */
export function methodText(text) {
  const s = String(text || "");
  // A short heading ("Smash!", "Plate up -", "Cool:") is dropped before the note test, so "Smash! Serve immediately"
  // reads as the serving note it is. The heading's words still count toward the step when it is a real step.
  const body = s.replace(/^\s*[A-Za-z][\w &'’]{0,28}(?:!|:|\s[-–])\s+/, "");
  if (NOTE_STEP.test(s) || NOTE_STEP.test(body) || /^[^.!]{0,120}\?/.test(s)) return "";
  return s.replace(/\([^()]*\)/g, " ").split(/(?<=[.!?])\s+/)
    .filter((x) => !/\?\s*$/.test(x)
      && !/\b(?:I|I'm|I've|I'd|my|we|our|you'll find|recipe)\b/.test(x)
      && !/^\s*(?:if you|tip|note|see|for (?:more|the best)|this is)\b/i.test(x)
      && !/\b(?:airtight|leftovers?|store|stored|storage|freeze|freezer|keeps?\s+(?:for|up))\b/i.test(x)
      && !/^\s*[A-Za-z]+(?: [a-z]+)? (?:is|are|can|will|may|tends?)\b/.test(x))
    .join(" ");
}

/**
 * Source method steps the rewrite left out, as 1-based numbers. A step counts as covered when some run of
 * consecutive rewrite steps (three, or two per sentence for a step of six or more sentences) carries more than 35% of its words (ingredient placeholders read as their names), so a
 * step split in two or reworded still passes. Steps with fewer than 5 words of method, or no cooking verb, are never
 * judged, nor is a method of fewer than three steps.
 * Calibrated on the 47-recipe library (Dec 9, 2026): it flags only Bibimbap's dropped vegetable and beef steps and
 * Focaccia's garlic confit.
 */
export function uncoveredSteps(recipe, sourceSteps) {
  const names = new Map((recipe.ingredients || []).map((i) => [i.id, i.name]));
  const written = (recipe.steps || []).map((s) => coverStems([
    String(s.text || "").replace(/\{([a-z0-9-]+)\}/g, (_, id) => `${names.get(id) || ""} ${id.replace(/-/g, " ")}`),
    s.cue, ...(s.tips || []).map((t) => t.text),
  ].join(" ")));
  const out = [];
  // A method that arrives as one or two long strings has no steps to compare.
  if ((sourceSteps || []).length < 3) return out;
  (sourceSteps || []).slice(0, 60).forEach((text, i) => {
    const method = methodText(text);
    const words = [...coverStems(method)];
    // Advice with no cooking action ("use the lesser amount of water in summer") is never a dropped step.
    if (words.length < 5 || detectAction(method) === "do") return;
    // A paragraph-style step (six or more sentences) rewritten as many short ones needs a wider run: two rewrite steps
    // per sentence. Shorter steps keep a run of three, or a dropped step whose nouns reappear in a one-line summary
    // nearby (Focaccia's garlic confit beside "press the toppings of your choice") would pass.
    const sentences = splitSentences(method).length;
    const width = sentences >= 6 ? 2 * sentences : 3;
    let best = 0;
    for (let j = 0; j < Math.max(1, written.length); j++) {
      const run = new Set(written.slice(j, j + width).flatMap((x) => [...x]));
      best = Math.max(best, words.filter((w) => run.has(w)).length / words.length);
    }
    if (best <= 0.35) out.push(i + 1);
  });
  return out;
}

// ---------- checks and repairs against the source ----------

/** The method text an import is checked against: the structured steps, or the start of a plain page's text. */
export function sourceMethodText(source, pageText = null) {
  if (pageText) {
    // The window starts just before the ingredients. Readers' comments come later and carry their own temperatures.
    const text = String(pageText).slice(0, 15000);
    const cut = text.slice(1500).search(/\n\s*(?:\d+\s+)?(?:comments?|reviews?|responses?|leave a (?:comment|reply|review)|reader interactions)\b/i);
    return cut >= 0 ? text.slice(0, 1500 + cut) : text;
  }
  return (source?.instructions || []).join("\n");
}

// "325°F", "160 °C", "350 degrees F", "200C", "400 F", "350-375°F". A bare number never counts, and a number with only
// a degree sign or "degrees" counts only after an oven or oil word, so "rotate the pan 180 degrees" is not a temperature.
const TEMP = /(?:(\d{2,3})\s*(?:-|–|—|to)\s*)?(\d{2,3})\s*(°|º|˚|degrees?\b)?\s*(F|C)?\b(?!\w)/gi;
const HEAT_WORD = /\b(?:oven|preheat|heat|bake|baking|roast|broil|grill|fry|frying|oil|thermometer|temperature|internal|reaches?|registers?)\b/i;

/** Each temperature mention in the text, with its conversion or range when the text joins them ("325°F (160°C)"). */
export function temperatureMentions(text) {
  const src = String(text || "");
  const hits = [];
  for (const m of src.matchAll(TEMP)) {
    const unit = (m[4] || "").toUpperCase();
    if (!unit && !m[3]) continue;
    const before = src.slice(Math.max(0, m.index - 40), m.index);
    if (!unit && (!HEAT_WORD.test(before) || /\b(?:rotat\w*|turn\w*|tilt\w*|angle|spin\w*|flip\w*)\b[^.]*$/i.test(before))) continue;
    // Oven and frying range only: 90 to 290 C or 200 to 550 F. Skips "10 degrees cooler" and fridge temperatures.
    const inRange = (n) => (unit === "C" ? n >= 90 && n <= 290 : unit === "F" ? n >= 200 && n <= 550 : n >= 90 && n <= 550);
    const values = [m[1], m[2]].filter(Boolean).map(Number).filter(inRange);
    if (values.length) hits.push({ values, at: m.index, end: m.index + m[0].length });
  }
  // One mention when a bracket, slash or "or" joins two numbers: "325°F (160°C)", "180C / 350F", "180C (160C fan) / 350F".
  const JOIN = /^\s*(?:fan|convection|fan-forced)?\s*\)?\s*(?:\(|\/|\||or)?\s*\(?\s*$/i;
  const mentions = [];
  for (const h of hits) {
    const last = mentions[mentions.length - 1];
    const gap = last ? src.slice(last.end, h.at) : "";
    if (last && gap.trim() && JOIN.test(gap)) { last.values.push(...h.values); last.end = h.end; }
    else mentions.push({ values: [...h.values], end: h.end });
  }
  return mentions.map((m) => [...new Set(m.values)]);
}

/** Source temperature mentions that no part of the rewrite carries, as "325/160". */
export function droppedTemperatures(recipe, sourceText) {
  const written = (recipe.steps || []).map((s) => [s.text, s.cue, ...(s.tips || []).map((x) => x.text)].join(" ")).join(" ");
  const have = new Set(temperatureMentions(written).flat());
  const seen = new Set();
  const dropped = [];
  for (const values of temperatureMentions(sourceText)) {
    const key = values.join("/");
    if (seen.has(key)) continue;
    seen.add(key);
    if (!values.some((v) => have.has(v))) dropped.push(key);
  }
  return dropped;
}

const NUMBER_IN_LINE = /[0-9¼-¾⅐-⅞]|\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|half|dozen|pinch|dash|handful|couple|few)\b/i;
const withoutBrackets = (text) => {
  let s = String(text || "").slice(0, 400);
  for (let i = 0; i < 5; i++) { const next = s.replace(/\([^()]*\)/g, " "); if (next === s) break; s = next; }
  return s;
};

/**
 * Put back an amount the model misread from its own source line ("2/3 cups" written as 2 cups). Only when the line
 * parses to the same unit, so a deliberate first-system choice or a count the parser cannot read is left alone.
 * Step amounts for that ingredient scale with it. A line with no number at all loses an amount the model gave it.
 * Returns what it repaired.
 */
export function repairAmounts(recipe) {
  const repaired = [];
  for (const ing of recipe.ingredients || []) {
    if (typeof ing.qty !== "number" || !ing.source_text) continue;
    // A line with no amount at all ("Raspberry Coulis", "Lemon Curd (uses the 3 leftover yolks)") keeps none: an
    // amount there was made up from a step, and the steps' own amounts stay as they are.
    if (!NUMBER_IN_LINE.test(withoutBrackets(ing.source_text))) {
      repaired.push({ ref: ing.id, from: ing.qty, to: null });
      ing.qty = null;
      ing.unit = "";
      continue;
    }
    // "1 cup plus 2 tbsp" or "1 cup + 2 tbsp" parses as the first part alone, so the model's sum is the right one.
    if (/(?:\bplus\b|\+|\band\b)\s*\d/i.test(ing.source_text)) continue;
    const p = parseIngredientLine(ing.source_text);
    if (typeof p.qty !== "number" || !(p.qty > 0) || p.unit !== ing.unit) continue;
    if (Math.abs(p.qty - ing.qty) <= Math.max(0.02 * p.qty, 1e-6)) continue;
    const old = ing.qty;
    ing.qty = p.qty;
    const uses = (recipe.steps || []).flatMap((s) => (s.ingredients || []).filter((x) => x.ref === ing.id && typeof x.qty === "number"));
    if (uses.length === 1) {
      uses[0].qty = p.qty;
    } else if (old > 0) {
      for (const u of uses) { u.qty = Math.round((u.qty * p.qty / old) * 1000) / 1000; u.certain = false; }
    }
    repaired.push({ ref: ing.id, from: old, to: p.qty });
  }
  return repaired;
}

/**
 * A timer set to the short end of a range the source states ("55 to 60 minutes") gets the long end, as the prompt
 * asks. Strict, because a short time often belongs to another step: only when the step's own words state no time,
 * exactly one source range starts at that time, no range ends at it, the source never states that time on
 * its own (in digits or words), and no other step has the same timer.
 */
export function fixTimerRanges(recipe, sourceText) {
  const src = String(sourceText || "");
  const UNIT = "(min|minutes?|mins|hours?|hrs?)\\b";
  const secs = (n, u) => Number(n) * (/^h/i.test(u) ? 3600 : 60);
  const ranges = new Map();
  const ends = new Set();
  const RANGE = new RegExp(`(\\d{1,3})\\s*(?:-|–|—|to)\\s*(\\d{1,3})\\s*${UNIT}`, "gi");
  for (const m of src.matchAll(RANGE)) {
    const a = secs(m[1], m[3]);
    const b = secs(m[2], m[3]);
    if (b > a && b <= MAX_TIMER_SEC) { ranges.set(a, [...(ranges.get(a) || []), b]); ends.add(b); }
  }
  const plain = new Set();
  const rest = src.replace(RANGE, " ");
  for (const m of rest.matchAll(new RegExp(`(\\d{1,3})\\s*${UNIT}`, "gi"))) plain.add(secs(m[1], m[2]));
  if (/\b(?:an|one|1) (?:hour|hr)\b/i.test(rest)) plain.add(3600);
  if (/\bhalf an? hour\b/i.test(rest)) plain.add(1800);
  if (/\b(?:a|one) minute\b/i.test(rest)) plain.add(60);
  const count = new Map();
  for (const s of recipe.steps || []) if (s.timer_sec) count.set(s.timer_sec, (count.get(s.timer_sec) || 0) + 1);
  const statesTime = new RegExp(`\\d\\s*${UNIT}|\\b(?:an?|one|half an?) (?:hour|minute)`, "i");
  let fixed = 0;
  for (const s of recipe.steps || []) {
    const long = ranges.get(s.timer_sec);
    if (!s.timer_sec || !long || long.length !== 1 || plain.has(s.timer_sec) || ends.has(s.timer_sec) || count.get(s.timer_sec) !== 1) continue;
    if (statesTime.test(`${s.text || ""} ${s.cue || ""}`)) continue;
    s.timer_sec = long[0];
    fixed += 1;
  }
  return fixed;
}

/** "Cook 113 g of {butter}" -> "Cook {butter}": the chip already shows the amount, so a written one doubles it. */
// One amount: "2", "1.5", "1/2", "1 1/2", "1½", "½". A range joins two: "2 - 3", "2 to 3".
const AMT = "(?:\\d+\\s+\\d+\\/\\d+|\\d+(?:[.,/]\\d+)?(?:\\s?[¼-¾⅓-⅞])?|[¼-¾⅓-⅞])";
const AMOUNT_BEFORE_PLACEHOLDER = new RegExp(
  `(?:\\b(?:about|around|roughly|approximately)\\s+|~\\s*)?(?<![\\w.])${AMT}(?:\\s*(?:-|–|to)\\s*${AMT})?\\s?(?:g|kg|ml|l|oz|lb|cups?|tbsp|tsp|tablespoons?|teaspoons?|grams?)\\.?\\s+(?:of\\s+)?(?=\\{)`, "gi");

/**
 * "Cook 113 g of {butter}" -> "Cook {butter}": the chip already shows the amount, so a written one doubles it.
 * A mixed number or a range goes whole ("about 1 1/2 tsp {coulis}" -> "{coulis}"), never leaving "about 1 {coulis}".
 */
export function dropAmountBeforePlaceholder(text) {
  return String(text).replace(AMOUNT_BEFORE_PLACEHOLDER, "");
}

/** Make a model or stub result safe to render: plain text only, known refs, clamped numbers. */
export function sanitizeRecipe(raw) {
  const clean = (s, max = 600) => String(s ?? "").replace(/[<>]/g, "").replace(/https?:\/\/\S+/gi, "").slice(0, max);
  // "garlic cloves" with unit "clove" would read "5 clove garlic cloves": the unit already says it.
  const noUnitWord = (name, unit) => {
    if (unit !== "clove" && unit !== "sprig") return name; // "peanut butter cups" and "mozzarella sticks" keep their word
    const out = name.replace(new RegExp(`\\s+${unit}(?:e?s)?$`, "i"), "");
    return out.trim() ? out : name;
  };
  const ingredients = (raw.ingredients || []).slice(0, 80).map((i) => ({
    id: slug(i.id), name: noUnitWord(clean(i.name, 120), UNITS.includes(i.unit) ? i.unit : ""), qty: Number.isFinite(i.qty) && i.qty >= 0 && i.qty < 100000 ? i.qty : null,
    unit: UNITS.includes(i.unit) ? i.unit : "", note: clean(i.note, 160), source_text: clean(i.source_text, 200),
    category: CATEGORIES.includes(i.category) ? i.category : categorize(i.name),
  }));
  const steps = (raw.steps || []).slice(0, 80).map((s) => ({
    action: ACTIONS.includes(s.action) ? s.action : "do",
    text: dropAmountBeforePlaceholder(clean(s.text).replace(/\{([^{}]{1,64})\}/g, (_, id) => `{${slug(id)}}`)),
    ingredients: (s.ingredients || []).slice(0, 30).map((x) => ({
      ref: slug(x.ref), qty: Number.isFinite(x.qty) && x.qty >= 0 ? x.qty : null,
      unit: UNITS.includes(x.unit) ? x.unit : "", certain: x.certain !== false,
    })),
    vessel: VESSELS.includes(s.vessel) ? s.vessel : "bowl",
    dish_after: {
      vessel: VESSELS.includes(s.dish_after?.vessel) ? s.dish_after.vessel : "bowl",
      contents: (s.dish_after?.contents || []).slice(0, 30).map(slug),
    },
    timer_sec: Number.isInteger(s.timer_sec) && s.timer_sec > 0 && s.timer_sec <= MAX_TIMER_SEC ? s.timer_sec : null,
    cue: s.cue ? clean(s.cue, 200) : null,
    tips: (s.tips || []).slice(0, 4).map((t) => ({ text: clean(t.text, 240), source: t.source === "recipe" ? "recipe" : "ai" })),
  }));
  const pan = raw.pan && ["round", "square", "rect"].includes(raw.pan.shape) && Array.isArray(raw.pan.dims)
    ? { shape: raw.pan.shape, dims: raw.pan.dims.slice(0, 2).map(Number).filter((d) => d > 0 && d < 200), unit: raw.pan.unit === "in" ? "in" : "cm" }
    : null;
  return {
    servings: Number.isInteger(raw.servings) && raw.servings > 0 && raw.servings < 200 ? raw.servings : null,
    gear: (raw.gear || []).slice(0, 12).map((g) => clean(g, 60)).filter(Boolean),
    pan: pan && pan.dims.length ? pan : null,
    ingredients,
    steps,
  };
}

// ---------- the cook's own fixes ----------

/** Open checks left after the cook's confirmations: what the library badge counts. */
export function openChecks(recipe) {
  const v = validateRecipe(recipe);
  const confirmed = new Set(recipe.confirmed || []);
  const amounts = new Set([...(v.changed || []), ...v.guessed].map((g) => g.ref).filter((r) => !confirmed.has(r)));
  const places = [...v.missing, ...(v.unplaced || [])].filter((m) => !confirmed.has(`missing:${m}`));
  return amounts.size + places.length;
}

const EDIT_TEXT = (s, max) => String(s ?? "").replace(/[<>]/g, "").replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, max);
const EDIT_QTY = (q) => (q === null || q === "" || q === undefined ? null : Number.isFinite(Number(q)) && Number(q) >= 0 && Number(q) < 100000 ? Number(q) : undefined);

/**
 * Apply one fix from the check list to a stored recipe and clear its flag. Returns a new recipe, or throws
 * an Error with a plain message. edit is one of:
 *   {op: "amount", ref, step, qty, unit, name?}   the amount one step uses (step is 1-based)
 *   {op: "place", ref, step, qty, unit}            put an unused ingredient into a step
 *   {op: "text", step, text}                       the words of one step; {ingredient-id} keeps an amount chip
 *   {op: "ingredient", ref, name?, qty?, unit?, note?}  the ingredient line itself
 */
export function applyEdit(recipe, edit) {
  const r = JSON.parse(JSON.stringify(recipe));
  const ing = (r.ingredients || []).find((i) => i.id === edit.ref);
  const stepAt = (n) => {
    const s = r.steps[Number(n) - 1];
    if (!s) throw new Error("No such step.");
    return s;
  };
  const unitOf = (u) => {
    if (u === undefined) return undefined;
    if (u === "" || UNITS.includes(u)) return u;
    throw new Error(`Unknown unit "${String(u).slice(0, 20)}".`);
  };
  const confirmed = new Set(r.confirmed || []);
  const op = edit.op;
  if (op === "amount" || op === "place") {
    if (!ing) throw new Error("No such ingredient.");
    const step = stepAt(edit.step);
    const qty = EDIT_QTY(edit.qty);
    if (qty === undefined) throw new Error("The amount must be a number.");
    step.ingredients = step.ingredients || [];
    const at = step.ingredients.find((x) => x.ref === ing.id);
    // No unit sent keeps the one there (or the line's own): a fix to the number never wipes the unit.
    const unit = edit.unit === undefined ? (at ? at.unit : ing.unit) : unitOf(edit.unit);
    const usedElsewhere = r.steps.some((s, i) => i !== Number(edit.step) - 1
      && ((s.ingredients || []).some((x) => x.ref === ing.id) || new RegExp(`\\{${ing.id}\\}`).test(s.text)));
    if (at) Object.assign(at, { qty, unit, certain: true });
    else step.ingredients.push({ ref: ing.id, qty, unit, certain: true });
    if (!new RegExp(`\\{${ing.id}\\}`).test(step.text)) step.text = `${step.text.replace(/\s+$/, "")} Add the {${ing.id}}.`;
    if (!step.dish_after.contents.includes(ing.id)) step.dish_after.contents.push(ing.id);
    // Placing an ingredient no other step mentions: that step uses all of it, so the line follows. Fixing one
    // step's amount never changes the line: "100 g butter, divided" stays 100 g when step 1 uses 50 g.
    if (op === "place" && !usedElsewhere && qty !== null) Object.assign(ing, { qty, unit });
    if (edit.name !== undefined && EDIT_TEXT(edit.name, 120)) ing.name = EDIT_TEXT(edit.name, 120);
    confirmed.add(op === "amount" ? ing.id : `missing:${ing.id}`);
    confirmed.add(ing.id);
  } else if (op === "text") {
    const step = stepAt(edit.step);
    const text = EDIT_TEXT(edit.text, 600);
    if (!text) throw new Error("A step needs some words.");
    const ids = new Set((r.ingredients || []).map((i) => i.id));
    const unknown = [...text.matchAll(/\{([^{}]{1,64})\}/g)].map((m) => m[1]).filter((id) => !ids.has(id));
    if (unknown.length) throw new Error(`No ingredient called {${unknown[0]}}.`);
    step.text = text;
  } else if (op === "ingredient") {
    if (!ing) throw new Error("No such ingredient.");
    if (edit.name !== undefined) { const n = EDIT_TEXT(edit.name, 120); if (!n) throw new Error("An ingredient needs a name."); ing.name = n; }
    if (edit.qty !== undefined) { const q = EDIT_QTY(edit.qty); if (q === undefined) throw new Error("The amount must be a number."); ing.qty = q; }
    if (edit.unit !== undefined) ing.unit = unitOf(edit.unit);
    if (edit.note !== undefined) ing.note = EDIT_TEXT(edit.note, 160);
    confirmed.add(ing.id);
  } else {
    throw new Error("Unknown edit.");
  }
  r.confirmed = [...confirmed].slice(0, 200);
  r.edits = [...(r.edits || []), { op, ref: edit.ref || null, step: edit.step || null, at: new Date().toISOString() }].slice(-100);
  r.validation = validateRecipe(r);
  return r;
}
