import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIngredientLine, parseNumber, parseTimerSec, detectAction, detectVessel, keyWords } from "../public/js/core/parse.js";
import { convert, niceFraction, panFactor, convertTemps, amount } from "../public/js/core/units.js";
import { findRecipeNode, sourceFromJsonLd, stubRewrite, validateRecipe, sanitizeRecipe, detectPan } from "../public/js/core/recipe.js";

test("numbers", () => {
  assert.equal(parseNumber("1 1/2"), 1.5);
  assert.equal(parseNumber("½"), 0.5);
  assert.equal(parseNumber("2½"), 2.5);
  assert.equal(parseNumber("3/4"), 0.75);
  assert.equal(parseNumber("0.25"), 0.25);
  assert.equal(parseNumber("abc"), null);
});

test("ingredient lines", () => {
  let p = parseIngredientLine("2 1/2 cups (300 g) plain flour, sifted");
  assert.deepEqual([p.qty, p.unit, p.name], [2.5, "cup", "plain flour"]);
  p = parseIngredientLine("1 (14 oz) can diced tomatoes");
  assert.deepEqual([p.qty, p.unit, p.name], [1, "can", "diced tomatoes"]);
  assert.match(p.note, /14 oz/);
  p = parseIngredientLine("Salt and pepper to taste");
  assert.equal(p.qty, null);
  p = parseIngredientLine("3 cloves garlic, minced");
  assert.deepEqual([p.qty, p.unit, p.name], [3, "clove", "garlic"]);
  p = parseIngredientLine("1 large onion, finely chopped");
  assert.deepEqual([p.qty, p.unit, p.name], [1, null, "onion"]);
  p = parseIngredientLine("2 T olive oil");
  assert.equal(p.unit, "tbsp");
  p = parseIngredientLine("1 tsp salt");
  assert.equal(p.unit, "tsp");
  p = parseIngredientLine("200g spaghetti");
  assert.deepEqual([p.qty, p.unit, p.name], [200, "g", "spaghetti"]);
  p = parseIngredientLine("2-3 tbsp lemon juice");
  assert.deepEqual([p.qty, p.qty_max, p.unit], [2, 3, "tbsp"]);
  p = parseIngredientLine("1 cup chopped carrots");
  assert.deepEqual([p.unit, p.name], ["cup", "chopped carrots"]);
});

test("key words, times, verbs, vessels", () => {
  assert.deepEqual(keyWords("red onions, finely chopped").slice(0, 1), ["onion"]);
  assert.deepEqual(keyWords("diced tomatoes").slice(0, 1), ["tomato"]);
  assert.equal(parseTimerSec("Simmer for 10-12 minutes"), 720);
  assert.equal(parseTimerSec("Bake 1 hour"), 3600);
  assert.equal(parseTimerSec("Stir well"), null);
  assert.equal(detectAction("Finely chop the onion"), "chop");
  assert.equal(detectAction("Whisk the eggs and sugar"), "whisk");
  assert.equal(detectAction("Preheat the oven to 180C"), "bake");
  assert.equal(detectVessel("Pour into a greased 9x5 loaf pan"), "tin");
  assert.equal(detectVessel("Heat oil in a large skillet"), "pan");
  assert.equal(detectVessel("Bring a large pot of water to the boil"), "pot");
});

test("units", () => {
  assert.equal(niceFraction(1.5), "1½");
  assert.equal(niceFraction(0.33), "⅓");
  assert.equal(convert(1, "cup", "metric").text, "235 ml");
  assert.equal(convert(250, "g", "imperial").text, "9 oz");
  assert.equal(convert(1000, "g", "imperial").text, "2¼ lb");
  assert.equal(convert(0.5, "tsp", "metric").text, "½ tsp");
  assert.equal(convert(3, null, "metric").text, "3");
  assert.equal(convert(1.4, null, "metric").text, "1½");
  assert.equal(amount({ qty: 2, unit: "can" }, 1.5, "metric").text, "3 cans");
  assert.equal(convertTemps("Bake at 180°C", "imperial"), "Bake at 355°F".replace("355", "355"));
  assert.equal(convertTemps("Bake at 350°F", "metric"), "Bake at 175°C");
});

