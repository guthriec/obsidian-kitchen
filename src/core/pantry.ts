import { type Ingredient, nameKey, parseIngredient, stripMarkdown } from "./ingredients.ts";

export type Level = "plenty" | "low" | "out";
export const LEVELS: Level[] = ["plenty", "low", "out"];
export const LEVEL_LABEL: Record<Level, string> = { plenty: "Plenty", low: "Low", out: "Out" };

export interface PantryItem {
  name: string;
  key: string;
  level: Level;
  aliases: string[];
}

export const EMPTY_PANTRY = "# Pantry\n\n## Plenty\n\n## Low\n\n## Out\n";

interface PantryLine { index: number; text: string; item: PantryItem }

function parseItem(text: string, level: Level): PantryItem {
  const aka = /\(aka ([^)]*)\)/i.exec(text);
  const name = stripMarkdown(aka ? text.replace(aka[0], "") : text);
  return {
    name,
    key: parseIngredient(name).key,
    level,
    aliases: aka ? aka[1]!.split(",").map((a) => a.trim()).filter(Boolean) : [],
  };
}

function scan(markdown: string) {
  const lines = markdown.split("\n");
  const items: PantryLine[] = [];
  let level: Level | undefined;
  lines.forEach((line, index) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) level = LEVELS.find((l) => heading[1]!.trim().toLowerCase() === l);
    const bullet = /^\s*[-*+]\s+(?:\[.\]\s+)?(.+)$/.exec(line);
    if (bullet && level) items.push({ index, text: bullet[1]!.trim(), item: parseItem(bullet[1]!, level) });
  });
  return { lines, items };
}

export function parsePantry(markdown: string): PantryItem[] {
  return scan(markdown).items.map((l) => l.item);
}

const keysOf = (item: PantryItem) => [item.key, ...item.aliases.map(nameKey)];

export function findItem(pantry: PantryItem[], key: string): PantryItem | undefined {
  return pantry.find((i) => i.key === key) ?? pantry.find((i) => keysOf(i).includes(key));
}

/** "pantry" and "low" can be cooked with what's at home; "shop" can't. */
export type Status = "pantry" | "low" | "shop";

export function statusOf(pantry: PantryItem[], ingredient: Pick<Ingredient, "key">): { status: Status; item?: PantryItem } {
  const item = findItem(pantry, ingredient.key);
  if (!item || item.level === "out") return { status: "shop", item };
  return { status: item.level === "low" ? "low" : "pantry", item };
}

function insert(markdown: string, text: string, level: Level): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^#{1,6}\\s+${level}\\s*$`, "i").test(l));
  if (start < 0) return `${markdown.trimEnd()}\n\n## ${LEVEL_LABEL[level]}\n\n- ${text}\n`;
  let end = lines.findIndex((l, i) => i > start && /^#{1,6}\s/.test(l));
  if (end < 0) end = lines.length;
  while (end > start + 1 && !lines[end - 1]!.trim()) end--;
  const block = [...(end === start + 1 ? [""] : []), `- ${text}`];
  if (lines[end] === undefined || lines[end]!.trim()) block.push("");
  lines.splice(end, 0, ...block);
  return lines.join("\n");
}

/** Remove an item. Only its own line changes, so notes elsewhere in the file survive. */
export function removeItem(markdown: string, key: string): string {
  const { lines, items } = scan(markdown);
  const drop = new Set(items.filter((l) => l.item.key === key).map((l) => l.index));
  return lines.filter((_, i) => !drop.has(i)).join("\n");
}

/** Set an item's level, adding it to the pantry if it isn't there yet. */
export function setLevel(markdown: string, name: string, level: Level): string {
  const { items } = scan(markdown);
  const key = parseIngredient(name).key;
  const found = findItem(items.map((l) => l.item), key);
  if (!found) {
    const clean = name.replace(/\s+/g, " ").trim();
    return insert(markdown, clean.charAt(0).toUpperCase() + clean.slice(1), level);
  }
  if (found.level === level) return markdown;
  const line = items.find((l) => l.item === found)!;
  return insert(removeItem(markdown, found.key), line.text, level);
}

/** Record that a recipe's wording ("garbanzo beans") means this pantry item ("Chickpeas"). */
export function addAlias(markdown: string, key: string, alias: string): string {
  const { lines, items } = scan(markdown);
  const line = items.find((l) => l.item.key === key);
  const clean = alias.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();
  if (!line || !clean || keysOf(line.item).includes(nameKey(clean))) return markdown;
  const aka = `(aka ${[...line.item.aliases, clean].join(", ")})`;
  const old = /\(aka [^)]*\)/i;
  const source = lines[line.index]!;
  lines[line.index] = old.test(source) ? source.replace(old, () => aka) : `${source.trimEnd()} ${aka}`;
  return lines.join("\n");
}
