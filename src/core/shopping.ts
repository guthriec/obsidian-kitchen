import { type Ingredient, nameKey, totalAmount } from "./ingredients.ts";
import { type PantryItem, statusOf } from "./pantry.ts";

export interface PlannedRecipe { link: string; ingredients: Ingredient[] }

export type Section = "buy" | "low" | "extras";
export const SECTION_TITLE: Record<Section, string> = { buy: "To buy", low: "Running low", extras: "Extras" };

export interface ShoppingLine {
  section: Section;
  name: string;
  amount: string;
  recipes: string[];
  checked: boolean;
}
export interface ParsedLine extends ShoppingLine { line: number; source: string }

/** Everything the planned recipes need that isn't in the pantry, plus pantry items running low. */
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
    if (item.level === "low" && !groups.has(item.key)) {
      groups.set(item.key, { section: "low", name: item.name, items: [], recipes: new Set() });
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
      section = (Object.keys(SECTION_TITLE) as Section[]).find((s) => SECTION_TITLE[s] === heading[1]!.trim());
    }
    const m = /^\s*[-*+]\s+(?:\[(.)\]\s+)?(\S.*)$/.exec(source);
    if (!m || !section) return;
    const [name, ...rest] = m[2]!.split(" · ");
    out.push({
      section,
      name: name!.trim(),
      amount: rest.filter((r) => !r.includes("[[")).join(" · ").trim(),
      recipes: [...rest.join(" ").matchAll(/\[\[([^\]|#]+)/g)].map((r) => r[1]!),
      checked: /x/i.test(m[1] ?? ""),
      line,
      source,
    });
  });
  return out;
}

const render = (l: ShoppingLine) =>
  `- [${l.checked ? "x" : " "}] ` +
  [l.name, l.amount, l.recipes.map((r) => `[[${r}]]`).join(", ")].filter(Boolean).join(" · ");

/** A tick survives an update unless the plan now needs more than was bought. */
function stillBought(old: ShoppingLine, now: ShoppingLine): boolean {
  if (old.amount === now.amount) return true;
  return now.recipes.length < old.recipes.length && now.recipes.every((r) => old.recipes.includes(r));
}

/**
 * Write the list for a week. When one already exists, keep ticks, the Extras section, and anything
 * the user typed or already bought that the new list would otherwise drop.
 */
export function renderShopping(weekStart: string, wanted: ShoppingLine[], pantry: PantryItem[], existing = ""): string {
  const old = parseShopping(existing).filter((l) => l.section !== "extras");
  const oldByKey = new Map(old.map((l) => [nameKey(l.name), l]));
  const wantedKeys = new Set(wanted.map((l) => nameKey(l.name)));
  const extraLines = parseShopping(existing).filter((l) => l.section === "extras");
  const absorbed = new Set<string>();
  const lines = wanted.map((l) => {
    const before = oldByKey.get(nameKey(l.name));
    if (before) return { ...l, checked: before.checked && stillBought(before, l) };
    // Bought, dropped from the plan, then planned again (say, moved to another day): take the tick back from Extras.
    const bought = extraLines.find((e) => e.checked && e.amount === l.amount && nameKey(e.name) === nameKey(l.name));
    if (bought) absorbed.add(bought.source);
    return { ...l, checked: !!bought };
  });
  const rescued = old.filter((l) => {
    if (wantedKeys.has(nameKey(l.name))) return false;
    const typedByUser = l.section === "buy" && !l.recipes.length;
    return typedByUser || (l.checked && statusOf(pantry, { key: nameKey(l.name) }).status !== "pantry");
  });
  const extras = existing.split(/^## Extras[ \t]*$/m)[1]
    ?.split("\n").filter((l) => !absorbed.has(l)).join("\n").trim() ?? "";
  const list = (s: Section) => lines.filter((l) => l.section === s).map(render);
  const block = (title: string, body: string[]) => [`## ${title}`, "", ...(body.length ? [...body, ""] : [])];
  return [
    `# Shopping for the week of ${weekStart}`, "",
    "*Add your own items under Extras. The other sections update themselves.*", "",
    ...block(SECTION_TITLE.buy, list("buy")),
    ...block(SECTION_TITLE.low, list("low")),
    ...block(SECTION_TITLE.extras, [...(extras ? [extras] : []), ...rescued.map((l) => render({ ...l, recipes: [] }))]),
  ].join("\n").trimEnd() + "\n";
}

export function addExtra(markdown: string, name: string): string {
  const entry = `- [ ] ${name.replace(/\s+/g, " ").trim()}`;
  const [before, after] = markdown.split(/^## Extras[ \t]*$/m);
  const body = after?.trim();
  return `${before!.trimEnd()}\n\n## Extras\n\n${body ? `${body}\n` : ""}${entry}\n`;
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