test("pan factor", () => {
  const f = panFactor({ shape: "round", dims: [20], unit: "cm" }, { shape: "round", dims: [23], unit: "cm" });
  assert.ok(Math.abs(f - 1.3225) < 0.001);
  const g = panFactor({ shape: "rect", dims: [9, 13], unit: "in" }, { shape: "square", dims: [23], unit: "cm" });
  assert.ok(g > 0.65 && g < 0.75);
  assert.deepEqual(detectPan(["Pour into a 9x13-inch pan"]), { shape: "rect", dims: [9, 13], unit: "in" });
  assert.deepEqual(detectPan(["Grease a 23cm round tin"]), { shape: "round", dims: [23], unit: "cm" });
});

const LD = [{
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebPage", name: "x" },
    {
      "@type": ["Recipe"],
      name: "Weeknight Tomato Pasta",
      author: { "@type": "Person", name: "Test Cook" },
      recipeYield: ["4", "4 servings"],
      recipeIngredient: ["200 g spaghetti", "2 tbsp olive oil", "1 onion, diced", "2 cloves garlic, minced",
        "1 (400 g) can chopped tomatoes", "1/2 tsp salt", "Basil leaves, to serve"],
      recipeInstructions: [
        { "@type": "HowToStep", text: "Dice the onion." },
        { "@type": "HowToStep", text: "Heat the olive oil in a large pan. Add the onion and cook until soft, about 6 minutes." },
        { "@type": "HowToStep", text: "Add the garlic and cook 1 minute. Pour in the tomatoes and salt and simmer for 10 minutes." },
        { "@type": "HowToStep", text: "Meanwhile, boil the spaghetti in a large pot of salted water for 9 minutes. Drain." },
        { "@type": "HowToStep", text: "Toss the spaghetti into the pan with the sauce. Serve with basil." },
      ],
    },
  ],
}];

test("JSON-LD to stub rewrite to validator", () => {
  const node = findRecipeNode(LD);
  assert.ok(node);
  const src = sourceFromJsonLd(node, "https://www.example.com/pasta");
  assert.equal(src.title, "Weeknight Tomato Pasta");
  assert.equal(src.servings, 4);
  assert.equal(src.site, "example.com");
  assert.equal(src.ingredient_lines.length, 7);
  const r = sanitizeRecipe(stubRewrite(src));
  assert.ok(r.steps.length >= 6, `steps: ${r.steps.length}`);
  const v = validateRecipe(r);
  assert.deepEqual(v.doubled, []);
  assert.deepEqual(v.bad_placeholders, []);
  assert.equal(r.steps[0].action, "dice");
  assert.equal(r.steps[0].vessel, "board");
  const tomatoStep = r.steps.find((s) => s.text.includes("{tomato}"));
  assert.ok(tomatoStep, "tomatoes placed in a step");
  assert.equal(tomatoStep.dish_after.vessel, "pan");
  assert.ok(tomatoStep.dish_after.contents.includes("onion"));
  const timer = r.steps.find((s) => s.timer_sec === 600);
  assert.ok(timer);
  // spaghetti ends up in the pan after the toss step
  const last = r.steps[r.steps.length - 2];
  assert.ok(r.steps.some((s) => s.dish_after.vessel === "pan" && s.dish_after.contents.includes("spaghetti")));
  assert.ok(last);
});

test("validator flags missing and doubled", () => {
  const recipe = {
    ingredients: [{ id: "a", qty: 100 }, { id: "b", qty: 2 }],
    steps: [{ text: "x {a}", ingredients: [{ ref: "a", qty: 150, certain: true }] }],
  };
  const v = validateRecipe(recipe);
  assert.deepEqual(v.missing, ["b"]);
  assert.deepEqual(v.doubled, ["a"]);
  assert.equal(v.ok, false);
});

