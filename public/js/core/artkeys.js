// Keys for the shared picture library. The Worker and the app both use these, so "1 large yellow onion,
// diced" in one recipe and "onion, finely diced" in another share one picture: onion / diced.
// A key is kind/slug: gear/frying-pan, mise/onion--diced, dish/beef-stew.

// First match wins, so bakeware comes before the plain "pan".
const GEAR = [
  [/\b(dutch oven|casserole pot|cocotte)\b/, "dutch-oven"],
  [/\b(sheet pan|sheet tray|baking sheet|baking tray|cookie sheet|rimmed)\b/, "sheet-tray"],
  [/\b(roasting (pan|tin|tray))\b/, "roasting-tin"],
  [/\b(loaf (pan|tin))\b/, "loaf-tin"],
  [/\b(muffin|cupcake) (pan|tin|tray)\b/, "muffin-tin"],
  [/\b(springform)\b/, "springform-tin"],
  [/\b(bundt)\b/, "bundt-tin"],
  [/\b(pie (dish|plate|pan|tin)|tart (pan|tin))\b/, "pie-dish"],
  [/\b(cake (pan|tin)|round (pan|tin))\b/, "cake-tin"],
  [/\b(baking dish|casserole dish|gratin|ovenproof dish|square (pan|tin)|9x13|13x9|baking pan)\b/, "baking-dish"],
  [/\b(stock ?pot|soup pot|large pot|pot)\b/, "pot"],
  [/\b(sauce ?pan)\b/, "saucepan"],
  [/\b(wok)\b/, "wok"],
  [/\b(griddle|grill pan)\b/, "grill-pan"],
  [/\b(skillet|frying pan|fry pan|saute pan|sauté pan|non-?stick pan|pan)\b/, "frying-pan"],
  [/\b(ramekin)\b/, "ramekin"],
  [/\b(stand mixer)\b/, "stand-mixer"],
  [/\b(hand mixer|electric (mixer|whisk|beaters?))\b/, "hand-mixer"],
  [/\b(immersion|stick) blender\b/, "stick-blender"],
  [/\b(blender)\b/, "blender"],
  [/\b(food processor)\b/, "food-processor"],
  [/\b(mortar|pestle)\b/, "mortar-pestle"],
  [/\b(whisk)\b/, "whisk"],
  [/\b(wooden spoon)\b/, "wooden-spoon"],
  [/\b(slotted spoon|spider)\b/, "slotted-spoon"],
  [/\b(ladle)\b/, "ladle"],
  [/\b(tongs)\b/, "tongs"],
  [/\b(fish slice|turner|flipper|spatula)\b/, "spatula"],
  [/\b(bench scraper|dough scraper)\b/, "bench-scraper"],
  [/\b(rolling pin)\b/, "rolling-pin"],
  [/\b(pastry brush)\b/, "pastry-brush"],
  [/\b(piping bag)\b/, "piping-bag"],
  [/\b(microplane|zester)\b/, "zester"],
  [/\b(box grater|grater)\b/, "grater"],
  [/\b(peeler)\b/, "peeler"],
  [/\b(mandoline)\b/, "mandoline"],
  [/\b(colander|strainer|sieve|sifter)\b/, "sieve"],
  [/\b(salad spinner)\b/, "salad-spinner"],
  [/\b(knife|knives|cleaver)\b/, "chef-knife"],
  [/\b(cutting|chopping) board\b|\bboard\b/, "cutting-board"],
  [/\b(mixing bowl|large bowl|small bowl|medium bowl|bowl)s?\b/, "mixing-bowl"],
  [/\b(measuring cups?)\b/, "measuring-cups"],
  [/\b(measuring spoons?)\b/, "measuring-spoons"],
  [/\b(measuring jug|jug|liquid measuring cup)\b/, "measuring-jug"],
  [/\b(kitchen scales?|scales?)\b/, "kitchen-scale"],
  [/\b(thermometer)\b/, "thermometer"],
  [/\b(wire rack|cooling rack|rack)\b/, "wire-rack"],
  [/\b(parchment|baking paper)\b/, "parchment"],
  [/\b(foil)\b/, "foil"],
  [/\b(cling ?film|plastic wrap)\b/, "cling-film"],
  [/\b(slow cooker|crock ?pot)\b/, "slow-cooker"],
  [/\b(instant pot|pressure cooker)\b/, "pressure-cooker"],
  [/\b(air fryer)\b/, "air-fryer"],
  [/\b(oven)\b/, "oven"],
  [/\b(grill|barbecue|bbq)\b/, "grill"],
  [/\b(steamer)\b/, "steamer"],
  [/\b(jar|container)\b/, "jar"],
];

// The cut or state: what the prepped item looks like on the board.
const CUTS = [
  [/\b(minced|mince)\b/, "minced"],
  [/\b(diced|dice|cubed|cubes?)\b/, "diced"],
  [/\b(julienned?|matchsticks?)\b/, "julienned"],
  [/\b(thinly sliced|sliced|slices?|rings?)\b/, "sliced"],
  [/\b(chopped|chop|roughly cut)\b/, "chopped"],
  [/\b(grated|shredded|grate)\b/, "grated"],
  [/\bzest(ed)?\b/, "zested"],
  [/\bjuiced?\b/, "juiced"],
  [/\b(crushed|smashed|bruised)\b/, "crushed"],
  [/\b(halved|halves|quartered|wedges?)\b/, "wedges"],
  [/\b(torn)\b/, "torn"],
  [/\b(ground)\b/, "ground"],
  [/\b(melted)\b/, "melted"],
  [/\b(softened|room temperature)\b/, "softened"],
  [/\b(beaten|whisked)\b/, "beaten"],
  [/\b(peeled)\b/, "peeled"],
  [/\b(rinsed|drained|soaked)\b/, "drained"],
];

