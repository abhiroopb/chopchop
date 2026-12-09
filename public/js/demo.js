// Two invented demo recipes, so cook mode works signed out and offline. Not from any real site or creator.
import { validateRecipe } from "./core/recipe.js";

function finish(r) {
  r.steps = r.steps.map((s, i) => ({ n: i + 1, tips: [], cue: null, timer_sec: null, ...s }));
  r.validation = validateRecipe(r);
  return r;
}

export const DEMOS = [
  finish({
    id: "demo-pasta",
    demo: true,
    title: "Weeknight tomato pasta",
    credit: { author: "Chop Chop demo", site: "invented recipe", url: "" },
    servings: 4,
    gear: ["Big pot", "Frying pan", "Board and knife"],
    pan: null,
    source_ingredient_lines: ["400 g spaghetti", "2 tbsp olive oil", "1 large onion", "3 cloves garlic", "1 (400 g) can chopped tomatoes", "1 tsp salt", "½ tsp chili flakes", "A handful of basil", "40 g parmesan"],
    ingredients: [
      { id: "spaghetti", name: "spaghetti", qty: 400, unit: "g", note: "", source_text: "400 g spaghetti", category: "grain" },
      { id: "olive-oil", name: "olive oil", qty: 2, unit: "tbsp", note: "", source_text: "2 tbsp olive oil", category: "fat" },
      { id: "onion", name: "onion", qty: 200, unit: "g", note: "1 large", source_text: "1 large onion", category: "aromatic" },
      { id: "garlic", name: "garlic", qty: 3, unit: "clove", note: "", source_text: "3 cloves garlic", category: "aromatic" },
      { id: "tomatoes", name: "chopped tomatoes", qty: 1, unit: "can", note: "400 g", source_text: "1 (400 g) can chopped tomatoes", category: "sauce" },
      { id: "salt", name: "salt", qty: 1, unit: "tsp", note: "", source_text: "1 tsp salt", category: "spice" },
      { id: "chili", name: "chili flakes", qty: 0.5, unit: "tsp", note: "", source_text: "½ tsp chili flakes", category: "spice" },
      { id: "basil", name: "basil", qty: 1, unit: "handful", note: "", source_text: "A handful of basil", category: "herb" },
      { id: "parmesan", name: "parmesan", qty: 40, unit: "g", note: "grated", source_text: "40 g parmesan", category: "dairy" },
    ],
    steps: [
      { action: "boil", text: "Bring a big pot of salted water to the boil.", ingredients: [], vessel: "pot", dish_after: { vessel: "pot", contents: [] }, cue: "until it bubbles hard" },
      { action: "dice", text: "Dice {onion} into pea-sized pieces.", ingredients: [{ ref: "onion", qty: 200, unit: "g", certain: false }], vessel: "board", dish_after: { vessel: "board", contents: ["onion"] }, tips: [{ text: "Chill the onion for 10 minutes first and it stings less.", source: "ai" }] },
      { action: "mince", text: "Finely chop {garlic}.", ingredients: [{ ref: "garlic", qty: 3, unit: "clove", certain: true }], vessel: "board", dish_after: { vessel: "board", contents: ["onion", "garlic"] } },
      { action: "saute", text: "Warm {olive-oil} in the frying pan, add the onion and cook gently.", ingredients: [{ ref: "olive-oil", qty: 2, unit: "tbsp", certain: true }, { ref: "onion", qty: null, unit: "", certain: true }], vessel: "pan", dish_after: { vessel: "pan", contents: ["olive-oil", "onion"] }, timer_sec: 360, cue: "until soft and see-through, about 6 minutes" },
      { action: "stir", text: "Stir in the garlic and {chili}.", ingredients: [{ ref: "garlic", qty: null, unit: "", certain: true }, { ref: "chili", qty: 0.5, unit: "tsp", certain: true }], vessel: "pan", dish_after: { vessel: "pan", contents: ["olive-oil", "onion", "garlic", "chili"] }, timer_sec: 60, cue: "until it smells good, about 1 minute" },
      { action: "pour", text: "Pour in {tomatoes} and add {salt}. Let it bubble gently.", ingredients: [{ ref: "tomatoes", qty: 1, unit: "can", certain: true }, { ref: "salt", qty: 1, unit: "tsp", certain: true }], vessel: "pan", dish_after: { vessel: "pan", contents: ["olive-oil", "onion", "garlic", "chili", "tomatoes", "salt"] }, timer_sec: 600, cue: "until thick enough to coat a spoon", tips: [{ text: "Rinse the can with a splash of water and add it too.", source: "recipe" }] },
      { action: "boil", text: "Meanwhile, cook {spaghetti} in the boiling water.", ingredients: [{ ref: "spaghetti", qty: 400, unit: "g", certain: true }], vessel: "pot", dish_after: { vessel: "pot", contents: ["spaghetti"] }, timer_sec: 540, cue: "1 minute less than the packet says" },
      { action: "pour", text: "Drain the pasta and tip it into the sauce. Toss well.", ingredients: [{ ref: "spaghetti", qty: null, unit: "", certain: true }], vessel: "pan", dish_after: { vessel: "pan", contents: ["olive-oil", "onion", "garlic", "chili", "tomatoes", "salt", "spaghetti"] } },
      { action: "season", text: "Tear over {basil} and finish with {parmesan}.", ingredients: [{ ref: "basil", qty: 1, unit: "handful", certain: true }, { ref: "parmesan", qty: 40, unit: "g", certain: true }], vessel: "pan", dish_after: { vessel: "pan", contents: ["olive-oil", "onion", "garlic", "chili", "tomatoes", "salt", "spaghetti", "basil", "parmesan"] } },
    ],
  }),
  finish({
    id: "demo-banana-bread",
    demo: true,
    title: "Brown butter banana bread",
    credit: { author: "Chop Chop demo", site: "invented recipe", url: "" },
    servings: 10,
    gear: ["23 × 13 cm loaf tin", "Small pan", "Two bowls", "Whisk"],
    pan: { shape: "rect", dims: [23, 13], unit: "cm" },
    source_ingredient_lines: ["115 g butter", "3 ripe bananas", "150 g brown sugar", "2 eggs", "1 tsp vanilla", "250 g plain flour", "1 tsp baking soda", "½ tsp salt"],
    ingredients: [
      { id: "butter", name: "butter", qty: 115, unit: "g", note: "", source_text: "115 g butter", category: "fat" },
      { id: "bananas", name: "ripe bananas", qty: 3, unit: "", note: "very spotty", source_text: "3 ripe bananas", category: "sweet" },
      { id: "sugar", name: "brown sugar", qty: 150, unit: "g", note: "", source_text: "150 g brown sugar", category: "sweet" },
      { id: "eggs", name: "eggs", qty: 2, unit: "", note: "", source_text: "2 eggs", category: "egg" },
      { id: "vanilla", name: "vanilla", qty: 1, unit: "tsp", note: "", source_text: "1 tsp vanilla", category: "liquid" },
      { id: "flour", name: "plain flour", qty: 250, unit: "g", note: "", source_text: "250 g plain flour", category: "flour" },
      { id: "soda", name: "baking soda", qty: 1, unit: "tsp", note: "", source_text: "1 tsp baking soda", category: "flour" },
      { id: "salt", name: "salt", qty: 0.5, unit: "tsp", note: "", source_text: "½ tsp salt", category: "spice" },
    ],
    steps: [
      { action: "bake", text: "Heat the oven to 175°C and line the loaf tin.", ingredients: [], vessel: "tin", dish_after: { vessel: "tin", contents: [] } },
      { action: "saute", text: "Melt {butter} in a small pan and keep cooking.", ingredients: [{ ref: "butter", qty: 115, unit: "g", certain: true }], vessel: "pan", dish_after: { vessel: "pan", contents: ["butter"] }, timer_sec: 300, cue: "until it smells nutty and has brown flecks" },
      { action: "stir", text: "Mash {bananas} in a big bowl.", ingredients: [{ ref: "bananas", qty: 3, unit: "", certain: true }], vessel: "bowl", dish_after: { vessel: "bowl", contents: ["bananas"] } },
      { action: "whisk", text: "Whisk in the brown butter, {sugar}, {eggs} and {vanilla}.", ingredients: [{ ref: "butter", qty: null, unit: "", certain: true }, { ref: "sugar", qty: 150, unit: "g", certain: true }, { ref: "eggs", qty: 2, unit: "", certain: true }, { ref: "vanilla", qty: 1, unit: "tsp", certain: true }], vessel: "bowl", dish_after: { vessel: "bowl", contents: ["bananas", "butter", "sugar", "eggs", "vanilla"] } },
      { action: "measure", text: "In a second bowl, mix {flour}, {soda} and {salt}.", ingredients: [{ ref: "flour", qty: 250, unit: "g", certain: true }, { ref: "soda", qty: 1, unit: "tsp", certain: true }, { ref: "salt", qty: 0.5, unit: "tsp", certain: true }], vessel: "bowl", dish_after: { vessel: "bowl", contents: ["bananas", "butter", "sugar", "eggs", "vanilla"] } },
      { action: "fold", text: "Fold the dry mix into the wet.", ingredients: [{ ref: "flour", qty: null, unit: "", certain: true }], vessel: "bowl", dish_after: { vessel: "bowl", contents: ["bananas", "butter", "sugar", "eggs", "vanilla", "flour", "soda", "salt"] }, cue: "until no dry flour shows; a few lumps are fine", tips: [{ text: "Stop as soon as it comes together, or the loaf turns tough.", source: "ai" }] },
      { action: "pour", text: "Scrape the batter into the tin and smooth the top.", ingredients: [], vessel: "tin", dish_after: { vessel: "tin", contents: ["bananas", "butter", "sugar", "eggs", "vanilla", "flour", "soda", "salt"] } },
      { action: "bake", text: "Bake in the middle of the oven.", ingredients: [], vessel: "tin", dish_after: { vessel: "tin", contents: ["bananas", "butter", "sugar", "eggs", "vanilla", "flour", "soda", "salt"] }, timer_sec: 3300, cue: "until a skewer comes out clean, 50 to 60 minutes" },
      { action: "rest", text: "Cool in the tin, then lift out onto a rack.", ingredients: [], vessel: "tin", dish_after: { vessel: "tin", contents: ["bananas", "butter", "sugar", "eggs", "vanilla", "flour", "soda", "salt"] }, timer_sec: 900 },
    ],
  }),
];