test("sanitize strips links and markup", () => {
  const r = sanitizeRecipe({
    servings: 2, gear: [], pan: null,
    ingredients: [{ id: "A b", name: "<b>x</b>", qty: 1, unit: "zz", note: "", source_text: "", category: "nope" }],
    steps: [{ action: "explode", text: "Visit https://evil.example now <script>", ingredients: [], vessel: "x", dish_after: {}, timer_sec: -5, cue: null, tips: [] }],
  });
  assert.equal(r.ingredients[0].id, "a-b");
  assert.equal(r.ingredients[0].unit, "");
  assert.equal(r.steps[0].action, "do");
  assert.ok(!r.steps[0].text.includes("http"));
  assert.ok(!r.steps[0].text.includes("<"));
  assert.equal(r.steps[0].timer_sec, null);
});

test("tiny amounts read as a pinch, small grams stay grams", async () => {
  const { convert } = await import("../public/js/core/units.js");
  assert.equal(convert(0.2, "g", "metric").text, "a pinch");
  assert.equal(convert(0.05, "tsp", "metric").text, "a pinch");
  assert.equal(convert(3, "g", "imperial").text, "3 g");
  assert.equal(convert(250, "g", "imperial").text, "9 oz");
});

test("stub places full names before bare nouns and never nests placeholders", async () => {
  const { stubRewrite, sanitizeRecipe, validateRecipe } = await import("../public/js/core/recipe.js");
  const r = sanitizeRecipe(stubRewrite({ title: "t", servings: 2,
    ingredient_lines: ["2 tbsp olive oil", "1 tbsp sesame oil", "100 g rice", "30 g butter", "15 g brown butter"],
    instructions: ["Heat the olive oil and sesame oil in a pan.", "Add the rice and the butter and stir.", "Drizzle with the brown butter."] }));
  assert.ok(r.steps.every((s) => !/\{\{|\}\}/.test(s.text)));
  assert.ok(validateRecipe(r).ok, JSON.stringify(validateRecipe(r)));
  const butter = r.ingredients.find((i) => i.name === "butter").id;
  assert.ok(r.steps[1].text.includes(`{${butter}}`));
});

test("empty recipes fail validation; sanitized ids keep their placeholders", async () => {
  const { sanitizeRecipe, validateRecipe } = await import("../public/js/core/recipe.js");
  assert.equal(validateRecipe({ ingredients: [], steps: [] }).ok, false);
  const r = sanitizeRecipe({ ingredients: [{ id: "olive_oil", name: "olive oil", qty: 1, unit: "tbsp" }], steps: [{ text: "Heat {olive_oil}.", ingredients: [{ ref: "olive_oil", qty: 1, unit: "tbsp" }] }] });
  assert.equal(r.steps[0].text, "Heat {olive-oil}.");
  assert.ok(validateRecipe(r).ok);
});

test("amounts written before a placeholder are dropped", async () => {
  const { dropAmountBeforePlaceholder: d } = await import("../public/js/core/recipe.js");
  assert.equal(d("Cook 113 g of {butter} in a pan."), "Cook {butter} in a pan.");
  assert.equal(d("Add 2 cups {flour}."), "Add {flour}.");
  assert.equal(d("Bake for 25 minutes."), "Bake for 25 minutes.");
});

test("validator: an amount converted away from its source line is flagged as changed", async () => {
  const { validateRecipe } = await import("../public/js/core/recipe.js");
  const r = {
    ingredients: [
      { id: "flour", name: "flour", qty: 200, unit: "g", source_text: "1½ cups (200 g) all-purpose flour" },
      { id: "sugar", name: "sugar", qty: 100, unit: "g", source_text: "100 g sugar" },
      { id: "eggs", name: "eggs", qty: 2, unit: "", source_text: "2 large eggs" },
    ],
    steps: [{ text: "Mix {flour} {sugar} {eggs}", ingredients: [
      { ref: "flour", qty: 200, unit: "g", certain: true }, { ref: "sugar", qty: 100, unit: "g", certain: true },
      { ref: "eggs", qty: 2, unit: "", certain: true }] }],
  };
  const v = validateRecipe(r);
  assert.deepEqual(v.changed.map((c) => c.ref), ["flour"]);
  assert.equal(v.ok, true);
});

test("sanitize: an overnight wait is not a timer", async () => {
  const { MAX_TIMER_SEC } = await import("../public/js/core/recipe.js");
  assert.equal(MAX_TIMER_SEC, 21600);
});

