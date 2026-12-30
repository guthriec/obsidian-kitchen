// Resets the test vault's plan, pantry and shopping lists, leaving its recipes alone. Plans dinners relative to today so the demo never goes stale.
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { addDays, startOfWeek, toIso } from "../src/core/dates.ts";
import { addMeal, EMPTY_PLAN, parsePlan, setCooked } from "../src/core/plan.ts";

const dir = new URL("../test-vault/Kitchen/", import.meta.url);
const thisWeek = startOfWeek(toIso(new Date()), 1);
const next = addDays(thisWeek, 7);

let plan = addMeal(EMPTY_PLAN, thisWeek, "Spaghetti Bolognese");
plan = setCooked(plan, parsePlan(plan)[0]!, true);
for (const [day, recipe] of [
  [0, "Chickpea Curry"], [0, "Garlic Naan"], [1, "Lemon Roast Chicken"], [3, "Vegetable Fried Rice"], [4, "Black Bean Tacos"], [6, "Spaghetti Bolognese"],
] as const) plan = addMeal(plan, addDays(next, day), recipe);

const pantry = `---
kitchen: pantry
---
# Pantry

Edit this note directly or use the Pantry tab. Move an item between headings to change its level.

## Plenty

- Rice (aka basmati rice)
- Spaghetti
- Olive oil
- Vegetable oil
- Salt
- Black pepper
- Ground cumin
- Dried oregano
- Plain flour

## Low

- Garlic
- Soy sauce
- Curry powder

## Out

- Eggs
- Tinned chickpeas
`;

for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
  const path = `${entry.parentPath}/${entry.name}`;
  if (entry.name.endsWith(".md") && /^---\n(?:.*\n)*?kitchen: shopping\n/.test(readFileSync(path, "utf8"))) rmSync(path);
}
writeFileSync(new URL("Meal Plan.md", dir), `---\nkitchen: plan\n---\n${plan}`);
writeFileSync(new URL("Pantry.md", dir), pantry);
console.log(`Test vault reset. Dinners planned for the week of ${next}.`);
