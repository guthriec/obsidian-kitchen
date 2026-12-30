export interface Ingredient {
  /** The line as written, without list markers or Markdown formatting. */
  raw: string;
  qty: number | null;
  unit: string | null;
  /** Cleaned name for display, e.g. "red onions". */
  name: string;
  /** Normalised name used for matching, e.g. "red onion". */
  key: string;
}

/** Units in the same family are added together, using `factor` to reach the family's base unit. */
const UNITS: Record<string, { family: string; factor: number; aliases: string[] }> = {
  g: { family: "mass", factor: 1, aliases: ["g", "gram", "grams", "gr"] },
  kg: { family: "mass", factor: 1000, aliases: ["kg", "kilo", "kilos", "kilogram", "kilograms"] },
  ml: { family: "volume", factor: 1, aliases: ["ml", "millilitre", "millilitres", "milliliter", "milliliters"] },
  l: { family: "volume", factor: 1000, aliases: ["l", "litre", "litres", "liter", "liters"] },
  oz: { family: "imperial", factor: 1, aliases: ["oz", "ounce", "ounces"] },
  lb: { family: "imperial", factor: 16, aliases: ["lb", "lbs", "pound", "pounds"] },
  tsp: { family: "spoon", factor: 1, aliases: ["tsp", "tsps", "teaspoon", "teaspoons"] },
  tbsp: { family: "spoon", factor: 3, aliases: ["tbsp", "tbsps", "tablespoon", "tablespoons"] },
};
const COUNT_UNITS = [
  "cup", "clove", "bunch", "handful", "pinch", "dash", "slice", "stick", "sprig", "stalk", "head", "piece",
  "knob", "cube", "bulb", "thumb", "block", "can", "jar", "packet", "bottle", "bag", "box", "carton", "tub",
];
const CONTAINERS = new Set(["can", "jar", "packet", "bottle", "bag", "box", "carton", "tub", "block"]);

const unitByAlias = new Map<string, string>();
for (const [unit, { aliases }] of Object.entries(UNITS)) for (const a of aliases) unitByAlias.set(a, unit);
for (const unit of COUNT_UNITS) unitByAlias.set(unit, unit).set(pluralUnit(unit), unit);
for (const a of ["tin", "tins"]) unitByAlias.set(a, "can");
for (const a of ["pack", "packs", "package", "packages", "pkg"]) unitByAlias.set(a, "packet");

/**
 * The only words ignored when matching. Kept short on purpose: a missed match can be fixed with one
 * click, but a wrong one means something doesn't get bought ("toasted sesame oil" isn't "sesame oil").
 */