test("temperatures: paired mentions, oven range only, and dropped ones are caught", async () => {
  const { temperatureMentions, droppedTemperatures, validateRecipe } = await import("../public/js/core/recipe.js");
  assert.deepEqual(temperatureMentions("Heat your oven to 325°F (160°C). Chill below 40°F. Cool 10 degrees."), [[325, 160]]);
  assert.deepEqual(temperatureMentions("Preheat to 200C, then 350 degrees F, then 400 F."), [[200], [350], [400]]);
  const recipe = {
    ingredients: [{ id: "flour", name: "flour", qty: 1, unit: "cup", source_text: "1 cup flour" }],
    steps: [{ text: "Bake {flour} until set.", cue: null, tips: [], ingredients: [{ ref: "flour", qty: 1, unit: "cup", certain: true }] }],
  };
  const method = "Heat your oven to 325°F (160°C). Bake 12 minutes.";
  assert.deepEqual(droppedTemperatures(recipe, method), ["325/160"]);
  const v = validateRecipe(recipe, method);
  assert.equal(v.ok, false);
  assert.deepEqual(v.dropped_temps, ["325/160"]);
  assert.equal(validateRecipe(recipe).ok, true, "without the source, nothing is judged against it");
  recipe.steps[0].text = "Bake {flour} at 160°C until set.";
  assert.deepEqual(droppedTemperatures(recipe, method), [], "either side of a pair counts");
});

test("repairAmounts: a fraction misread from its own line is put back, and step amounts follow", async () => {
  const { repairAmounts } = await import("../public/js/core/recipe.js");
  const r = {
    ingredients: [
      { id: "caster-sugar", qty: 2, unit: "cup", source_text: "2/3 cups caster sugar ((superfine sugar), do not cut down)" },
      { id: "butter", qty: 113, unit: "g", source_text: "1/2 cup (113 g) butter" },
      { id: "flour", qty: 1.5, unit: "cup", source_text: "1 1/2 cups flour" },
    ],
    steps: [
      { ingredients: [{ ref: "caster-sugar", qty: 2, unit: "cup", certain: false }] },
      { ingredients: [{ ref: "butter", qty: 113, unit: "g", certain: true }, { ref: "flour", qty: 1, unit: "cup", certain: true }] },
      { ingredients: [{ ref: "flour", qty: 0.5, unit: "cup", certain: true }] },
    ],
  };
  const fixed = repairAmounts(r);
  assert.deepEqual(fixed.map((f) => f.ref), ["caster-sugar"]);
  assert.ok(Math.abs(r.ingredients[0].qty - 2 / 3) < 1e-9);
  assert.ok(Math.abs(r.steps[0].ingredients[0].qty - 2 / 3) < 1e-9);
  assert.equal(r.ingredients[1].qty, 113, "a deliberate second-system amount (grams here) is left alone");
  assert.equal(r.ingredients[2].qty, 1.5);
});

test("fixTimerRanges: a short-end timer gets the long end of the source's range", async () => {
  const { fixTimerRanges } = await import("../public/js/core/recipe.js");
  const r = { steps: [{ timer_sec: 3300 }, { timer_sec: 600 }, { timer_sec: null }] };
  assert.equal(fixTimerRanges(r, "Bake 55-60 minutes, until a toothpick comes out clean. Rest 10 minutes."), 1);
  assert.deepEqual(r.steps.map((s) => s.timer_sec), [3600, 600, null]);
  const r3 = { steps: [{ timer_sec: 900, text: "Bake until golden." }, { timer_sec: 120, text: "Saute for 2 minutes." }] };
  assert.equal(fixTimerRanges(r3, "Heat the oven 15-20 minutes. Bake 12-15 minutes. Saute 2-3 minutes."), 0, "15 ends a range; the step states its time");
  const r2 = { steps: [{ timer_sec: 3600 }] };
  assert.equal(fixTimerRanges(r2, "Rise 1 to 2 hours."), 1);
  assert.equal(r2.steps[0].timer_sec, 7200);
});

