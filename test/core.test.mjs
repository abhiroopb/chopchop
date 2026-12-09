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
