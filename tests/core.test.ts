import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, startOfWeek, weekDates, weekToShow } from "../src/core/dates.ts";
import { addProperties, splitFrontmatter } from "../src/core/frontmatter.ts";
import { covers, nameKey, parseIngredient, parseIngredientLine, scaleIngredient, totalAmount } from "../src/core/ingredients.ts";
import { addAlias, editItem, EMPTY_PANTRY, findItem, matchTo, pantryName, parsePantry, removeAlias, removeItem, setLevel, statusOf, takeOut } from "../src/core/pantry.ts";
import { addMeal, addNote, editNote, setIngredients, EMPTY_PLAN, parsePlan, removeMeal, setCooked, setScale, isNotBuying, setNotBuying } from "../src/core/plan.ts";
import { parseRecipe, parseServings, renderRecipe } from "../src/core/recipe.ts";
import { addExtra, boughtKeys, buildShopping, parseShopping, removeLines, renderShopping, setChecked } from "../src/core/shopping.ts";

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
  ["1 tin chopped tomatoes", 1, "can", "canned chopped tomato"],
  ["400g tin chopped tomatoes", 1, "can", "canned chopped tomato"],
  ["2 x 400g tins chopped tomatoes", 2, "can", "canned chopped tomato"],
  ["1 (400g) can chickpeas", 1, "can", "canned chickpea"],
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
  md = md.replace("## Extras", "- [ ] Napkins\n\n## Extras");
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

test("matches apply to every recipe and can be moved or forgotten", () => {
  const start = "## Plenty\n\n- Garlic\n- Shallots\n";
  const nameFor = (md: string, l: string) => statusOf(parsePantry(md), parseIngredient(l)).item?.name;
  const one = addAlias(start, "garlic", "minced garlic");
  assert.match(one, /- Garlic \(aka minced garlic\)\n/);
  assert.equal(nameFor(one, "2 tbsp minced garlic"), "Garlic");
  const two = addAlias(one, "garlic", "skinless, boneless bulbs");
  assert.equal(nameFor(two, "skinless, boneless bulbs"), "Garlic");
  const moved = addAlias(two, "shallot", "minced garlic");
  assert.equal(nameFor(moved, "minced garlic"), "Shallots");
  assert.match(moved, /- Garlic \(aka skinless boneless bulbs\)\n/);
  assert.equal(removeAlias(removeAlias(moved, "Minced garlic"), "skinless boneless bulbs"), start);
  assert.equal(addAlias(start, "garlic", "Garlic"), start);
  assert.equal(nameFor(setLevel(one, "Garlic", "out"), "minced garlic"), "Garlic", "matches survive level changes");
});

test("shopping: a tick carries over when its item is matched to the pantry", () => {
  const before = parsePantry("## Low\n- Garlic\n");
  const after = parsePantry("## Low\n- Garlic (aka minced garlic)\n");
  const plan = [recipe("A", "2 tbsp minced garlic")];
  let md = renderShopping("2027-01-04", buildShopping(plan, before), before);
  md = setChecked(md, parseShopping(md).find((l) => l.name === "Minced garlic")!, true);
  const lines = parseShopping(renderShopping("2027-01-04", buildShopping(plan, after), after, md));
  assert.deepEqual(lines.map((l) => [l.name, l.checked]), [["Garlic", true]]);
});