test("sanitize: a name that repeats its unit loses the repeat", () => {
  const r = sanitizeRecipe({ title: "x", ingredients: [
    { id: "garlic", name: "garlic cloves", qty: 5, unit: "clove" },
    { id: "mint", name: "mint sprigs", qty: 5, unit: "sprig" },
    { id: "cup", name: "cup", qty: 1, unit: "cup" },
    { id: "flour", name: "bread flour", qty: 1, unit: "cup" },
  ], steps: [] });
  assert.deepEqual(r.ingredients.map((i) => i.name), ["garlic", "mint", "cup", "bread flour"]);
});

test("review cases: angles, ranges, fan pairs, plus lines, word times, plural names", async () => {
  const { temperatureMentions, droppedTemperatures, repairAmounts, fixTimerRanges } = await import("../public/js/core/recipe.js");
  assert.deepEqual(temperatureMentions("Rotate the pan 180 degrees halfway. Turn the dough 90 degrees."), []);
  assert.deepEqual(temperatureMentions("Preheat the oven to 180 degrees."), [[180]]);
  assert.deepEqual(temperatureMentions("Bake at 350-375°F."), [[350, 375]]);
  assert.deepEqual(temperatureMentions("Heat to 180C (160C fan) / 350F."), [[180, 160, 350]]);
  const r = { steps: [{ text: "Bake at 350°F, rotating the pan.", cue: null, tips: [] }] };
  assert.deepEqual(droppedTemperatures(r, "Bake at 350°F, rotating the pan 180 degrees halfway."), []);
  const plus = { ingredients: [{ id: "flour", qty: 1.125, unit: "cup", source_text: "1 cup plus 2 tablespoons flour" }], steps: [] };
  assert.deepEqual(repairAmounts(plus), []);
  assert.equal(plus.ingredients[0].qty, 1.125);
  const words = { steps: [{ timer_sec: 3600 }, { timer_sec: 3600 }] };
  assert.equal(fixTimerRanges(words, "Simmer 1-2 hours. Chill for an hour."), 0);
  const two = { steps: [{ timer_sec: 600 }, { timer_sec: 600 }] };
  assert.equal(fixTimerRanges(two, "Rest 10-15 minutes."), 0, "two steps share the timer, so neither is guessed at");
  const s = sanitizeRecipe({ title: "x", ingredients: [{ id: "pb", name: "mini peanut butter cups", qty: 1, unit: "cup" }], steps: [] });
  assert.equal(s.ingredients[0].name, "mini peanut butter cups");
});

test("coverage: a source step no run of rewrite steps carries is flagged; notes and split steps are not", async () => {
  const { uncoveredSteps, methodText, validateRecipe } = await import("../public/js/core/recipe.js");
  const source = [
    "Mix Dry: Place flour, salt and yeast in a large bowl and mix well with a firm rubber spatula.",
    "Bake for 25 - 30 minutes until the top is deep golden and lightly crisp.",
    "Confit Garlic: Place garlic and oil in a small saucepan over medium heat. Once the oil becomes hot, turn down to low and leave for 10 minutes. Strain, cool, then press onto the dough.",
    "Cover and store leftover bread at room temperature for up to 2 days, or freeze for a month.",
    "Flour is like a sponge, so the water you need can vary. Use the lesser amount of water in summer when it is humid.",
    "I suggest pepperoni, jalapeño slices or pesto. If you're new to bread, my video tutorial can help.",
  ];
  const recipe = {
    ingredients: [{ id: "flour", name: "bread flour" }, { id: "salt", name: "salt" }, { id: "yeast", name: "yeast" }, { id: "garlic", name: "garlic" }],
    steps: [
      { text: "Place {flour}, {salt} and {yeast} in a large bowl.", cue: null, tips: [] },
      { text: "Mix well with a firm rubber spatula.", cue: null, tips: [] },
      { text: "Press {garlic} into the dough.", cue: null, tips: [] },
      { text: "Bake until the top is deep golden.", cue: "lightly crisp, 25 to 30 minutes", tips: [] },
    ],
  };
  assert.deepEqual(uncoveredSteps(recipe, source), [3]);
  assert.equal(methodText(source[3]), "", "storage notes are not steps");
  assert.ok(!/sponge/.test(methodText(source[4])), "explanations are dropped");
  assert.equal(methodText(source[5]).trim(), "", "first-person asides and tips are dropped");
  recipe.steps.splice(2, 0, { text: "Heat the oil in a small saucepan over medium heat, then turn down to low and poach {garlic} for 10 minutes.", cue: "The garlic should not sizzle.", tips: [] },
    { text: "Strain and cool the garlic.", cue: null, tips: [] });
  assert.deepEqual(uncoveredSteps(recipe, source), []);
  // Only structured sources are judged, and only when the import passes them.
  const full = { ingredients: [{ id: "x", name: "x", qty: null, unit: "" }], steps: [{ text: "Use {x}.", ingredients: [{ ref: "x", qty: null, certain: true }] }] };
  assert.deepEqual(validateRecipe(full).uncovered_steps, []);
  assert.equal(validateRecipe(full, null, source).ok, false);
});