// Words that never change the picture.
const NOISE = new Set(("a an the of and or to for into about large small medium big extra fresh freshly organic good quality " +
  "boneless skinless skin-on bone-in raw whole free-range unsalted salted plain finely roughly coarsely thinly thickly " +
  "lightly very cold warm hot room temperature optional divided plus more taste serving packed heaping level " +
  "can cans tin tins jar pack packet bunch handful sprig sprigs clove cloves stalk stalks head heads piece pieces " +
  "cup cups tbsp tsp tablespoon tablespoons teaspoon teaspoons g kg ml l oz lb lbs pound pounds gram grams inch inches cm " +
  "store-bought homemade low-sodium reduced-sodium unsweetened sweetened ripe firm dried new baby young mature regular " +
  "yellow white red green brown black").split(" "));
const COLOURS = new Set(["red", "green", "yellow", "white", "brown", "black"]);
// Colour words matter for some items (red onion, green pepper); keep them for these.
const KEEP_COLOUR = /\b(onion|pepper|peppers|cabbage|lentils?|beans?|chilli|chili|chillies|chilies|grapes?|apples?|sugar|rice|wine|vinegar|curry paste|miso)\b/;

function slug(s, max = 40) {
  return String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");
}

function singular(w) {
  if (/(ss|us|is)$/.test(w)) return w;
  if (/(lea|loa|hal|kni)ves$/.test(w)) return w.slice(0, -3) + "f";
  if (/ies$/.test(w)) return w.slice(0, -3) + "y";
  if (/(oes|ches|shes|xes)$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w) && w.length > 3) return w.slice(0, -1);
  return w;
}

function words(t) {
  return t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z -]/g, " ").split(" ").filter(Boolean);
}

/** gear/<slug>, or null when the line names no tool. */
export function gearKey(name) {
  const t = String(name || "").toLowerCase().replace(/\([^)]*\)/g, " ");
  for (const [re, key] of GEAR) if (re.test(t)) return `gear/${key}`;
  const w = words(t).filter((x) => !NOISE.has(x) && !/^\d/.test(x)).map(singular);
  return w.length ? `gear/${slug(w.slice(-2).join(" "))}` : null;
}

/** The base item, without amounts, sizes and prep words: "2 large yellow onions, diced" -> "onion". */
export function baseItem(name) {
  let t = String(name || "").toLowerCase().replace(/\([^)]*\)/g, " ").split(",")[0];
  const keepColour = KEEP_COLOUR.test(t);
  for (const [re] of CUTS) t = t.replace(new RegExp(re.source, "g"), " ");
  const w = words(t).filter((x) => !NOISE.has(x) || (keepColour && COLOURS.has(x)));
  return w.map(singular).slice(-3).join(" ");
}

export function cutOf(name, note = "") {
  const t = `${name || ""} ${note || ""}`.toLowerCase();
  for (const [re, cut] of CUTS) {
    if (!re.test(t)) continue;
    // "Room temperature" softens butter and cream cheese; an egg or milk at room temperature looks the same as ever.
    if (cut === "softened" && !/\b(butter|cheese|margarine|ice cream)\b/.test(String(name).toLowerCase())) continue;
    return cut;
  }
  return "whole";
}

const NO_PICTURE = new Set(["water", "ice", "salt", "pepper", "salt and pepper", "black pepper", "cooking spray", "kosher salt", "sea salt"]);

/** mise/<item>--<cut>, or null for water, salt and the like (no picture worth showing). */
export function miseKey(name, note = "") {
  const item = baseItem(name);
  if (!item || NO_PICTURE.has(item)) return null;
  return `mise/${slug(item, 32)}--${cutOf(name, note)}`;
}

const TITLE_NOISE = /\b(the best|best|easy|quick|simple|perfect|ultimate|classic|my|our|favorite|favourite|homemade|recipe|how to make)\b/g;

/** dish/<slug> for a finished dish with no source photo. */
export function dishKey(title) {
  const w = words(String(title || "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(TITLE_NOISE, " "));
  return w.length ? `dish/${slug(w.slice(0, 6).join(" "), 48)}` : null;
}

export const ART_KEY = /^(gear|mise|dish)\/[a-z0-9-]{1,60}$/;

/** Every library key one recipe needs, each once. */
export function recipeArtKeys(recipe) {
  const keys = new Map();
  for (const g of recipe.gear || []) {
    const k = gearKey(g);
    if (k && !keys.has(k)) keys.set(k, { key: k, kind: "gear", label: String(g).slice(0, 80) });
  }
  for (const i of recipe.ingredients || []) {
    const k = miseKey(i.name, i.note);
    if (k && !keys.has(k)) keys.set(k, { key: k, kind: "mise", label: `${baseItem(i.name)}, ${cutOf(i.name, i.note)}`, category: i.category || "" });
  }
  if (!recipe.image) {
    const k = dishKey(recipe.title);
    if (k) keys.set(k, { key: k, kind: "dish", label: String(recipe.title).slice(0, 100) });
  }
  return [...keys.values()];
}
