import { covers, type Ingredient, nameKey, totalAmount } from "./ingredients.ts";
import { findItem, isTracked, type PantryItem, sharedKey, statusOf } from "./pantry.ts";

export interface PlannedRecipe { link: string; ingredients: Ingredient[] }

/** `out` and `low` are pantry items to restock. An item that is out but needed for a dinner is under `buy`. */
export type Section = "buy" | "extras" | "out" | "low";
export const SECTION_TITLE: Record<Section, string> = { buy: "To buy", extras: "Extras", out: "Out", low: "Low" };
export const RESTOCK: Section[] = ["out", "low"];
export const RESTOCK_TITLE = "Pantry restock";
/** What the Low section was called up to version 0.1.4. */
const OLD_LOW_TITLE = "Running low";

export interface ShoppingLine {
  section: Section;
  name: string;
  amount: string;
  /** What it is for, as link text: "Curry", or "Meal Plan|Monday" for a day's separate ingredients. */
  recipes: string[];
  checked: boolean;
}
export interface ParsedLine extends ShoppingLine { line: number; source: string }

/** Everything the planned recipes need that isn't in the pantry, plus pantry items that are low or out. */
export function buildShopping(planned: PlannedRecipe[], pantry: PantryItem[]): ShoppingLine[] {
  const groups = new Map<string, { section: Section; name: string; items: Ingredient[]; recipes: Set<string> }>();
  for (const { link, ingredients } of planned) {
    for (const ing of ingredients) {
      const { status, item } = statusOf(pantry, ing);
      if (status === "pantry") continue;
      const key = item?.key ?? ing.key;
      const group = groups.get(key) ?? {
        section: status === "low" ? "low" : "buy", name: item?.name ?? ing.name, items: [], recipes: new Set(),
      };
      group.items.push(ing);
      group.recipes.add(link);
      groups.set(key, group);
    }
  }
  for (const item of pantry) {
    if (isTracked(item) && item.level !== "plenty" && !groups.has(item.key)) {
      groups.set(item.key, { section: item.level, name: item.name, items: [], recipes: new Set() });
    }
  }
  return [...groups.values()]
    .map((g) => ({
      section: g.section,
      name: g.name.charAt(0).toUpperCase() + g.name.slice(1),
      amount: totalAmount(g.items),
      recipes: [...g.recipes],
      checked: false,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function parseShopping(markdown: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  let section: Section | undefined;
  markdown.split("\n").forEach((source, line) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(source);
    if (heading) {
      const title = heading[1]!.trim();
      section = title === OLD_LOW_TITLE ? "low" : (Object.keys(SECTION_TITLE) as Section[]).find((s) => SECTION_TITLE[s] === title);
    }
    const m = /^\s*[-*+]\s+(?:\[(.)\]\s+)?(\S.*)$/.exec(source);
    if (!m || !section) return;
    const [name, ...rest] = m[2]!.split(" · ");
    out.push({
      section,
      name: name!.trim(),
      amount: rest.filter((r) => !r.includes("[[")).join(" · ").trim(),
      recipes: [...rest.join(" ").matchAll(/\[\[([^\]]+)\]\]/g)].map((r) => r[1]!),
      checked: /x/i.test(m[1] ?? ""),
      line,
      source,
    });
  });
  return out;
}

/**
 * Keys of the ingredients ticked as bought that the pantry doesn't track. Tracked ones count once they are restocked.
 * Extras are left out: a tick there that is enough for a dinner moves to the dinner's own line when the list updates.
 */
export function boughtKeys(list: ShoppingLine[], pantry: PantryItem[]): Set<string> {
  return new Set(list.filter((l) => l.checked && l.section !== "extras").map((l) => sharedKey(pantry, nameKey(l.name)))
    .filter((key) => !isTracked(findItem(pantry, key))));
}

const render = (l: ShoppingLine) =>
  `- [${l.checked ? "x" : " "}] ` +
  [l.name, l.amount, l.recipes.map((r) => `[[${r}]]`).join(", ")].filter(Boolean).join(" · ");

/** Split a list around the body of its Extras section, which may hold anything, including other headings. */
function splitExtras(markdown: string): { before: string; extras: string; after: string } {
  const start = /^## Extras[ \t]*$/m.exec(markdown);
  if (!start) return { before: markdown, extras: "", after: "" };
  const rest = markdown.slice(start.index + start[0].length);
  const end = new RegExp(`^## (?:${SECTION_TITLE.buy}|${RESTOCK_TITLE}|${OLD_LOW_TITLE})[ \\t]*$`, "m").exec(rest)?.index ?? rest.length;
  return { before: markdown.slice(0, start.index), extras: rest.slice(0, end).trim(), after: rest.slice(end) };
}

/**
 * Write the list for a week. When one already exists, keep ticks, the Extras section, and anything
 * the user typed or already bought that the new list would otherwise drop. `knownKeys` are pantry items
 * that existed earlier, to tell an item since removed from the pantry apart from one typed into the note.
 */
export function renderShopping(
  weekStart: string, wanted: ShoppingLine[], pantry: PantryItem[], existing = "", knownKeys: ReadonlySet<string> = new Set(),
): string {
  // Compare by pantry item, so a tick carries over when "Minced garlic" is matched to "Garlic".
  const keyOf = (l: ShoppingLine) => sharedKey(pantry, nameKey(l.name));
  const old = parseShopping(existing).filter((l) => l.section !== "extras");
  const wantedKeys = new Set(wanted.map(keyOf));
  const extraLines = parseShopping(existing).filter((l) => l.section === "extras");
  const absorbed = new Set<string>();
  const lines = wanted.map((l) => {
    // A tick survives unless the plan now needs more than was bought. A ticked line keeps the amount
    // that was bought, so that needing less for a while doesn't lose the tick.
    const before = old.filter((o) => keyOf(o) === keyOf(l)); // Several, if lines were just matched to one item.
    const done = before.find((o) => o.checked && covers(o.amount, l.amount));
    if (before.length) return done ? { ...l, amount: done.amount, checked: true } : l;
    // Bought, dropped from the plan, then planned again (say, moved to another day): take the tick back from Extras.
    const bought = extraLines.find((e) => e.checked && keyOf(e) === keyOf(l) && covers(e.amount, l.amount));
    if (!bought) return l;
    absorbed.add(bought.source);
    return { ...l, amount: bought.amount, checked: true };
  });
  const rescued = old.filter((l) => {
    if (wantedKeys.has(keyOf(l))) return false;
    const key = nameKey(l.name);
    const typedByUser = !l.recipes.length && (l.section === "buy" || !(isTracked(findItem(pantry, key)) || knownKeys.has(key)));
    return typedByUser || (l.checked && statusOf(pantry, { key: nameKey(l.name) }).status !== "pantry");
  });
  const extras = splitExtras(existing).extras.split("\n").filter((l) => !absorbed.has(l)).join("\n").trim();
  const list = (s: Section) => lines.filter((l) => l.section === s).map(render);
  const block = (title: string, body: string[]) => [`## ${title}`, "", ...(body.length ? [...body, ""] : [])];
  const restock = RESTOCK.filter((s) => list(s).length).flatMap((s) => [`### ${SECTION_TITLE[s]}`, "", ...list(s), ""]);
  return [
    `# Shopping for the week of ${weekStart}`, "",
    "*Add your own items under Extras. The other sections update themselves.*", "",
    ...block(SECTION_TITLE.buy, list("buy")),
    ...block(SECTION_TITLE.extras, [...(extras ? [extras] : []), ...rescued.map((l) => render({ ...l, recipes: [] }))]),
    ...(restock.length ? [`## ${RESTOCK_TITLE}`, "", ...restock] : []),
  ].join("\n").trimEnd() + "\n";
}

export function addExtra(markdown: string, name: string): string {
  const entry = `- [ ] ${name.replace(/\s+/g, " ").trim()}`;
  const { before, extras, after } = splitExtras(markdown);
  return `${before.trimEnd()}\n\n## Extras\n\n${extras ? `${extras}\n` : ""}${entry}\n${after && `\n${after}`}`;
}

function editLines(markdown: string, targets: ParsedLine[], edit: (source: string) => string | null): string {
  const lines: (string | null)[] = markdown.split("\n");
  for (const t of targets) {
    // The list updates itself, so a line may have moved since it was shown.
    const at = lines[t.line] === t.source ? t.line : lines.indexOf(t.source);
    if (at < 0) throw new Error("The shopping list just changed. Please try again.");
    lines[at] = edit(t.source);
  }
  return lines.filter((l) => l !== null).join("\n");
}

export function setChecked(markdown: string, line: ParsedLine, checked: boolean): string {
  return editLines(markdown, [line], (s) =>
    s.replace(/^(\s*[-*+]\s+)(?:\[.\]\s+)?/, (_, bullet: string) => `${bullet}[${checked ? "x" : " "}] `));
}

export function removeLines(markdown: string, lines: ParsedLine[]): string {
  return editLines(markdown, lines, () => null);
}
