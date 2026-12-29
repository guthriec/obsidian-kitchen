import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, startOfWeek, weekDates } from "../src/core/dates.ts";
import { addProperties, splitFrontmatter } from "../src/core/frontmatter.ts";
import { nameKey, parseIngredient, parseIngredientLine, totalAmount } from "../src/core/ingredients.ts";
import { EMPTY_PANTRY, findItem, parsePantry, removeItem, setLevel, statusOf } from "../src/core/pantry.ts";
import { addMeal, EMPTY_PLAN, parsePlan, removeMeal, setCooked } from "../src/core/plan.ts";
import { applyMatches, parseRecipe, renderRecipe, setMatch } from "../src/core/recipe.ts";
import { addExtra, buildShopping, parseShopping, removeLines, renderShopping, setChecked } from "../src/core/shopping.ts";

test("weeks start on the configured day and cross year ends", () => {
  assert.equal(startOfWeek("2026-12-28", 1), "2026-12-28");
  assert.equal(startOfWeek("2027-01-03", 1), "2026-12-28");
  assert.equal(startOfWeek("2027-01-03", 0), "2027-01-03");
  assert.equal(weekDates("2026-12-28")[6], "2027-01-03");
  assert.equal(addDays("2027-03-28", 1), "2027-03-29");
});

const cases: [string, number | null, string | null, string][] = [
  ["400 g chopped tomatoes", 400, "g", "chopped tomato"],
  ["400g spaghetti", 400, "g", "spaghetti"],
  ["2 large red onions, finely diced", 2, null, "red onion"],
  ["1 ½ cups flour", 1.5, "cup", "flour"],
  ["1½ tbsp olive oil", 1.5, "tbsp", "olive oil"],
  ["1/2 tsp salt", 0.5, "tsp", "salt"],
  ["2-3 cloves garlic", 3, "clove", "garlic"],
  ["4 garlic cloves, crushed", 4, "clove", "garlic"],
  ["1 tin chopped tomatoes", 1, "tin", "tinned chopped tomato"],
  ["400g tin chopped tomatoes", 1, "tin", "tinned chopped tomato"],
  ["2 x 400g tins chopped tomatoes", 2, "tin", "tinned chopped tomato"],
  ["1 (400g) can chickpeas", 1, "tin", "tinned chickpea"],
  ["2 x 150g salmon fillets", 300, "g", "salmon fillet"],
  ["1,5 kg potatoes", 1.5, "kg", "potato"],
  ["1,000 g flour", 1000, "g", "flour"],
  ["a pinch of salt", 1, "pinch", "salt"],
  ["half a lemon", 0.5, null, "lemon"],
  ["Olive oil for frying", null, null, "olive oil"],
  ["Black pepper to taste", null, null, "black pepper"],
  ["600 g skinless, boneless chicken thighs", 600, "g", "skinless boneless chicken thigh"],
  ["500 g minced beef", 500, "g", "minced beef"],
  ["**2** [[Lemons|lemons]]", 2, null, "lemon"],
  ["1 tsp cloves", 1, "tsp", "clove"],
  ["2 bay leaves", 2, null, "bay leaf"],
  ["1 bunch of coriander", 1, "bunch", "coriander"],
  ["1 bulb garlic", 1, "bulb", "garlic"],
  ["1 whole chicken (about 1.6 kg)", 1, null, "whole chicken"],
];
for (const [line, qty, unit, key] of cases) {
  test(`parses "${line}"`, () => {
    const p = parseIngredient(line);
    assert.deepEqual({ qty: p.qty, unit: p.unit, key: p.key }, { qty, unit, key });
    assert.equal(nameKey(p.name), p.key, "the display name must match itself when read back");
  });
}

test("singular and plural names match", () => {
  for (const [a, b] of [["olives", "olive"], ["Tomatoes", "tomato"], ["berries", "berry"], ["jalapeños", "jalapeno"], ["couscous", "couscous"]]) {
    assert.equal(nameKey(a!), nameKey(b!));
  }
});

test("salt and pepper become two ingredients", () => {
  assert.deepEqual(parseIngredientLine("Salt and freshly ground black pepper, to taste").map((i) => i.key), ["salt", "black pepper"]);
});

test("amounts add up within a unit family and stay apart otherwise", () => {
  const sum = (...l: string[]) => totalAmount(l.map(parseIngredient));
  assert.equal(sum("600 g rice", "0.5 kg rice"), "1.1 kg");
  assert.equal(sum("2 tsp oil", "1 tbsp oil"), "1⅔ tbsp");
  assert.equal(sum("1 onion", "200 g onion", "½ onion"), "1½ + 200 g");
  assert.equal(sum("1 bunch dill", "1 bunch dill"), "2 bunches");
  assert.equal(sum("salt"), "");
});