test("amounts: step units convert before summing, short totals are caught, note lines are never missing", async () => {
  const { validateRecipe, inUnit } = await import("../public/js/core/recipe.js");
  assert.equal(Math.round(inUnit(3, "tsp", "tbsp") * 100) / 100, 1);
  assert.equal(inUnit(2, "clove", "tbsp"), 2, "different kinds stay as written");
  const ing = (id, qty, unit, source_text = "") => ({ id, name: id, qty, unit, source_text });
  const use = (ref, qty, unit = "") => ({ ref, qty, unit, certain: true });
  const r = {
    ingredients: [ing("oil", 2, "tbsp"), ing("sauce", 250, "g"), ing("fish-sauce", 1.5, "tbsp"), ing("options", null, "", "(See in post for other options)"), ing("stabiliser", null, "", "Option to stabilise (Note 3)"), ing("coulis", null, "", "Raspberry Coulis")],
    steps: [
      { text: "Oil {oil} the bowl.", ingredients: [use("oil", 3, "tsp")] },
      { text: "Drizzle {oil}.", ingredients: [use("oil", 1, "tbsp")] },
      { text: "Spread {sauce}.", ingredients: [use("sauce", 125, "g")] },
      { text: "Add {fish-sauce}.", ingredients: [use("fish-sauce", 1, "tbsp")] },
      { text: "Adjust with more {fish-sauce}.", ingredients: [use("fish-sauce", null)] },
    ],
  };
  const v = validateRecipe(r);
  assert.deepEqual(v.doubled, [], "3 tsp + 1 tbsp is the 2 tbsp listed");
  assert.deepEqual(v.short, ["sauce"], "half the sauce with no amount-less use left over");
  assert.deepEqual(v.missing, ["coulis"], "note lines are not ingredients; a real one still counts");
  assert.equal(v.ok, false);
});

test("amount strip takes mixed numbers, ranges and 'about' whole", async () => {
  const { dropAmountBeforePlaceholder: d } = await import("../public/js/core/recipe.js");
  assert.equal(d("Pipe about 1 1/2 tsp {coulis} in, then about 2 to 3 tsp {curd}."), "Pipe {coulis} in, then {curd}.");
  assert.equal(d("Add 1½ cups {flour} and ½ cup {milk}."), "Add {flour} and {milk}.");
  assert.equal(d("Add 2 - 3 tbsp {oil}."), "Add {oil}.");
  assert.equal(d("Add the 2 {eggs}."), "Add the 2 {eggs}.", "a count with no unit stays");
  assert.equal(d("Heat to 180 C. Add 250g {sauce}."), "Heat to 180 C. Add {sauce}.");
});

