import { type Ingredient, parseIngredientLine } from "./ingredients.ts";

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

/** The number in a servings property: 4, "4 servings" or "Serves 4-6" (which counts as 4). */
export function parseServings(property: unknown): number | null {
  const n = Number(/\d+(?:\.\d+)?/.exec(String(property ?? ""))?.[0]);
  return n > 0 ? n : null;
}