test("recipes: reads only the ingredients section, including subheadings", () => {
  const md = "---\nservings: 4\n---\n## Ingredients\n- 1 onion\n### Sauce\n* [ ] 2 lemons\n## Method\n- 3 potatoes\n";
  assert.deepEqual(parseRecipe(md)!.map((i) => i.key), ["onion", "lemon"]);
  assert.equal(parseRecipe("# Just a note"), null);
});

test("recipes: a saved recipe reads back", () => {
  const md = renderRecipe({ servings: "4", source: "https://example.com/a", ingredients: "- 1 onion\n\n2 lemons", method: "1. Chop\nCook" });
  assert.match(md, /servings: 4\n/);
  assert.match(md, /1\. Chop\n2\. Cook/);
  assert.equal(parseRecipe(md)!.length, 2);
});

const PANTRY = "# Pantry\nMy notes.\n\n## Plenty\n\n- Rice\n- Olive oil\n\n## Low\n\n- Chickpeas (aka garbanzo beans)\n\n## Out\n\n- Eggs\n";

test("pantry: levels decide pantry, low or shop", () => {
  const pantry = parsePantry(PANTRY);
  const status = (s: string) => statusOf(pantry, parseIngredient(s)).status;
  assert.equal(status("300 g rice"), "pantry");
  assert.equal(status("200 g garbanzo beans"), "low");
  assert.equal(status("2 eggs"), "shop");
  assert.equal(status("1 leek"), "shop");
});

test("pantry: edits move one line and keep everything else", () => {
  let md = setLevel(PANTRY, "chickpeas", "out");
  assert.equal(findItem(parsePantry(md), "garbanzo bean")!.level, "out");
  assert.match(md, /My notes\./);
  md = setLevel(md, "soy sauce", "low");
  assert.equal(findItem(parsePantry(md), "soy sauce")!.name, "Soy sauce");
  md = removeItem(md, "rice");
  assert.equal(findItem(parsePantry(md), "rice"), undefined);
  assert.equal(parsePantry(md).length, 4);
  assert.equal(parsePantry(setLevel("", "Salt", "plenty")).length, 1);
  assert.equal(setLevel(EMPTY_PANTRY, "Salt", "plenty"), "# Pantry\n\n## Plenty\n\n- Salt\n\n## Low\n\n## Out\n");
});

test("plan: several recipes per day, dates kept in order", () => {
  let md = addMeal(EMPTY_PLAN, "2027-01-06", "Chilli");
  md = addMeal(md, "2027-01-04", "Curry");
  md = addMeal(md, "2027-01-04", "Recipes/Naan");
  assert.deepEqual(parsePlan(md).map((m) => [m.date, m.title]), [["2027-01-04", "Curry"], ["2027-01-04", "Naan"], ["2027-01-06", "Chilli"]]);
  md = setCooked(md, parsePlan(md)[1]!, true);
  assert.equal(parsePlan(md)[1]!.cooked, true);
  const stale = parsePlan(md)[2]!;
  md = removeMeal(md, parsePlan(md)[0]!);
  assert.equal(parsePlan(md).length, 2);
  assert.throws(() => removeMeal(md, stale), /just changed/);
});

const recipe = (link: string, ...l: string[]) => ({ link, ingredients: l.map(parseIngredient) });

test("shopping: merges recipes, skips the pantry, lists low items", () => {
  const list = buildShopping(
    [recipe("Curry", "2 onions", "300 g rice", "200 g garbanzo beans"), recipe("Omelette", "1 onion, sliced", "3 eggs")],
    parsePantry(PANTRY),
  );
  assert.deepEqual(list.map((l) => [l.section, l.name, l.amount, l.recipes.length]), [
    ["low", "Chickpeas", "200 g", 1], ["buy", "Eggs", "3", 1], ["buy", "Onions", "3", 2],
  ]);
});