test("pantry: items are saved under the stripped name shown in the preview", () => {
  assert.equal(pantryName("2 large onions, finely diced"), "Onions");
  assert.equal(pantryName("400g tin chickpeas"), "Canned chickpeas");
  assert.match(setLevel(EMPTY_PANTRY, "2 large onions, finely diced", "plenty"), /## Plenty\n\n- Onions\n/);
});

for (const [line, factor, want] of [
  ["2 onions, finely chopped", 1.5, "3 onions, finely chopped"],
  ["400g spaghetti", 2, "800g spaghetti"],
  ["1½ cups flour", 2, "3 cups flour"],
  ["1 tin chopped tomatoes", 2, "2 tins chopped tomatoes"],
  ["2 cans beans", 0.5, "1 can beans"],
  ["1 bunch coriander", 3, "3 bunches coriander"],
  ["2-3 cloves garlic", 2, "4-6 cloves garlic"],
  ["2 x 400g tins chickpeas, drained", 1.5, "3 x 400g tins chickpeas, drained"],
  ["400g tin chopped tomatoes", 2, "2 x 400g tin chopped tomatoes"],
  ["2 (14-ounce) cans chickpeas", 2, "4 (14-ounce) cans chickpeas"],
  ["1 whole chicken (about 1.6 kg)", 0.5, "½ whole chicken (about 1.6 kg)"],
  ["half a lemon", 2, "1 lemon"],
  ["Salt to taste", 3, "Salt to taste"],
] as const) {
  test(`scales "${line}" by ${factor}`, () => {
    const before = parseIngredient(line);
    const after = scaleIngredient(before, factor);
    assert.equal(after.raw, want);
    assert.equal(after.key, before.key);
    if (before.qty !== null) assert.equal(after.qty, before.qty * factor);
  });
}

test("plan: scale is written after the link and read back", () => {
  let md = addMeal(EMPTY_PLAN, "2027-01-04", "Chilli");
  const set = (n: number) => { md = setScale(md, parsePlan(md)[0]!, n); return parsePlan(md)[0]!; };
  assert.equal(parsePlan(md)[0]!.scale, 1);
  assert.equal(set(1.5).scale, 1.5);
  assert.match(md, /- \[ \] \[\[Chilli\]\] ×1\.5\n/);
  assert.equal(set(7 / 6).scale, 1.1667);
  assert.equal(setCooked(md, parsePlan(md)[0]!, true).includes("[x] [[Chilli]] ×1.1667"), true);
  set(1);
  assert.match(md, /\[\[Chilli\]\]\n/);
  assert.equal(parsePlan("## 2027-01-04\n- [[Chilli]] x 1/2")[0]!.scale, 0.5);
  assert.equal(parsePlan("## 2027-01-04\n- [[Chilli]] x0")[0]!.scale, 1);
});

test("servings are read from numbers and text", () => {
  assert.deepEqual([4, "6", "4 servings", "Serves 4-6", "", undefined, 0].map(parseServings), [4, 6, 4, 4, null, null, null]);
});

test("shopping: a list survives its plan, pantry or a recipe going missing for a while", () => {
  const curry = { link: "Curry", ingredients: ["200 g rice", "2 carrots", "1 onion"].flatMap(parseIngredientLine) };
  const soup = { link: "Soup", ingredients: ["3 carrots", "500 ml stock", "1 leek"].flatMap(parseIngredientLine) };
  const full = "# Pantry\n\n## Low\n\n- Stock\n- Flour\n\n## Out\n\n- Onions (aka onion)\n";
  const known = new Set(parsePantry(full).map((i) => i.key));
  const update = (planned: typeof curry[], text: string, md?: string) => {
    const pantry = parsePantry(text);
    return renderShopping("2027-01-04", buildShopping(planned, pantry), pantry, md, known);
  };
  const ticked = addExtra(update([curry, soup], full), "Candles").replace(/- \[ \](?! Candles)/g, "- [x]");
  const list = update([curry, soup], full, ticked);
  for (const [planned, pantry] of [[[], full], [[curry, soup], ""], [[], ""], [[curry], full], [[soup], full]] as const) {
    assert.equal(update([curry, soup], full, update([...planned], pantry, list)), list);
  }
});

test("shopping: says cans, and still understands lists and skips that say tins", () => {
  const sauce = parseIngredientLine("3 (8 oz) cans tomato sauce");
  const planned = [{ link: "Chili", ingredients: sauce }];
  const old = "# Shopping for the week of 2027-01-04\n\n## To buy\n\n- [x] Tinned tomato sauce · 3 tins · [[Chili]]\n\n## Extras\n";
  const lines = parseShopping(renderShopping("2027-01-04", buildShopping(planned, []), [], old));
  assert.deepEqual(lines.map((l) => [l.name, l.checked]), [["Canned tomato sauce", true]]);
  assert.match(renderShopping("2027-01-04", buildShopping(planned, []), []), /- \[ \] Canned tomato sauce · 3 cans · \[\[Chili\]\]/);
  const [meal] = parsePlan("## 2027-01-04\n\n- [ ] [[Chili]] (not buying: tinned tomato sauce)\n");
  assert.equal(isNotBuying(meal!, sauce[0]!), true);
  assert.equal(statusOf(parsePantry("## Plenty\n\n- Tinned tomato sauce\n"), sauce[0]!).status, "pantry");
});

test("shopping: scaling down keeps a tick, scaling up clears it", () => {
  assert.equal(covers("1⅓ kg + 1 can", "900 g"), true);
  assert.equal(covers("900 g", "1 kg"), false);
  assert.equal(covers("2 tins", "2 tins + 100 g"), false);
  const ings = ["2 leeks", "1 kg flour"].map(parseIngredient);
  const at = (f: number) => buildShopping([{ link: "A", ingredients: ings.map((i) => scaleIngredient(i, f)) }], []);
  let md = renderShopping("2027-01-04", at(1), []);
  for (const l of parseShopping(md)) md = setChecked(md, l, true);
  const ticks = (f: number) => parseShopping(renderShopping("2027-01-04", at(f), [], md)).map((l) => l.checked);
  assert.deepEqual(ticks(0.5), [true, true]);
  assert.deepEqual(ticks(1.5), [false, false]);
});

test("pantry: an item's name and other names can be edited", () => {
  const md = "Notes\n\n## Plenty\n\n- Rice (aka basmati rice)\n- Garlic (aka minced garlic)\n";
  assert.match(editItem(md, "rice", "White rice", ["rice", " basmati rice ", "", "Basmati Rice"]), /^Notes\n\n## Plenty\n\n- White rice \(aka rice, Basmati Rice\)\n- Garlic/);
  assert.match(editItem(md, "rice", "Rice", []), /- Rice\n/);
  assert.match(editItem(md, "rice", "Rice", ["minced garlic"]), /- Rice \(aka minced garlic\)\n- Garlic\n/);
  assert.throws(() => editItem(md, "rice", "Garlic", []), /already its own/);
  assert.throws(() => editItem(md, "rice", "Rice", ["garlic"]), /already its own/);
  assert.throws(() => editItem(md, "rice", " ", []), /Give the item a name/);
});

test("plan: notes and separate ingredients sit alongside recipes", () => {
  const day = "2027-01-04";
  const show = (t: string) => parsePlan(t).map((e) => [e.kind, e.title, e.cooked]);
  let md = addNote(addMeal(EMPTY_PLAN, day, "Curry"), day, "  Mum visiting,\nsee [[Party plan]] ");
  md = setIngredients(md, day, "- 2 salmon fillets\n\n1 bag salad\n");
  assert.match(md, /- \[ \] \[\[Curry\]\]\n- Mum visiting, see \[\[Party plan\]\]\n- \[ \] 2 salmon fillets\n- \[ \] 1 bag salad\n/);
  assert.deepEqual(parsePlan(md).map((e) => e.kind), ["recipe", "note", "ingredient", "ingredient"]);
  assert.equal(parsePlan(md)[1]!.link, null);

  md = setCooked(md, parsePlan(md)[2]!, true);
  md = setIngredients(md, day, "2 salmon fillets\n1 lemon");
  assert.deepEqual(show(md).slice(2), [["ingredient", "2 salmon fillets", true], ["ingredient", "1 lemon", false]]);
  assert.equal(setIngredients(md, "2027-01-05", ""), md, "other days are left alone");
  assert.deepEqual(show(setIngredients(md, day, "")).map(([kind]) => kind), ["recipe", "note"]);

  assert.equal(parsePlan(editNote(md, parsePlan(md)[1]!, "[ ] Eating out"))[1]!.kind, "note");
  assert.deepEqual(show(editNote(md, parsePlan(md)[1]!, "Eating out"))[1], ["note", "Eating out", false]);
  assert.equal(parsePlan(editNote(md, parsePlan(md)[1]!, " ")).length, 3);
  assert.deepEqual(
    parsePlan(`## ${day}\n- [[Curry]] ×2\n- [[Curry]] leftovers\n- [ ] [[Curry]] with rice`).map((e) => [e.kind, e.bare]),
    [["recipe", true], ["note", true], ["recipe", false]],
  );
});

test("the week last viewed is shown again until it is over", () => {
  const [last, now, next] = ["2026-12-28", "2027-01-04", "2027-01-11"];
  assert.equal(weekToShow(null, now), now);
  assert.equal(weekToShow({ week: next, current: now }, now), next);
  assert.equal(weekToShow({ week: last, current: now }, now), last, "looking back on purpose");
  assert.equal(weekToShow({ week: last, current: last }, now), now, "it was current, and has ended");
  assert.equal(weekToShow({ week: next, current: last }, now), next, "planned ahead");
});

test("pantry: duplicate items can be combined", () => {
  const md = "## Plenty\n\n- Spring onions\n\n## Low\n\n- Scallions (aka green onions)\n- Garlic\n";
  const both = editItem(md, "spring onion", "Spring onions", ["Scallions", "green onions"], ["scallion"]);
  assert.equal(both, "## Plenty\n\n- Spring onions (aka Scallions, green onions)\n\n## Low\n\n- Garlic\n");
  assert.equal(statusOf(parsePantry(both), parseIngredient("4 scallions")).item?.name, "Spring onions");
  assert.match(editItem(md, "spring onion", "Scallions", ["Spring onions"], ["scallion"]), /^## Plenty\n\n- Scallions \(aka Spring onions\)\n\n## Low\n\n- Garlic\n$/);
  assert.equal(parsePantry(editItem(md, "spring onion", "Spring onions", [], ["scallion"])).length, 3, "taken off the list again before saving");
  assert.throws(() => editItem(md, "spring onion", "Spring onions", ["Scallions", "Garlic"], ["scallion"]), /Garlic is already its own/);
});

test("shopping: extras come before the pantry restock, split into out and low", () => {
  const pantry = parsePantry("## Low\n- Garlic\n## Out\n- Eggs\n- Honey\n");
  const planned = buildShopping([recipe("Omelette", "3 eggs", "1 clove garlic")], pantry);
  const update = (md: string, items = pantry, known: string[] = []) => renderShopping("2027-01-04", buildShopping([recipe("Omelette", "3 eggs", "1 clove garlic")], items), items, md, new Set(known));
  const md = addExtra(renderShopping("2027-01-04", planned, pantry), "Napkins");
  assert.equal(md.slice(md.indexOf("## To buy")), `## To buy

- [ ] Eggs · 3 · [[Omelette]]

## Extras

- [ ] Napkins

## Pantry restock

### Out

- [ ] Honey

### Low

- [ ] Garlic · 1 clove · [[Omelette]]
`);
  assert.equal(update(md), md, "stable");

  const old = "# Shopping for the week of 2027-01-04\n\n## To buy\n\n## Running low\n\n- [x] Garlic · 1 clove · [[Omelette]]\n\n## Extras\n\n- [ ] Napkins\n\n## Party\n\nBalloons\n";
  const converted = update(old);
  assert.doesNotMatch(converted, /Running low/);
  assert.match(converted, /## Extras\n\n- \[ \] Napkins\n\n## Party\n\nBalloons\n\n## Pantry restock\n/);
  assert.match(converted, /- \[x\] Garlic/);
  assert.equal(update(converted), converted);

  const typed = parseShopping(update(`${md}- [ ] Batteries\n`)).find((l) => l.name === "Batteries");
  assert.equal(typed?.section, "extras", "typed at the end of the note");
  const without = pantry.filter((i) => i.name !== "Honey");
  assert.doesNotMatch(update(md, without, ["honey"]), /Honey/, "removed from the pantry");
});

test("plan: an ingredient can be left off the shopping list for one meal", () => {
  const start = "## 2027-01-04 Monday\n\n- [ ] [[Curry]] ×2\n- [ ] 2 naan, warmed\n- Party (not buying: cake)\n\n## 2027-01-05 Tuesday\n\n- [[Curry]]\n";
  const naan = parseIngredient("2 large naan, warmed");
  const rice = parseIngredient("300 g basmati rice (rinsed)");
  let md = setNotBuying(start, parsePlan(start)[0]!, naan, true);
  md = setNotBuying(md, parsePlan(md)[0]!, rice, true);
  assert.match(md, /- \[ \] \[\[Curry\]\] ×2 \(not buying: .*naan, basmati rice\)\n/);
  const [monday, loose, note, tuesday] = parsePlan(md);
  assert.ok(isNotBuying(monday!, naan) && isNotBuying(monday!, rice));
  assert.equal(monday!.scale, 2);
  assert.ok(!isNotBuying(tuesday!, naan), "only that meal");
  assert.equal(note!.title, "Party (not buying: cake)", "notes are left alone");

  // It stays with the meal through other changes.
  md = setScale(md, monday!, 3);
  md = setCooked(md, parsePlan(md)[0]!, true);
  assert.ok(isNotBuying(parsePlan(md)[0]!, rice) && parsePlan(md)[0]!.scale === 3 && parsePlan(md)[0]!.cooked);
  assert.ok(isNotBuying(parsePlan(setNotBuying(md, tuesday!, naan, true)).at(-1)!, naan), "a bare link");
  assert.equal(parsePlan(setNotBuying(md, tuesday!, naan, true)).at(-1)!.kind, "recipe");

  // A separate ingredient keeps its own text, so editing the day's list doesn't lose the mark.
  const skipped = setNotBuying(start, loose!, naan, true);
  const entry = parsePlan(skipped)[1]!;
  assert.equal(entry.title, "2 naan, warmed");
  assert.ok(isNotBuying(entry, naan));
  assert.ok(isNotBuying(parsePlan(setIngredients(skipped, "2027-01-04", "2 naan, warmed\nmilk"))[1]!, naan));
  assert.equal(setNotBuying(skipped, entry, naan, false), start, "undone");
});

test("shopping: separate ingredients show their days", () => {
  const forDay = (day: string, line: string) => ({ link: `Meal Plan|${day}`, ingredients: [parseIngredient(line)] });
  const planned = [recipe("Omelette", "3 eggs"), forDay("Monday", "2 salmon fillets"), forDay("Monday", "2 eggs"), forDay("Friday", "1 salmon fillet")];
  const update = (md: string) => renderShopping("2027-01-04", buildShopping(planned, []), [], md);
  // Lists written up to version 0.1.8 linked to the plan without a day.
  const md = update("## To buy\n\n- [x] Salmon fillets · 3 · [[Meal Plan]]\n\n## Extras\n");
  assert.match(md, /- \[ \] Eggs · 5 · \[\[Omelette\]\], \[\[Meal Plan\|Monday\]\]\n/);
  assert.match(md, /- \[x\] Salmon fillets · 3 · \[\[Meal Plan\|Monday\]\], \[\[Meal Plan\|Friday\]\]\n/);
  assert.deepEqual(parseShopping(md)[1]!.recipes, ["Meal Plan|Monday", "Meal Plan|Friday"]);
  assert.equal(update(md), md, "stable");
});

test("shopping: ticked ingredients the pantry doesn't track count as bought", () => {
  const pantry = parsePantry(PANTRY);
  const bought = (md: string) => [...boughtKeys(parseShopping(md), pantry)];
  const update = (amount: string, md = "") => renderShopping("2027-01-04", buildShopping([recipe("A", amount, "3 eggs", "1 lime")], pantry), pantry, md);
  let md = update("2 large leeks, sliced");
  assert.deepEqual(bought(md), []);
  for (const name of ["Leeks", "Eggs"]) md = setChecked(md, parseShopping(md).find((l) => l.name === name)!, true);
  assert.deepEqual(bought(md), [parseIngredient("2 large leeks, sliced").key], "eggs are in the pantry as Out, so they wait for a restock");
  assert.deepEqual(bought(update("4 leeks", md)), [], "more is needed than was bought");
  assert.deepEqual(bought("## To buy\n\n- [ ] Leeks · 4\n\n## Extras\n\n- [x] Leeks · 1\n"), [], "a tick in Extras isn't the dinner's");
});

test("matches between things outside the pantry are kept without stocking them", () => {
  let md = matchTo(PANTRY, "scallions", "spring onions");
  assert.equal(md, `${PANTRY}\n## Not in pantry\n\n- Spring onions (aka scallions)\n`);
  assert.equal(matchTo(md, "scallions", "Spring onions"), md, "again");
  md = matchTo(md, "green onions", "Scallions");
  assert.match(md, /- Spring onions \(aka scallions, green onions\)\n/, "picking another name finds the same item");
  assert.equal(statusOf(parsePantry(md), parseIngredient("2 scallions")).status, "shop");

  // Matching the shared name itself brings its other names along, also when picking one of them.
  assert.match(matchTo(md, "Spring onions", "Salad onions"), /pantry\n\n- Salad onions \(aka Spring onions, scallions, green onions\)\n+$/);
  assert.match(matchTo(md, "Spring onions", "scallions"), /pantry\n\n- Scallions \(aka Spring onions, green onions\)\n+$/);
  assert.match(matchTo(md, "Spring onions", "Rice"), /- Rice \(aka Spring onions, scallions, green onions\)\n[^]*pantry\n+$/);
  assert.match(matchTo(md, "Spring onions", "Leeks", "out"), /- Eggs\n- Leeks \(aka Spring onions, scallions, green onions\)\n/);

  // Adding it to the pantry under any name keeps the names; without any it isn't worth listing.
  assert.match(setLevel(md, "scallions", "low"), /beans\)\n- Spring onions \(aka scallions, green onions\)\n/);
  assert.doesNotMatch(removeAlias(removeAlias(md, "scallions"), "green onions"), /onion/);
  assert.match(editItem(md, "spring onion", "Spring onions", ["scallions"]), /- Spring onions \(aka scallions\)\n/);
  assert.doesNotMatch(editItem(md, "spring onion", "Spring onions", []), /onion/);
});

test("taking an item out of the pantry keeps its other names", () => {
  const md = "# Pantry\n\n## Plenty\n\n- Rice (aka basmati rice)\n- Salt\n";
  assert.equal(takeOut(md, "salt"), "# Pantry\n\n## Plenty\n\n- Rice (aka basmati rice)\n");
  const out = takeOut(md, "rice");
  assert.equal(out, "# Pantry\n\n## Plenty\n\n- Salt\n\n## Not in pantry\n\n- Rice (aka basmati rice)\n");
  const { status, item } = statusOf(parsePantry(out), parseIngredient("200 g basmati rice"));
  assert.deepEqual([status, item?.name], ["shop", "Rice"]);
  assert.equal(takeOut(out, "missing"), out);

  // A restock line goes away, even though the item is still listed for its names.
  const low = parsePantry(setLevel(md, "rice", "low"));
  const list = renderShopping("2027-01-04", buildShopping([], low), low);
  assert.match(list, /Rice/);
  const after = parsePantry(out);
  assert.doesNotMatch(renderShopping("2027-01-04", buildShopping([], after), after, list, new Set(["rice"])), /Rice/);
});

test("shopping: things matched outside the pantry share a line and a tick", () => {
  const plan = [recipe("A", "2 scallions"), recipe("B", "3 spring onions")];
  const pantry = parsePantry("## Not in pantry\n\n- Spring onions (aka scallions)\n- Coriander (aka cilantro)\n");
  let md = renderShopping("2027-01-04", buildShopping(plan, pantry), pantry);
  assert.deepEqual(parseShopping(md).map((l) => [l.section, l.name, l.amount]), [["buy", "Spring onions", "5"]], "and nothing to restock");
  md = setChecked(md, parseShopping(md)[0]!, true);
  assert.deepEqual([...boughtKeys(parseShopping(md), pantry)], ["spring onion"]);
  assert.equal(renderShopping("2027-01-04", buildShopping(plan, pantry), pantry, md), md, "stable");
});
