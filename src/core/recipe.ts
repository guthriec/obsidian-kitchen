import { type Ingredient, nameKey, parseIngredient, parseIngredientLine } from "./ingredients.ts";

export interface RecipeDraft {
  servings: string;
  source: string;
  ingredients: string;
  method: string;
}

/** Read the list under the "Ingredients" heading. Returns null if the note has no such heading. */
export function parseRecipe(markdown: string): Ingredient[] | null {
  let level = 0;
  const found: Ingredient[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const depth = heading[1]!.length;
      if (level && depth <= level) break; // Deeper headings ("For the sauce") stay part of the list.
      if (!level && /^\W*ingredients?\b/i.test(heading[2]!)) level = depth;
      continue;
    }
    if (!level) continue;
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?(.+)$/.exec(line);
    if (item) found.push(...parseIngredientLine(item[1]!));
  }
  return level ? found : null;
}

const lines = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export function renderRecipe(d: RecipeDraft): string {
  const front = [
    d.servings.trim() && `servings: ${JSON.stringify(d.servings.trim()).replace(/^"(\d+)"$/, "$1")}`,
    d.source.trim() && `source: ${JSON.stringify(d.source.trim())}`,
  ].filter(Boolean);
  const ingredients = lines(d.ingredients).map((l) => `- ${l.replace(/^[-*+•]\s+/, "")}`);
  const method = lines(d.method).map((l, i) => `${i + 1}. ${l.replace(/^(?:[-*+•]|\d+[.)])\s+/, "")}`);
  return [
    ...(front.length ? ["---", ...front, "---", ""] : []),
    "## Ingredients", "", ...ingredients, "", "## Method", "", ...method, "",
  ].join("\n");
}

/**
 * Pantry matches the user made for one recipe, kept in its MATCHES property as a list of
 * "ingredient = pantry item". They're stored by name, so they survive changes to amounts and order.
 */
export const MATCHES = "pantry-matches";

function splitMatch(entry: unknown): { ingredient: string; item: string } | null {
  const m = /^(.+?)\s+=\s+(.+)$/.exec(String(entry));
  return m && { ingredient: nameKey(m[1]!), item: m[2]!.trim() };
}

const entries = (property: unknown): unknown[] => (Array.isArray(property) ? property : property ? [property] : []);

export function applyMatches(ingredients: Ingredient[], property: unknown): Ingredient[] {
  const matches = new Map(entries(property).map(splitMatch).filter((m) => m !== null).map((m) => [m.ingredient, m.item]));
  return ingredients.map((i) => {
    const item = matches.get(i.key);
    return item ? { ...i, match: parseIngredient(item).key } : i;
  });
}

/** The property's new value after matching an ingredient to a pantry item, or forgetting its match (null). */
export function setMatch(property: unknown, ingredient: Pick<Ingredient, "name" | "key">, item: string | null): string[] {
  const kept = entries(property).filter((e) => splitMatch(e)?.ingredient !== ingredient.key).map(String);
  return item ? [...kept, `${ingredient.name} = ${item}`] : kept;
}
