import { weekday } from "./dates.ts";
import { type Ingredient, nameKey, stripMarkdown, toNumber } from "./ingredients.ts";

/**
 * - `recipe`: `- [ ] [[Curry]]`
 * - `ingredient`: `- [ ] 2 salmon fillets`, something to buy or use without a recipe
 * - `note`: `- Eating out`, any bullet without a checkbox
 */
export type EntryKind = "recipe" | "ingredient" | "note";

export interface Meal {
  kind: EntryKind;
  date: string;
  /** Link target of the recipe. Null for ingredients and notes. */
  link: string | null;
  title: string;
  /** Everything after the bullet and checkbox. */
  text: string;
  /** A bare `- [[Curry]]`, typed by hand. It could also be a note that is only a link. */
  bare: boolean;
  cooked: boolean;
  /** How much of the recipe to make; written after the link as "×1.5". */
  scale: number;
  /** Names of ingredients not to buy for this meal; written at the end as "(not buying: naan, rice)". */
  notBuying: string[];
  /** Position in the note; `source` guards against the note having changed since it was read. */
  line: number;
  source: string;
}

export const EMPTY_PLAN = "# Meal plan\n";

const dateHeading = (line: string) => /^#{1,6}\s+(\d{4}-\d{2}-\d{2})\b/.exec(line)?.[1];
const SCALE = /(\]\])\s*[×x]\s*(\d[\d./]*)/;
const ONLY_LINK = /^\[\[[^\]]+\]\](?:\s*[×x]\s*\d[\d./]*)?$/;
const NOT_BUYING = /\s*\(not buying:([^)]*)\)\s*$/i;
const isHeading = (line: string) => /^#{1,6}\s/.test(line);

export function parsePlan(markdown: string): Meal[] {
  const meals: Meal[] = [];
  let date: string | undefined;
  markdown.split("\n").forEach((source, line) => {
    if (isHeading(source)) date = dateHeading(source);
    const m = /^\s*[-*+]\s+(?:\[(.)\]\s+)?(\S.*)$/.exec(source);
    if (!m || !date) return;
    // Notes are free text, so only entries that can have ingredients are checked for the suffix.
    const full = m[2]!.trim();
    const isEntry = m[1] !== undefined || ONLY_LINK.test(full.replace(NOT_BUYING, ""));
    const text = isEntry ? full.replace(NOT_BUYING, "") : full;
    const notBuying = (isEntry && NOT_BUYING.exec(full)?.[1]?.split(",").map((n) => n.trim()).filter(Boolean)) || [];
    const bare = m[1] === undefined;
    const isRecipe = bare ? ONLY_LINK.test(text) : text.includes("[[");
    const link = isRecipe ? /\[\[([^\]|#]+)/.exec(text)?.[1]?.trim() ?? null : null;
    const kind = link ? "recipe" : bare ? "note" : "ingredient";
    const title = link ? link.split("/").pop()! : stripMarkdown(text);
    meals.push({ kind, date, link, title, text, bare, cooked: /x/i.test(m[1] ?? ""), scale: scaleOf(source), notBuying, line, source });
  });
  return meals;
}

function scaleOf(source: string): number {
  const n = toNumber(SCALE.exec(source)?.[2] ?? "1");
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function addMeal(markdown: string, date: string, link: string): string {
  return addEntry(markdown, date, `- [ ] [[${link}]]`);
}

const BULLET = /^\s*(?:[-*+]\s+)?(?:\[.\]\s*)?/;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** A note must not start like a checkbox, or it would be read as an ingredient. */
const noteText = (text: string) => oneLine(text).replace(BULLET, "");

export function addNote(markdown: string, date: string, text: string): string {
  const note = noteText(text);
  return note ? addEntry(markdown, date, `- ${note}`) : markdown;
}

/** Change a note's text. Clearing it removes the note. */
export function editNote(markdown: string, note: Meal, text: string): string {
  const clean = noteText(text);
  return editMeal(markdown, note, (l) => (clean ? [`${/^\s*[-*+]\s+/.exec(l)![0]}${clean}`] : []));
}

/** Set a day's separate ingredients, one per line of `text`. Lines that stay the same keep their place and tick. */
export function setIngredients(markdown: string, date: string, text: string): string {
  const wanted = text.split("\n").map((l) => oneLine(stripMarkdown(l.replace(BULLET, "")).replace(/[[\]]/g, ""))).filter(Boolean);
  const drop = parsePlan(markdown).filter((m) => {
    if (m.kind !== "ingredient" || m.date !== date) return false;
    const at = wanted.indexOf(m.title);
    if (at >= 0) wanted.splice(at, 1);
    return at < 0;
  });
  return wanted.reduce((t, line) => addEntry(t, date, `- [ ] ${line}`), removeMeals(markdown, drop));
}

function addEntry(markdown: string, date: string, entry: string): string {
  const lines = markdown.trimEnd().split("\n");
  const start = lines.findIndex((l) => dateHeading(l) === date);
  if (start >= 0) {
    let end = lines.findIndex((l, i) => i > start && isHeading(l));
    if (end < 0) end = lines.length;
    while (end > start + 1 && !lines[end - 1]!.trim()) end--;
    lines.splice(end, 0, ...(end === start + 1 ? ["", entry] : [entry]));
  } else {
    const section = [`## ${date} ${weekday(date)}`, "", entry];
    const next = lines.findIndex((l) => (dateHeading(l) ?? "") > date);
    if (next < 0) lines.push("", ...section);
    else lines.splice(next, 0, ...section, "");
  }
  return `${lines.join("\n")}\n`;
}

function editMeal(markdown: string, meal: Meal, edit: (line: string) => string[]): string {
  const lines = markdown.split("\n");
  if (lines[meal.line] !== meal.source) throw new Error("The meal plan just changed. Please try again.");
  lines.splice(meal.line, 1, ...edit(meal.source));
  return lines.join("\n");
}

export function removeMeal(markdown: string, meal: Meal): string {
  return editMeal(markdown, meal, () => []);
}

export function removeMeals(markdown: string, meals: Meal[]): string {
  // From the bottom up, so that the remaining line numbers stay right.
  return [...meals].sort((a, b) => b.line - a.line).reduce(removeMeal, markdown);
}

export function setCooked(markdown: string, meal: Meal, cooked: boolean): string {
  const box = `[${cooked ? "x" : " "}]`;
  return editMeal(markdown, meal, (l) => [l.replace(/^(\s*[-*+]\s+)(?:\[.\]\s+)?/, (_, bullet: string) => `${bullet}${box} `)]);
}

export function setScale(markdown: string, meal: Meal, scale: number): string {
  const n = Math.round(scale * 10_000) / 10_000;
  return editMeal(markdown, meal, (l) => [l.replace(SCALE, "$1").replace("]]", n === 1 ? "]]" : `]] ×${n}`)]);
}

export function isNotBuying(meal: Meal, ingredient: Pick<Ingredient, "key">): boolean {
  return meal.notBuying.some((n) => nameKey(n) === ingredient.key);
}

/** Leave an ingredient off the shopping list for this meal only, or put it back. */
export function setNotBuying(markdown: string, meal: Meal, ingredient: Pick<Ingredient, "name" | "key">, notBuying: boolean): string {
  const names = meal.notBuying.filter((n) => nameKey(n) !== ingredient.key);
  if (notBuying) names.push(oneLine(ingredient.name.replace(/[(),[\]]/g, " ")));
  return editMeal(markdown, meal, (l) => [l.replace(NOT_BUYING, "").trimEnd() + (names.length ? ` (not buying: ${names.join(", ")})` : "")]);
}