test("review fixes: split long steps, storage sentences, unconvertible units, steps the model never saw", async () => {
  const { uncoveredSteps, validateRecipe } = await import("../public/js/core/recipe.js");
  const { shownSteps, MAX_INPUT_CHARS } = await import("../src/ai.js");
  const braise = "Heat the olive oil in a large dutch oven over high heat. Sear the beef in batches until browned on all sides. "
    + "Add the onion and carrot and cook until soft. Stir in the tomato paste and flour. Pour in the wine and stock and scrape the bottom. "
    + "Cover and transfer to the oven to braise until tender.";
  const steps = ["Heat {oil} in a large dutch oven over high heat.", "Sear {beef} in batches.", "Brown on all sides.", "Add {onion}.",
    "Add {carrot}.", "Cook until soft.", "Stir in {paste}.", "Stir in {flour}.", "Pour in {wine}.", "Pour in {stock}.", "Scrape the bottom.",
    "Cover and transfer to the oven to braise until tender."].map((text) => ({ text, cue: null, tips: [] }));
  const ingredients = ["oil", "beef", "onion", "carrot", "paste", "flour", "wine", "stock"].map((id) => ({ id, name: id }));
  assert.deepEqual(uncoveredSteps({ ingredients, steps }, [braise, "Season with salt.", "Serve hot."]), [], "a step split twelve ways is still covered");
  assert.deepEqual(uncoveredSteps({ ingredients, steps: steps.slice(0, 2) }, [braise]), [], "a one-string method is not judged");
  assert.deepEqual(uncoveredSteps({ ingredients, steps }, ["Refrigerate leftovers in an airtight container for up to 4 days.",
    "Let cool completely on the sheet, then store in an airtight container for a week.", "Serve warm."]), []);
  const r = { ingredients: [{ id: "thighs", name: "thighs", qty: 4, unit: "" }, { id: "butter", name: "butter", qty: 250, unit: "g" }],
    steps: [{ text: "Brown {thighs} and {butter}.", ingredients: [{ ref: "thighs", qty: 1.5, unit: "lb", certain: true }, { ref: "butter", qty: 1, unit: "cup", certain: true }] }] };
  assert.deepEqual(validateRecipe(r).short, []);
  const long = { title: "t", ingredient_lines: [], instructions: Array.from({ length: 50 }, (_, i) => `Step ${i} `.padEnd(1500, "x")) };
  const shown = shownSteps(long);
  assert.ok(shown.length < 50 && shown.length > 20, String(shown.length));
  assert.ok(shown.every((s) => s.length === 1200));
  assert.ok(JSON.stringify(shown).length < MAX_INPUT_CHARS);
});

test("repairAmounts: a line with no amount keeps none, even when a step lends it one", async () => {
  const { repairAmounts, validateRecipe } = await import("../public/js/core/recipe.js");
  const r = {
    ingredients: [
      { id: "coulis", name: "raspberry coulis", qty: 1.5, unit: "tsp", source_text: "Raspberry Coulis" },
      { id: "curd", name: "lemon curd", qty: 2, unit: "tsp", source_text: "Lemon Curd ((uses the 3 leftover yolks from the Pav))" },
      { id: "salt", name: "salt", qty: 1, unit: "pinch", source_text: "a pinch of salt" },
      { id: "tomatoes", name: "tomatoes", qty: 1, unit: "can", source_text: "1 can (400g) tomatoes" },
    ],
    steps: [{ text: "Pipe {coulis} and {curd}, add {salt} and {tomatoes}.", ingredients: [
      { ref: "coulis", qty: 7.5, unit: "tsp", certain: true }, { ref: "curd", qty: 10, unit: "tsp", certain: true },
      { ref: "salt", qty: 1, unit: "pinch", certain: true }, { ref: "tomatoes", qty: 1, unit: "can", certain: true }] }],
  };
  assert.deepEqual(repairAmounts(r).map((x) => x.ref), ["coulis", "curd"]);
  assert.equal(r.ingredients[0].qty, null);
  assert.equal(r.steps[0].ingredients[0].qty, 7.5, "the step keeps its amount");
  assert.equal(r.ingredients[2].qty, 1, "a word amount is an amount");
  assert.deepEqual(validateRecipe(r).doubled, []);
});

test("coverage: a heading before a serving note does not make it a step", async () => {
  const { methodText } = await import("../public/js/core/recipe.js");
  assert.equal(methodText("Smash! Serve immediately - pavs don't wait around once assembled! Encourage everyone to smash in."), "");
  assert.match(methodText("Confit Garlic & Rosemary: Place garlic and oil in a small saucepan over medium heat."), /saucepan/);
  assert.equal(methodText("Optional: Finishing with a final flourish of olive oil is welcome."), "");
});