const SIZES = new Set(["small", "medium", "large"]);
const CANNED = new Set(["can", "cans", "canned", "tin", "tins", "tinned"]);

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 };
const FRACTIONS: Record<string, string> = {
  "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};
const IRREGULAR: Record<string, string> = {
  leaves: "leaf", loaves: "loaf", halves: "half", cookies: "cookie", brownies: "brownie", molasses: "molasses",
};

const NUM = String.raw`(?:\d+\s+\d+/\d+|\d+/\d+|\d{1,3}(?:,\d{3})+|\d+(?:[.,]\d+)?)`;
const QTY = new RegExp(String.raw`^(${NUM})(?:\s*(?:-|–|to|or)\s*(${NUM}))?\s*`, "i");

/** Read a number such as "2", "1.5", "1,000", "1/2" or "1 1/2". */
export function toNumber(s: string): number {
  if (/^\d{1,3}(,\d{3})+$/.test(s)) return Number(s.replaceAll(",", ""));
  return s.split(/\s+/).reduce((sum, part) => {
    const [a, b] = part.split("/");
    return sum + (b ? Number(a) / (Number(b) || 1) : Number(a!.replace(",", ".")));
  }, 0);
}

function singular(word: string): string {
  if (IRREGULAR[word]) return IRREGULAR[word];
  if (word.length < 4 || /(ss|us|is)$/.test(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (/(oes|ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  return word.endsWith("s") ? word.slice(0, -1) : word;
}

const isSize = (word: string) => SIZES.has(word.toLowerCase());

/** Normalise a name so that "Large red onions" and "red onion" match. */
export function nameKey(name: string): string {
  const words = name
    .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/\([^)]*\)/g, " ").replace(/['’]/g, "").replace(/[^\p{L}\p{N}%]+/gu, " ")
    .trim().split(" ");
  const canned = words.length > 1 && words.some((w) => CANNED.has(w));
  const rest = words.filter((w) => !isSize(w) && !(canned && CANNED.has(w)));
  const key = (rest.length ? rest : words).map(singular).join(" ");
  return canned ? `canned ${key}` : key;
}

export function stripMarkdown(s: string): string {
  return s
    .replace(/!?\[\[([^\]]+)\]\]/g, (_, link: string) => link.split("|").pop()!)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]|(?<!\w)_|_(?!\w)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Drop notes after the first comma or dash: "onion, finely diced" → "onion". */
function cleanName(text: string): string {
  // In "skinless, boneless chicken thighs" the comma doesn't start a note.
  const [first] = /^(?:skinless|boneless)\s*,/i.test(text) ? [text] : text.split(/,(?!\d)|\s[-–—]\s/);
  const words = first!
    .replace(/\s+(?:to taste|to serve|to garnish|as needed|optional|for (?:frying|serving|garnish|dusting|greasing))$/i, "")
    .trim().split(/\s+/);
  while (words.length > 1 && isSize(words[0]!)) words.shift();
  return words.join(" ");
}

function takeUnit(text: string): { unit: string | null; rest: string } {
  const words = text.split(" ");
  let i = 0;
  while (i < words.length - 1 && isSize(words[i]!)) i++;
  const unit = unitByAlias.get((words[i] ?? "").toLowerCase().replace(/\.$/, "")) ?? null;
  return unit ? { unit, rest: words.slice(i + 1).join(" ").replace(/^of\s+/i, "") } : { unit: null, rest: text };
}

const plainFractions = (text: string) =>
  text.replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (c) => ` ${FRACTIONS[c]} `).replace(/⁄/g, "/").replace(/\s+/g, " ").trim();

export function parseIngredient(line: string): Ingredient {
  const raw = stripMarkdown(line);
  let text = plainFractions(raw.replace(/\([^)]*\)/g, " "));

  let qty: number | null = null;
  let unit: string | null = null;
  const m = QTY.exec(text);
  const firstWord = text.split(" ")[0]!.toLowerCase();
  if (m) {
    qty = toNumber(m[2] ?? m[1]!); // For "2-3", shop for the larger amount.
    text = text.slice(m[0].length);
  } else if (Object.hasOwn(NUMBER_WORDS, firstWord) && text.includes(" ")) {
    qty = NUMBER_WORDS[firstWord]!;
    text = text.slice(firstWord.length + 1).replace(/^(?:a|an)\s+/i, "");
  }

  if (qty !== null) {
    // "2 x 400g cans tomatoes" is 2 cans, but "2 x 150g salmon fillets" is 300 g.
    const pack = /^[x×]\s*(?=\d)/i.exec(text);
    const size = pack ? QTY.exec(text.slice(pack[0].length)) : null;
    let count = 1;
    if (pack && size) {
      count = qty;
      qty = toNumber(size[2] ?? size[1]!);
      text = text.slice(pack[0].length + size[0].length);
    }
    ({ unit, rest: text } = takeUnit(text));
    const container = unit && UNITS[unit] ? takeUnit(text) : null;
    if (container?.unit && container.rest && CONTAINERS.has(container.unit)) {
      qty = count;
      unit = container.unit;
      text = container.rest;
    } else qty *= count;
  }

  let name = cleanName(text);
  // "4 garlic cloves" means the same as "4 cloves garlic".
  const trailing = /^(.+)\s+cloves?$/i.exec(name);
  if (trailing && !unit) {
    unit = "clove";
    name = trailing[1]!;
  }
  if (!name) {
    // "2 cloves" with nothing after it: the unit word was the ingredient.
    name = unit ?? raw;
    unit = null;
  }
  if (unit === "can" && !name.split(" ").some((w) => CANNED.has(w.toLowerCase()))) name = `canned ${name}`;
  return { raw, qty, unit, name, key: nameKey(name) };
}

/** Like parseIngredient, but splits the common "salt and pepper" line into two ingredients. */
export function parseIngredientLine(line: string): Ingredient[] {
  if (/^(?:sea )?salt (?:and|&) (?:freshly ground )?(?:black )?pepper\b/i.test(stripMarkdown(line))) {
    return [parseIngredient("Salt"), parseIngredient("Black pepper")];
  }
  const ing = parseIngredient(line);
  return ing.key ? [ing] : [];
}

function pluralUnit(unit: string): string {
  return /(ch|sh|x)$/.test(unit) ? `${unit}es` : `${unit}s`;
}

export function formatNumber(n: number): string {
  const whole = Math.floor(n + 0.01);
  const frac = n - whole;
  if (Math.abs(frac) < 0.01) return String(whole);
  for (const [char, value] of Object.entries(FRACTIONS)) {
    if (Math.abs(frac - toNumber(value)) < 0.01) return `${whole || ""}${char}`;
  }
  return String(Math.round(n * 100) / 100);
}

/** Add up amounts, keeping units that can't be converted apart: "600 g + 1 can". */
export function totalAmount(items: Pick<Ingredient, "qty" | "unit">[]): string {
  const totals = new Map<string, number>();
  for (const { qty, unit } of items) {
    if (qty === null) continue;
    const def = unit ? UNITS[unit] : undefined;
    const family = def?.family ?? unit ?? "";
    totals.set(family, (totals.get(family) ?? 0) + qty * (def?.factor ?? 1));
  }
  return [...totals].map(([family, total]) => {
    if (!family) return formatNumber(total);
    const options = Object.entries(UNITS).filter(([, u]) => u.family === family).sort((a, b) => b[1].factor - a[1].factor);
    if (!options.length) return `${formatNumber(total)} ${total > 1 ? pluralUnit(family) : family}`;
    const [unit, def] = options.find(([, u]) => total >= u.factor) ?? options.at(-1)!;
    return `${formatNumber(total / def.factor)} ${unit}`;
  }).join(" + ");
}

function unitTotals(amount: string): Map<string, number> {
  const totals = new Map<string, number>();
  for (const part of amount.split(" + ").filter(Boolean)) {
    const text = plainFractions(part);
    const m = QTY.exec(text);
    if (!m) continue;
    const word = text.slice(m[0].length);
    const unit = unitByAlias.get(word) ?? word;
    totals.set(UNITS[unit]?.family ?? unit, toNumber(m[1]!) * (UNITS[unit]?.factor ?? 1));
  }
  return totals;
}

/** Whether one amount written by totalAmount is at least as much as another, unit by unit. */
export function covers(have: string, need: string): boolean {
  const had = unitTotals(have);
  return [...unitTotals(need)].every(([unit, n]) => (had.get(unit) ?? 0) >= n * 0.99); // Allow for rounding.
}

/** Multiply an ingredient's amount, both for adding up and in the line as written. */
export function scaleIngredient(ing: Ingredient, factor: number): Ingredient {
  if (factor === 1 || ing.qty === null) return ing;
  return { ...ing, qty: ing.qty * factor, raw: scaleText(ing, factor) };
}

function scaleText({ raw, qty }: Ingredient, factor: number): string {
  const text = plainFractions(raw);
  const m = QTY.exec(text);
  if (!m) return `${formatNumber(qty! * factor)} ${text.replace(/^(?:half )?\S+\s+/i, "")}`; // "a pinch of salt"
  const rest = text.slice(m[0].length);
  // In "400g can tomatoes" the number is the size of the can, not how many.
  if (toNumber(m[2] ?? m[1]!) !== qty && !/^[x×]\s*\d/i.test(rest)) return `${formatNumber(factor)} x ${text}`;
  const amounts = [m[1]!, m[2]].filter((n) => n !== undefined).map((n) => toNumber(n) * factor);
  const gap = /\s$/.test(m[0]) ? " " : "";
  const agreed = rest.replace(/^[a-z]+/i, (word) => {
    const unit = unitByAlias.get(word.toLowerCase());
    return !unit || UNITS[unit] ? word : amounts.at(-1)! > 1 ? pluralUnit(singular(word)) : singular(word);
  });
  return amounts.map(formatNumber).join("-") + gap + agreed;
}
