import { weekday } from "./dates.ts";
import { stripMarkdown, toNumber } from "./ingredients.ts";

export interface Meal {
  date: string;
  /** Link target of the recipe, or null for a plain-text entry such as "Leftovers". */
  link: string | null;
  title: string;
  cooked: boolean;
  /** How much of the recipe to make; written after the link as "×1.5". */
  scale: number;
  /** Position in the note; `source` guards against the note having changed since it was read. */
  line: number;
  source: string;
}

export const EMPTY_PLAN = "# Meal plan\n";

const dateHeading = (line: string) => /^#{1,6}\s+(\d{4}-\d{2}-\d{2})\b/.exec(line)?.[1];
const SCALE = /(\]\])\s*[×x]\s*(\d[\d./]*)/;
const isHeading = (line: string) => /^#{1,6}\s/.test(line);

export function parsePlan(markdown: string): Meal[] {
  const meals: Meal[] = [];
  let date: string | undefined;
  markdown.split("\n").forEach((source, line) => {
    if (isHeading(source)) date = dateHeading(source);
    const m = /^\s*[-*+]\s+(?:\[(.)\]\s+)?(\S.*)$/.exec(source);
    if (!m || !date) return;
    const link = /\[\[([^\]|#]+)/.exec(m[2]!)?.[1]?.trim() ?? null;
    const title = link ? link.split("/").pop()! : stripMarkdown(m[2]!);
    meals.push({ date, link, title, cooked: /x/i.test(m[1] ?? ""), scale: scaleOf(source), line, source });
  });
  return meals;
}

function scaleOf(source: string): number {
  const n = toNumber(SCALE.exec(source)?.[2] ?? "1");
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function addMeal(markdown: string, date: string, link: string): string {
  const lines = markdown.trimEnd().split("\n");
  const entry = `- [ ] [[${link}]]`;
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

export function setCooked(markdown: string, meal: Meal, cooked: boolean): string {
  const box = `[${cooked ? "x" : " "}]`;
  return editMeal(markdown, meal, (l) => [l.replace(/^(\s*[-*+]\s+)(?:\[.\]\s+)?/, (_, bullet: string) => `${bullet}${box} `)]);
}

export function setScale(markdown: string, meal: Meal, scale: number): string {
  const n = Math.round(scale * 10_000) / 10_000;
  return editMeal(markdown, meal, (l) => [l.replace(SCALE, "$1").replace("]]", n === 1 ? "]]" : `]] ×${n}`)]);
}