test("shopping: updating keeps ticks, extras and hand-typed items", () => {
  const pantry = parsePantry(PANTRY);
  const one = buildShopping([recipe("A", "2 onions", "1 leek")], pantry);
  let md = renderShopping("2027-01-04", one, pantry);
  for (const name of ["Onions", "Leek"]) md = setChecked(md, parseShopping(md).find((l) => l.name === name)!, true);
  md = addExtra(md, "Kitchen roll");
  md = md.replace("## Running low", "- [ ] Napkins\n\n## Running low");
  assert.equal(renderShopping("2027-01-04", one, pantry, renderShopping("2027-01-04", one, pantry, md)), renderShopping("2027-01-04", one, pantry, md));

  const more = renderShopping("2027-01-04", buildShopping([recipe("A", "2 onions"), recipe("B", "1 onion")], pantry), pantry, md);
  const by = Object.fromEntries(parseShopping(more).map((l) => [l.name, l]));
  assert.equal(by["Onions"]!.checked, false, "needs more than was bought");
  assert.equal(by["Leek"]!.checked, true, "bought but no longer planned is kept");
  assert.equal(by["Kitchen roll"]!.section, "extras");
  assert.equal(by["Napkins"]!.section, "extras");
  assert.equal(parseShopping(removeLines(more, [by["Leek"]!])).length, parseShopping(more).length - 1);
});

test("frontmatter: properties are added without disturbing existing ones", () => {
  const { front, body } = splitFrontmatter("---\ntags:\n  - food\nkitchen: pantry\n---\n# Pantry\n---\nmore\n");
  assert.equal(body, "# Pantry\n---\nmore\n");
  assert.equal(addProperties(front, { kitchen: "pantry" }), front);
  assert.equal(addProperties(front, { week: "2027-01-04" }), "---\ntags:\n  - food\nkitchen: pantry\nweek: 2027-01-04\n---\n");
  assert.equal(addProperties("", { kitchen: "plan" }), "---\nkitchen: plan\n---\n");
  assert.deepEqual(splitFrontmatter("# Plan\n"), { front: "", body: "# Plan\n" });
  assert.equal(addProperties(splitFrontmatter("---\n---\nx").front, { a: "b" }), "---\na: b\n---\n");
});

test("shopping: a tick survives a dinner being removed and planned again", () => {
  const pantry = parsePantry(PANTRY);
  const week = "2027-01-04";
  const full = buildShopping([recipe("A", "2 leeks")], pantry);
  let md = renderShopping(week, full, pantry);
  md = setChecked(md, parseShopping(md).find((l) => l.name === "Leeks")!, true);
  const without = renderShopping(week, buildShopping([], pantry), pantry, md);
  assert.equal(parseShopping(without).find((l) => l.name === "Leeks")!.section, "extras");
  assert.equal(renderShopping(week, full, pantry, without), md);
});

test("matching by name is strict", () => {
  const pantry = parsePantry("## Plenty\n- Garlic\n- Sesame oil\n- Pasta\n- Tomatoes\n- Beef\n- Coconut\n- Onions\n");
  const status = (l: string) => statusOf(pantry, parseIngredient(l)).status;
  for (const l of ["2 tbsp minced garlic", "garlic powder", "1 tbsp toasted sesame oil", "300 g fresh pasta", "1 tin tomatoes", "500 g minced beef", "50 g grated coconut", "4 spring onions"]) {
    assert.equal(status(l), "shop", l);
  }
  for (const l of ["2 large onions, finely chopped", "3 cloves garlic", "4 garlic cloves, minced", "1 kg beef"]) assert.equal(status(l), "pantry", l);
});

test("a recipe remembers its own pantry matches", () => {
  const pantry = parsePantry("## Plenty\n- Garlic\n- Shallots\n\n## Low\n- Onions\n");
  const minced = parseIngredient("2 tbsp minced garlic");
  const saved = setMatch(undefined, minced, "Garlic");
  assert.deepEqual(saved, ["minced garlic = Garlic"]);
  const status = (line: string, matches: unknown) => statusOf(pantry, applyMatches([parseIngredient(line)], matches)[0]!);
  assert.equal(status("1 tsp minced garlic", saved).item!.name, "Garlic");
  assert.equal(status("1 tsp minced garlic", undefined).status, "shop", "other recipes are unaffected");
  assert.equal(status("2 onions", setMatch(saved, parseIngredient("onions"), "Shallots")).item!.name, "Shallots", "beats matching by name");
  assert.equal(status("2 onions", ["onions = Leeks"]).item!.name, "Onions", "falls back when the item is gone");
  assert.deepEqual(setMatch(saved, minced, null), []);
  assert.equal(setMatch(saved, minced, "Shallots").length, 1);
  const [line] = buildShopping([{ link: "A", ingredients: applyMatches([minced], ["minced garlic = Onions"]) }], pantry);
  assert.equal(line!.name, "Onions");
});
