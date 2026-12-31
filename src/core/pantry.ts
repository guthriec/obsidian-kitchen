import { type Ingredient, nameKey, parseIngredient, stripMarkdown } from "./ingredients.ts";

export type Level = "plenty" | "low" | "out";
export const LEVELS: Level[] = ["plenty", "low", "out"];
export const LEVEL_LABEL: Record<Level, string> = { plenty: "Plenty", low: "Low", out: "Out" };

/** "none" is for things that aren't in the pantry, listed only to keep track of their other names. */
export type Listing = Level | "none";
const HEADING: Record<Listing, string> = { ...LEVEL_LABEL, none: "Not in pantry" };

export interface PantryItem {
  name: string;
  key: string;
  level: Listing;
  aliases: string[];
}

export const EMPTY_PANTRY = "# Pantry\n\n## Plenty\n\n## Low\n\n## Out\n";

interface PantryLine { index: number; text: string; item: PantryItem }

function parseItem(text: string, level: Listing): PantryItem {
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
  let level: Listing | undefined;
  lines.forEach((line, index) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) level = ([...LEVELS, "none"] as const).find((l) => heading[1]!.trim().toLowerCase() === HEADING[l].toLowerCase());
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

export const isTracked = (item: PantryItem | undefined): item is PantryItem & { level: Level } => !!item && item.level !== "none";

/** One key for all the names of the same thing, whether or not it is in the pantry. */
export const sharedKey = (pantry: PantryItem[], key: string) => findItem(pantry, key)?.key ?? key;

/** "pantry" and "low" can be cooked with what's at home; "shop" can't. */
export type Status = "pantry" | "low" | "shop";

export function statusOf(pantry: PantryItem[], ingredient: Pick<Ingredient, "key">): { status: Status; item?: PantryItem } {
  const item = findItem(pantry, ingredient.key);
  if (!isTracked(item) || item.level === "out") return { status: "shop", item };
  return { status: item.level === "low" ? "low" : "pantry", item };
}

function insert(markdown: string, text: string, level: Listing): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^#{1,6}\\s+${HEADING[level]}\\s*$`, "i").test(l));
  if (start < 0) return `${markdown.trimEnd()}\n\n## ${HEADING[level]}\n\n- ${text}\n`;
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

/** How an ingredient is written when added to the pantry: "2 large onions, diced" → "Onions". */
export function pantryName(text: string): string {
  const { name } = parseIngredient(text);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Set an item's level, adding it to the pantry if it isn't there yet. Its other names move with it. */
export function setLevel(markdown: string, name: string, level: Listing): string {
  const { items } = scan(markdown);
  const key = parseIngredient(name).key;
  const found = findItem(items.map((l) => l.item), key);
  if (!found) return insert(markdown, pantryName(name), level);
  if (found.level === level) return markdown;
  const line = items.find((l) => l.item === found)!;
  return insert(removeItem(markdown, found.key), line.text, level);
}

/** Stop keeping an item in the pantry. If it has other names, it stays listed outside the pantry so they still match. */
export function takeOut(markdown: string, key: string): string {
  const item = parsePantry(markdown).find((i) => i.key === key);
  return item?.aliases.length ? setLevel(markdown, item.name, "none") : removeItem(markdown, key);
}

function setAliases(line: string, aliases: string[]): string {
  const bare = line.replace(/\s*\(aka [^)]*\)/i, "").trimEnd();
  return aliases.length ? `${bare} (aka ${aliases.join(", ")})` : bare;
}

/** Something that isn't in the pantry is only worth listing while it has other names. */
function prune(markdown: string): string {
  const { lines, items } = scan(markdown);
  const drop = new Set(items.filter(({ item }) => item.level === "none" && !item.aliases.length).map((l) => l.index));
  return drop.size ? lines.filter((_, i) => !drop.has(i)).join("\n") : markdown;
}

/** Forget that a name means some other item. */
export function removeAlias(markdown: string, alias: string): string {
  return prune(dropAlias(markdown, alias));
}

function dropAlias(markdown: string, alias: string): string {
  const { lines, items } = scan(markdown);
  const key = nameKey(alias);
  for (const { index, item } of items) {
    const kept = item.aliases.filter((a) => nameKey(a) !== key);
    if (kept.length < item.aliases.length) lines[index] = setAliases(lines[index]!, kept);
  }
  return lines.join("\n");
}

const cleanAlias = (alias: string) => alias.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();

/** Remember, for every recipe, that a name ("minced garlic") means this pantry item ("Garlic"). */
export function addAlias(markdown: string, itemKey: string, alias: string): string {
  const clean = cleanAlias(alias);
  const { lines, items } = scan(dropAlias(markdown, clean)); // A name can only mean one item.
  const line = items.find((l) => l.item.key === itemKey);
  if (!line || !clean || line.item.key === nameKey(clean)) return markdown;
  lines[line.index] = setAliases(lines[line.index]!, [...line.item.aliases, clean]);
  return prune(lines.join("\n"));
}

/**
 * Remember that `name` is the same thing as `target`, which is listed at `level` if it isn't yet.
 * If `name` has other names of its own, and isn't in the pantry, those come along.
 */
export function matchTo(markdown: string, name: string, target: string, level: Listing = "none"): string {
  const own = parsePantry(markdown).find((i) => i.key === nameKey(name) && !isTracked(i));
  let text = own ? removeItem(markdown, own.key) : markdown;
  const key = nameKey(target);
  if (!findItem(parsePantry(text), key)) text = setLevel(text, target, level);
  const itemKey = sharedKey(parsePantry(text), key);
  return prune([name, ...(own?.aliases ?? [])].reduce((t, alias) => addAlias(t, itemKey, alias), text));
}

/**
 * Rename an item and replace its other names. Items whose keys are in `combine` stop being separate
 * if their name is now one of this item's names. This item keeps its own level.
 */
export function editItem(markdown: string, itemKey: string, name: string, aliases: string[], combine: string[] = []): string {
  const newName = pantryName(name);
  const newKey = nameKey(newName);
  if (!newKey) throw new Error("Give the item a name.");
  const unique = new Map(aliases.map(cleanAlias).filter(Boolean).map((a) => [nameKey(a), a]));
  unique.delete(newKey);
  const clashes = parsePantry(markdown).filter((i) => i.key !== itemKey && (i.key === newKey || unique.has(i.key)));
  const clash = clashes.find((i) => !combine.includes(i.key));
  if (clash) throw new Error(`${clash.name} is already its own item. To combine them, use "Add existing item…".`);
  const separate = clashes.reduce((t, i) => removeItem(t, i.key), markdown);
  // A name can only mean one item, so take these from any other item that had them.
  const { lines, items } = scan([newKey, ...unique.keys()].reduce(dropAlias, separate));
  const line = items.find((l) => l.item.key === itemKey);
  if (!line) throw new Error("That item is no longer in the pantry.");
  const bullet = /^\s*[-*+]\s+(?:\[.\]\s+)?/.exec(lines[line.index]!)![0];
  lines[line.index] = setAliases(bullet + newName, [...unique.values()]);
  return prune(lines.join("\n"));
}
