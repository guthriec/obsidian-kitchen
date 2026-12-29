"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => KitchenPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian5 = require("obsidian");

// src/modals.ts
var import_obsidian = require("obsidian");
function notifyError(e) {
  console.error("Kitchen:", e);
  new import_obsidian.Notice(e instanceof Error ? e.message : String(e));
}
var PickModal = class extends import_obsidian.FuzzySuggestModal {
  items;
  label;
  onPick;
  constructor(app, placeholder, items, label, onPick) {
    super(app);
    this.items = items;
    this.label = label;
    this.onPick = onPick;
    this.setPlaceholder(placeholder);
  }
  getItems() {
    return this.items;
  }
  getItemText(item) {
    return this.label(item);
  }
  onChooseItem(item) {
    this.onPick(item);
  }
};
var NewRecipeModal = class extends import_obsidian.Modal {
  name = "";
  draft = { servings: "", source: "", ingredients: "", method: "" };
  save;
  constructor(app, save) {
    super(app);
    this.save = save;
  }
  onOpen() {
    this.setTitle("New recipe");
    this.modalEl.addClass("kitchen-recipe-modal");
    const { contentEl, draft } = this;
    new import_obsidian.Setting(contentEl).setName("Name").addText((t) => t.onChange((v) => {
      this.name = v;
    }));
    new import_obsidian.Setting(contentEl).setName("Servings").addText((t) => t.onChange((v) => {
      draft.servings = v;
    }));
    new import_obsidian.Setting(contentEl).setName("Source").setDesc("Link or book, if any.").addText((t) => t.onChange((v) => {
      draft.source = v;
    }));
    new import_obsidian.Setting(contentEl).setName("Ingredients").setDesc("One per line, amount first.").setClass("kitchen-tall").addTextArea((t) => t.setPlaceholder("400 g spaghetti\n2 cloves garlic, crushed\nOlive oil").onChange((v) => {
      draft.ingredients = v;
    }));
    new import_obsidian.Setting(contentEl).setName("Method").setDesc("One step per line.").setClass("kitchen-tall").addTextArea((t) => t.onChange((v) => {
      draft.method = v;
    }));
    new import_obsidian.Setting(contentEl).addButton((b) => b.setButtonText("Save recipe").setCta().onClick(async () => {
      b.setDisabled(true);
      try {
        await this.save(this.name, draft);
        this.close();
      } catch (e) {
        notifyError(e);
        b.setDisabled(false);
      }
    }));
  }
};
function segmented(parent, label, choices, current, onChange) {
  const group = parent.createDiv({ cls: "kitchen-segmented", attr: { role: "group", "aria-label": label } });
  const buttons = choices.map(({ value, label: text }) => {
    const b = group.createEl("button", { text, attr: { "aria-pressed": String(value === current), "data-value": value } });
    b.onclick = () => {
      buttons.forEach((o) => o.setAttr("aria-pressed", String(o === b)));
      onChange(value);
    };
    return b;
  });
}
var ReviewModal = class extends import_obsidian.Modal {
  opts;
  constructor(app, opts) {
    super(app);
    this.opts = opts;
  }
  onOpen() {
    const { title, intro, choices, rows, save } = this.opts;
    const values = rows.map((r) => r.value);
    this.setTitle(title);
    this.contentEl.createEl("p", { text: intro });
    const list = this.contentEl.createDiv({ cls: "kitchen-review" });
    rows.forEach((row, i) => {
      const el = list.createDiv({ cls: "kitchen-row" });
      el.createSpan({ cls: "kitchen-row-name", text: row.label });
      segmented(el, row.label, choices, row.value, (v) => {
        values[i] = v;
      });
    });
    new import_obsidian.Setting(this.contentEl).addButton((b) => b.setButtonText("Leave pantry as is").onClick(() => this.close())).addButton((b) => b.setButtonText("Update pantry").setCta().onClick(async () => {
      b.setDisabled(true);
      try {
        await save(values);
        this.close();
      } catch (e) {
        notifyError(e);
        b.setDisabled(false);
      }
    }));
  }
};

// src/settings.ts
var import_obsidian2 = require("obsidian");

// src/core/dates.ts
var DAY = 864e5;
var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var utc = (iso) => /* @__PURE__ */ new Date(`${iso}T00:00:00Z`);
function toIso(local) {
  const p = (n) => String(n).padStart(2, "0");
  return `${local.getFullYear()}-${p(local.getMonth() + 1)}-${p(local.getDate())}`;
}
function addDays(iso, days) {
  return new Date(utc(iso).getTime() + days * DAY).toISOString().slice(0, 10);
}
function weekday(iso) {
  return WEEKDAYS[utc(iso).getUTCDay()];
}
function startOfWeek(iso, firstDay) {
  return addDays(iso, -((utc(iso).getUTCDay() - firstDay + 7) % 7));
}
function weekDates(start) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
function formatDate(iso, options) {
  return utc(iso).toLocaleDateString(void 0, { ...options, timeZone: "UTC" });
}

// src/settings.ts
var DEFAULT_SETTINGS = { recipesFolder: "Recipes", kitchenFolder: "Kitchen", firstDay: 1 };
var KitchenSettingTab = class extends import_obsidian2.PluginSettingTab {
  plugin;
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    const folder = (key, name, desc) => new import_obsidian2.Setting(containerEl).setName(name).setDesc(desc).addText((t) => t.setPlaceholder(DEFAULT_SETTINGS[key]).setValue(plugin.settings[key]).onChange(async (v) => {
      plugin.settings[key] = v.trim() || DEFAULT_SETTINGS[key];
      await plugin.saveSettings();
    }));
    folder("recipesFolder", "Recipes folder", "Every note in this folder is treated as a recipe.");
    folder("kitchenFolder", "Kitchen folder", "Holds the meal plan, pantry and shopping lists. Existing notes are not moved when you change this.");
    new import_obsidian2.Setting(containerEl).setName("First day of the week").addDropdown((d) => {
      WEEKDAYS.forEach((day, i) => d.addOption(String(i), day));
      d.setValue(String(plugin.settings.firstDay)).onChange(async (v) => {
        plugin.settings.firstDay = Number(v);
        await plugin.saveSettings();
      });
    });
  }
};

// src/store.ts
var import_obsidian3 = require("obsidian");

// src/core/ingredients.ts
var UNITS = {
  g: { family: "mass", factor: 1, aliases: ["g", "gram", "grams", "gr"] },
  kg: { family: "mass", factor: 1e3, aliases: ["kg", "kilo", "kilos", "kilogram", "kilograms"] },
  ml: { family: "volume", factor: 1, aliases: ["ml", "millilitre", "millilitres", "milliliter", "milliliters"] },
  l: { family: "volume", factor: 1e3, aliases: ["l", "litre", "litres", "liter", "liters"] },
  oz: { family: "imperial", factor: 1, aliases: ["oz", "ounce", "ounces"] },
  lb: { family: "imperial", factor: 16, aliases: ["lb", "lbs", "pound", "pounds"] },
  tsp: { family: "spoon", factor: 1, aliases: ["tsp", "tsps", "teaspoon", "teaspoons"] },
  tbsp: { family: "spoon", factor: 3, aliases: ["tbsp", "tbsps", "tablespoon", "tablespoons"] }
};
var COUNT_UNITS = [
  "cup",
  "clove",
  "bunch",
  "handful",
  "pinch",
  "dash",
  "slice",
  "stick",
  "sprig",
  "stalk",
  "head",
  "piece",
  "knob",
  "cube",
  "bulb",
  "thumb",
  "block",
  "tin",
  "jar",
  "packet",
  "bottle",
  "bag",
  "box",
  "carton",
  "tub"
];
var CONTAINERS = /* @__PURE__ */ new Set(["tin", "jar", "packet", "bottle", "bag", "box", "carton", "tub", "block"]);
var unitByAlias = /* @__PURE__ */ new Map();
for (const [unit, { aliases }] of Object.entries(UNITS)) for (const a of aliases) unitByAlias.set(a, unit);
for (const unit of COUNT_UNITS) unitByAlias.set(unit, unit).set(pluralUnit(unit), unit);
for (const a of ["can", "cans"]) unitByAlias.set(a, "tin");
for (const a of ["pack", "packs", "package", "packages", "pkg"]) unitByAlias.set(a, "packet");
var DESCRIPTORS = /* @__PURE__ */ new Set([
  "fresh",
  "freshly",
  "finely",
  "roughly",
  "coarsely",
  "thinly",
  "thickly",
  "lightly",
  "chopped",
  "diced",
  "sliced",
  "grated",
  "shredded",
  "peeled",
  "crushed",
  "cubed",
  "halved",
  "quartered",
  "trimmed",
  "rinsed",
  "drained",
  "washed",
  "melted",
  "softened",
  "beaten",
  "toasted",
  "large",
  "small",
  "medium",
  "big",
  "ripe",
  "skinless",
  "boneless",
  "whole",
  "heaped",
  "heaping",
  "level",
  "generous",
  "few",
  "organic"
]);
var TINNED = /* @__PURE__ */ new Set(["tin", "tins", "tinned", "can", "cans", "canned"]);
var NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 };
var FRACTIONS = {
  "\xBD": "1/2",
  "\xBC": "1/4",
  "\xBE": "3/4",
  "\u2153": "1/3",
  "\u2154": "2/3",
  "\u215B": "1/8",
  "\u215C": "3/8",
  "\u215D": "5/8",
  "\u215E": "7/8"
};
var IRREGULAR = {
  leaves: "leaf",
  loaves: "loaf",
  halves: "half",
  cookies: "cookie",
  brownies: "brownie",
  molasses: "molasses"
};
var NUM = String.raw`(?:\d+\s+\d+/\d+|\d+/\d+|\d{1,3}(?:,\d{3})+|\d+(?:[.,]\d+)?)`;
var QTY = new RegExp(String.raw`^(${NUM})(?:\s*(?:-|–|to|or)\s*(${NUM}))?\s*`, "i");
function toNumber(s) {
  if (/^\d{1,3}(,\d{3})+$/.test(s)) return Number(s.replaceAll(",", ""));
  return s.split(/\s+/).reduce((sum, part) => {
    const [a, b] = part.split("/");
    return sum + (b ? Number(a) / (Number(b) || 1) : Number(a.replace(",", ".")));
  }, 0);
}
function singular(word) {
  if (IRREGULAR[word]) return IRREGULAR[word];
  if (word.length < 4 || /(ss|us|is)$/.test(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (/(oes|ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  return word.endsWith("s") ? word.slice(0, -1) : word;
}
var isDescriptor = (word) => DESCRIPTORS.has(word.toLowerCase());
function nameKey(name) {
  const words = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/['’]/g, "").replace(/[^\p{L}\p{N}%]+/gu, " ").trim().split(" ");
  const tinned = words.length > 1 && words.some((w) => TINNED.has(w));
  const rest = words.filter((w) => !isDescriptor(w) && !(tinned && TINNED.has(w)));
  const key = (rest.length ? rest : words).map(singular).join(" ");
  return tinned ? `tinned ${key}` : key;
}
function stripMarkdown(s) {
  return s.replace(/!?\[\[([^\]]+)\]\]/g, (_, link) => link.split("|").pop()).replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`]|(?<!\w)_|_(?!\w)/g, "").replace(/\s+/g, " ").trim();
}
function cleanName(text) {
  const segments = text.split(/,(?!\d)|\s[-–—]\s/).map((s) => {
    const words = s.replace(/\bfreshly ground\b/i, "").replace(/\s+(?:to taste|to serve|to garnish|as needed|optional|plus extra|for|or)\b.*$/i, "").trim().split(/\s+/).filter(Boolean);
    while (words.length && isDescriptor(words[0])) words.shift();
    while (words.length && isDescriptor(words.at(-1))) words.pop();
    return words.join(" ");
  });
  return segments.find(Boolean) ?? "";
}
function takeUnit(text) {
  const words = text.split(" ");
  let i = 0;
  while (i < words.length - 1 && isDescriptor(words[i])) i++;
  const unit = unitByAlias.get((words[i] ?? "").toLowerCase().replace(/\.$/, "")) ?? null;
  return unit ? { unit, rest: words.slice(i + 1).join(" ").replace(/^of\s+/i, "") } : { unit: null, rest: text };
}
function parseIngredient(line) {
  const raw = stripMarkdown(line);
  let text = raw.replace(/\([^)]*\)/g, " ").replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (c) => ` ${FRACTIONS[c]} `).replace(/⁄/g, "/").replace(/\s+/g, " ").trim();
  let qty = null;
  let unit = null;
  const m = QTY.exec(text);
  const firstWord = text.split(" ")[0].toLowerCase();
  if (m) {
    qty = toNumber(m[2] ?? m[1]);
    text = text.slice(m[0].length);
  } else if (Object.hasOwn(NUMBER_WORDS, firstWord) && text.includes(" ")) {
    qty = NUMBER_WORDS[firstWord];
    text = text.slice(firstWord.length + 1).replace(/^(?:a|an)\s+/i, "");
  }
  if (qty !== null) {
    const pack = /^[x×]\s*(?=\d)/i.exec(text);
    const size = pack ? QTY.exec(text.slice(pack[0].length)) : null;
    let count = 1;
    if (pack && size) {
      count = qty;
      qty = toNumber(size[2] ?? size[1]);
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
  const trailing = /^(.+)\s+cloves?$/i.exec(name);
  if (trailing && !unit) {
    unit = "clove";
    name = trailing[1];
  }
  if (!name) {
    name = unit ?? raw;
    unit = null;
  }
  if (unit === "tin" && !name.split(" ").some((w) => TINNED.has(w.toLowerCase()))) name = `tinned ${name}`;
  return { raw, qty, unit, name, key: nameKey(name) };
}
function parseIngredientLine(line) {
  if (/^(?:sea )?salt (?:and|&) (?:freshly ground )?(?:black )?pepper\b/i.test(stripMarkdown(line))) {
    return [parseIngredient("Salt"), parseIngredient("Black pepper")];
  }
  const ing = parseIngredient(line);
  return ing.key ? [ing] : [];
}
function pluralUnit(unit) {
  return /(ch|sh|x)$/.test(unit) ? `${unit}es` : `${unit}s`;
}
function formatNumber(n) {
  const whole = Math.floor(n + 0.01);
  const frac = n - whole;
  if (Math.abs(frac) < 0.01) return String(whole);
  for (const [char, value] of Object.entries(FRACTIONS)) {
    if (Math.abs(frac - toNumber(value)) < 0.01) return `${whole || ""}${char}`;
  }
  return String(Math.round(n * 100) / 100);
}
function totalAmount(items) {
  const totals = /* @__PURE__ */ new Map();
  for (const { qty, unit } of items) {
    if (qty === null) continue;
    const def = unit ? UNITS[unit] : void 0;
    const family = def?.family ?? unit ?? "";
    totals.set(family, (totals.get(family) ?? 0) + qty * (def?.factor ?? 1));
  }
  return [...totals].map(([family, total]) => {
    if (!family) return formatNumber(total);
    const options = Object.entries(UNITS).filter(([, u]) => u.family === family).sort((a, b) => b[1].factor - a[1].factor);
    if (!options.length) return `${formatNumber(total)} ${total > 1 ? pluralUnit(family) : family}`;
    const [unit, def] = options.find(([, u]) => total >= u.factor) ?? options.at(-1);
    return `${formatNumber(total / def.factor)} ${unit}`;
  }).join(" + ");
}

// src/core/pantry.ts
var LEVELS = ["plenty", "low", "out"];
var LEVEL_LABEL = { plenty: "Plenty", low: "Low", out: "Out" };
var EMPTY_PANTRY = "# Pantry\n\n## Plenty\n\n## Low\n\n## Out\n";
function parseItem(text, level) {
  const aka = /\(aka ([^)]*)\)/i.exec(text);
  const name = stripMarkdown(aka ? text.replace(aka[0], "") : text);
  return {
    name,
    key: parseIngredient(name).key,
    level,
    aliases: aka ? aka[1].split(",").map((a) => a.trim()).filter(Boolean) : []
  };
}
function scan(markdown) {
  const lines2 = markdown.split("\n");
  const items = [];
  let level;
  lines2.forEach((line, index) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) level = LEVELS.find((l) => heading[1].trim().toLowerCase() === l);
    const bullet = /^\s*[-*+]\s+(?:\[.\]\s+)?(.+)$/.exec(line);
    if (bullet && level) items.push({ index, text: bullet[1].trim(), item: parseItem(bullet[1], level) });
  });
  return { lines: lines2, items };
}
function parsePantry(markdown) {
  return scan(markdown).items.map((l) => l.item);
}
var keysOf = (item) => [item.key, ...item.aliases.map(nameKey)];
function findItem(pantry, key) {
  return pantry.find((i) => i.key === key) ?? pantry.find((i) => keysOf(i).includes(key));
}
function statusOf(pantry, ingredient) {
  const item = findItem(pantry, ingredient.key);
  if (!item || item.level === "out") return { status: "shop", item };
  return { status: item.level === "low" ? "low" : "pantry", item };
}
function insert(markdown, text, level) {
  const lines2 = markdown.split("\n");
  const start = lines2.findIndex((l) => new RegExp(`^#{1,6}\\s+${level}\\s*$`, "i").test(l));
  if (start < 0) return `${markdown.trimEnd()}

## ${LEVEL_LABEL[level]}

- ${text}
`;
  let end = lines2.findIndex((l, i) => i > start && /^#{1,6}\s/.test(l));
  if (end < 0) end = lines2.length;
  while (end > start + 1 && !lines2[end - 1].trim()) end--;
  const block = [...end === start + 1 ? [""] : [], `- ${text}`];
  if (lines2[end] === void 0 || lines2[end].trim()) block.push("");
  lines2.splice(end, 0, ...block);
  return lines2.join("\n");
}
function removeItem(markdown, key) {
  const { lines: lines2, items } = scan(markdown);
  const drop = new Set(items.filter((l) => l.item.key === key).map((l) => l.index));
  return lines2.filter((_, i) => !drop.has(i)).join("\n");
}
function setLevel(markdown, name, level) {
  const { items } = scan(markdown);
  const key = parseIngredient(name).key;
  const found = findItem(items.map((l) => l.item), key);
  if (!found) {
    const clean = name.replace(/\s+/g, " ").trim();
    return insert(markdown, clean.charAt(0).toUpperCase() + clean.slice(1), level);
  }
  if (found.level === level) return markdown;
  const line = items.find((l) => l.item === found);
  return insert(removeItem(markdown, found.key), line.text, level);
}
function addAlias(markdown, key, alias) {
  const { lines: lines2, items } = scan(markdown);
  const line = items.find((l) => l.item.key === key);
  const clean = alias.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();
  if (!line || !clean || keysOf(line.item).includes(nameKey(clean))) return markdown;
  const aka = `(aka ${[...line.item.aliases, clean].join(", ")})`;
  const old = /\(aka [^)]*\)/i;
  const source = lines2[line.index];
  lines2[line.index] = old.test(source) ? source.replace(old, () => aka) : `${source.trimEnd()} ${aka}`;
  return lines2.join("\n");
}

// src/core/plan.ts
var EMPTY_PLAN = "# Meal plan\n";
var dateHeading = (line) => /^#{1,6}\s+(\d{4}-\d{2}-\d{2})\b/.exec(line)?.[1];
var isHeading = (line) => /^#{1,6}\s/.test(line);
function parsePlan(markdown) {
  const meals = [];
  let date;
  markdown.split("\n").forEach((source, line) => {
    if (isHeading(source)) date = dateHeading(source);
    const m = /^\s*[-*+]\s+(?:\[(.)\]\s+)?(\S.*)$/.exec(source);
    if (!m || !date) return;
    const link = /\[\[([^\]|#]+)/.exec(m[2])?.[1]?.trim() ?? null;
    const title = link ? link.split("/").pop() : stripMarkdown(m[2]);
    meals.push({ date, link, title, cooked: /x/i.test(m[1] ?? ""), line, source });
  });
  return meals;
}
function addMeal(markdown, date, link) {
  const lines2 = markdown.trimEnd().split("\n");
  const entry = `- [ ] [[${link}]]`;
  const start = lines2.findIndex((l) => dateHeading(l) === date);
  if (start >= 0) {
    let end = lines2.findIndex((l, i) => i > start && isHeading(l));
    if (end < 0) end = lines2.length;
    while (end > start + 1 && !lines2[end - 1].trim()) end--;
    lines2.splice(end, 0, ...end === start + 1 ? ["", entry] : [entry]);
  } else {
    const section = [`## ${date} ${weekday(date)}`, "", entry];
    const next = lines2.findIndex((l) => (dateHeading(l) ?? "") > date);
    if (next < 0) lines2.push("", ...section);
    else lines2.splice(next, 0, ...section, "");
  }
  return `${lines2.join("\n")}
`;
}
function editMeal(markdown, meal, edit) {
  const lines2 = markdown.split("\n");
  if (lines2[meal.line] !== meal.source) throw new Error("The meal plan just changed. Please try again.");
  lines2.splice(meal.line, 1, ...edit(meal.source));
  return lines2.join("\n");
}
function removeMeal(markdown, meal) {
  return editMeal(markdown, meal, () => []);
}
function setCooked(markdown, meal, cooked) {
  const box = `[${cooked ? "x" : " "}]`;
  return editMeal(markdown, meal, (l) => [l.replace(/^(\s*[-*+]\s+)(?:\[.\]\s+)?/, (_, bullet) => `${bullet}${box} `)]);
}

// src/core/recipe.ts
function parseRecipe(markdown) {
  let level = 0;
  const found = [];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const depth = heading[1].length;
      if (level && depth <= level) break;
      if (!level && /^\W*ingredients?\b/i.test(heading[2])) level = depth;
      continue;
    }
    if (!level) continue;
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?(.+)$/.exec(line);
    if (item) found.push(...parseIngredientLine(item[1]));
  }
  return level ? found : null;
}
var lines = (s) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
function renderRecipe(d) {
  const front = [
    d.servings.trim() && `servings: ${JSON.stringify(d.servings.trim()).replace(/^"(\d+)"$/, "$1")}`,
    d.source.trim() && `source: ${JSON.stringify(d.source.trim())}`
  ].filter(Boolean);
  const ingredients = lines(d.ingredients).map((l) => `- ${l.replace(/^[-*+•]\s+/, "")}`);
  const method = lines(d.method).map((l, i) => `${i + 1}. ${l.replace(/^(?:[-*+•]|\d+[.)])\s+/, "")}`);
  return [
    ...front.length ? ["---", ...front, "---", ""] : [],
    "## Ingredients",
    "",
    ...ingredients,
    "",
    "## Method",
    "",
    ...method,
    ""
  ].join("\n");
}

// src/core/shopping.ts
var SECTION_TITLE = { buy: "To buy", low: "Running low", extras: "Extras" };
function buildShopping(planned, pantry) {
  const groups = /* @__PURE__ */ new Map();
  for (const { link, ingredients } of planned) {
    for (const ing of ingredients) {
      const { status, item } = statusOf(pantry, ing);
      if (status === "pantry") continue;
      const key = item?.key ?? ing.key;
      const group = groups.get(key) ?? {
        section: status === "low" ? "low" : "buy",
        name: item?.name ?? ing.name,
        items: [],
        recipes: /* @__PURE__ */ new Set()
      };
      group.items.push(ing);
      group.recipes.add(link);
      groups.set(key, group);
    }
  }
  for (const item of pantry) {
    if (item.level === "low" && !groups.has(item.key)) {
      groups.set(item.key, { section: "low", name: item.name, items: [], recipes: /* @__PURE__ */ new Set() });
    }
  }
  return [...groups.values()].map((g) => ({
    section: g.section,
    name: g.name.charAt(0).toUpperCase() + g.name.slice(1),
    amount: totalAmount(g.items),
    recipes: [...g.recipes],
    checked: false
  })).sort((a, b) => a.name.localeCompare(b.name));
}
function parseShopping(markdown) {
  const out = [];
  let section;
  markdown.split("\n").forEach((source, line) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(source);
    if (heading) {
      section = Object.keys(SECTION_TITLE).find((s) => SECTION_TITLE[s] === heading[1].trim());
    }
    const m = /^\s*[-*+]\s+(?:\[(.)\]\s+)?(\S.*)$/.exec(source);
    if (!m || !section) return;
    const [name, ...rest] = m[2].split(" \xB7 ");
    out.push({
      section,
      name: name.trim(),
      amount: rest.filter((r) => !r.includes("[[")).join(" \xB7 ").trim(),
      recipes: [...rest.join(" ").matchAll(/\[\[([^\]|#]+)/g)].map((r) => r[1]),
      checked: /x/i.test(m[1] ?? ""),
      line,
      source
    });
  });
  return out;
}
var render = (l) => `- [${l.checked ? "x" : " "}] ` + [l.name, l.amount, l.recipes.map((r) => `[[${r}]]`).join(", ")].filter(Boolean).join(" \xB7 ");
function stillBought(old, now) {
  if (old.amount === now.amount) return true;
  return now.recipes.length < old.recipes.length && now.recipes.every((r) => old.recipes.includes(r));
}
function renderShopping(weekStart, wanted, pantry, existing = "") {
  const old = parseShopping(existing).filter((l) => l.section !== "extras");
  const oldByKey = new Map(old.map((l) => [nameKey(l.name), l]));
  const wantedKeys = new Set(wanted.map((l) => nameKey(l.name)));
  const lines2 = wanted.map((l) => {
    const before = oldByKey.get(nameKey(l.name));
    return { ...l, checked: !!before?.checked && stillBought(before, l) };
  });
  const rescued = old.filter((l) => {
    if (wantedKeys.has(nameKey(l.name))) return false;
    const typedByUser = l.section === "buy" && !l.recipes.length;
    return typedByUser || l.checked && statusOf(pantry, { key: nameKey(l.name) }).status !== "pantry";
  });
  const extras = existing.split(/^## Extras[ \t]*$/m)[1]?.trim() ?? "";
  const list = (s) => lines2.filter((l) => l.section === s).map(render);
  const block = (title, body) => [`## ${title}`, "", ...body.length ? [...body, ""] : []];
  return [
    `# Shopping for the week of ${weekStart}`,
    "",
    "*Add your own items under Extras. Updating the list rewrites the other sections.*",
    "",
    ...block(SECTION_TITLE.buy, list("buy")),
    ...block(SECTION_TITLE.low, list("low")),
    ...block(SECTION_TITLE.extras, [...extras ? [extras] : [], ...rescued.map((l) => render({ ...l, recipes: [] }))])
  ].join("\n").trimEnd() + "\n";
}
function addExtra(markdown, name) {
  const entry = `- [ ] ${name.replace(/\s+/g, " ").trim()}`;
  const [before, after] = markdown.split(/^## Extras[ \t]*$/m);
  const body = after?.trim();
  return `${before.trimEnd()}

## Extras

${body ? `${body}
` : ""}${entry}
`;
}
function editLines(markdown, targets, edit) {
  const lines2 = markdown.split("\n");
  for (const t of targets) {
    if (lines2[t.line] !== t.source) throw new Error("The shopping list just changed. Please try again.");
    lines2[t.line] = edit(t.source);
  }
  return lines2.filter((l) => l !== null).join("\n");
}
function setChecked(markdown, line, checked) {
  return editLines(markdown, [line], (s) => s.replace(/^(\s*[-*+]\s+)(?:\[.\]\s+)?/, (_, bullet) => `${bullet}[${checked ? "x" : " "}] `));
}
function removeLines(markdown, lines2) {
  return editLines(markdown, lines2, () => null);
}

// src/store.ts
var KitchenStore = class {
  queue = Promise.resolve();
  app;
  settings;
  constructor(app, settings) {
    this.app = app;
    this.settings = settings;
  }
  get recipesFolder() {
    return (0, import_obsidian3.normalizePath)(this.settings().recipesFolder);
  }
  kitchenPath(name) {
    return (0, import_obsidian3.normalizePath)(`${this.settings().kitchenFolder}/${name}`);
  }
  get pantryPath() {
    return this.kitchenPath("Pantry.md");
  }
  get planPath() {
    return this.kitchenPath("Meal Plan.md");
  }
  shoppingPath(week) {
    return this.kitchenPath(`Shopping/Week of ${week}.md`);
  }
  thisWeek() {
    return startOfWeek(toIso(/* @__PURE__ */ new Date()), this.settings().firstDay);
  }
  nextWeek() {
    return addDays(this.thisWeek(), 7);
  }
  /** Whether a change at `path` can affect what Kitchen shows. */
  owns(path) {
    return [this.recipesFolder, (0, import_obsidian3.normalizePath)(this.settings().kitchenFolder)].some((f) => f === "/" || path === f || path.startsWith(`${f}/`));
  }
  async read(path) {
    const file = this.app.vault.getFileByPath(path);
    return file ? this.app.vault.cachedRead(file) : null;
  }
  async readRecipe(file) {
    return { file, name: file.basename, ingredients: parseRecipe(await this.app.vault.cachedRead(file)) };
  }
  async load() {
    const prefix = this.recipesFolder === "/" ? "" : `${this.recipesFolder}/`;
    const files = this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix));
    const [recipes, pantry, plan] = await Promise.all([
      Promise.all(files.map((f) => this.readRecipe(f))),
      this.read(this.pantryPath),
      this.read(this.planPath)
    ]);
    recipes.sort((a, b) => a.name.localeCompare(b.name));
    const byPath = new Map(recipes.map((r) => [r.file.path, r]));
    const meals = await Promise.all(parsePlan(plan ?? "").map(async (meal) => {
      const file = meal.link ? this.app.metadataCache.getFirstLinkpathDest(meal.link, this.planPath) : null;
      const recipe = file ? byPath.get(file.path) ?? await this.readRecipe(file) : null;
      return { ...meal, recipe };
    }));
    return { recipes, pantry: parsePantry(pantry ?? ""), meals };
  }
  render(data, week, existing) {
    const end = addDays(week, 7);
    const planned = data.meals.filter((m) => m.date >= week && m.date < end && !m.cooked).flatMap((m) => m.recipe?.ingredients ? [{ link: m.link, ingredients: m.recipe.ingredients }] : []);
    return renderShopping(week, buildShopping(planned, data.pantry), data.pantry, existing);
  }
  async loadShopping(data, week) {
    const text = await this.read(this.shoppingPath(week));
    return {
      lines: parseShopping(text ?? ""),
      exists: text !== null,
      stale: text !== null && this.render(data, week, text) !== text
    };
  }
  async updateShopping(week) {
    const data = await this.load();
    await this.edit(this.shoppingPath(week), "", (text) => this.render(data, week, text));
  }
  editPantry(fn) {
    return this.edit(this.pantryPath, EMPTY_PANTRY, fn);
  }
  editPlan(fn) {
    return this.edit(this.planPath, EMPTY_PLAN, fn);
  }
  editShopping(week, fn) {
    return this.edit(this.shoppingPath(week), "", fn);
  }
  /** Edits run one at a time, so two quick clicks can't both try to create the same note. */
  edit(path, initial, fn) {
    const run = this.queue.then(async () => {
      const file = this.app.vault.getFileByPath(path);
      if (file) await this.app.vault.process(file, fn);
      else await this.create(path, fn(initial));
    });
    this.queue = run.catch(() => void 0);
    return run;
  }
  async create(path, text) {
    const folder = path.split("/").slice(0, -1).join("/");
    if (folder && !(this.app.vault.getAbstractFileByPath(folder) instanceof import_obsidian3.TFolder)) {
      await this.app.vault.createFolder(folder);
    }
    return this.app.vault.create(path, text);
  }
  async createRecipe(name, draft) {
    const clean = name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
    if (!clean) throw new Error("Give the recipe a name.");
    const path = (0, import_obsidian3.normalizePath)(`${this.recipesFolder}/${clean}.md`);
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error(`A recipe called "${clean}" already exists.`);
    return this.create(path, renderRecipe(draft));
  }
  linkTo(recipe) {
    return this.app.metadataCache.fileToLinktext(recipe.file, this.planPath);
  }
};

// src/view.ts
var import_obsidian4 = require("obsidian");
var VIEW_TYPE = "kitchen-view";
var TABS = [
  ["plan", "Plan", "calendar-days"],
  ["shopping", "Shopping", "shopping-cart"],
  ["pantry", "Pantry", "package"],
  ["recipes", "Recipes", "book-open"]
];
var STATUS_ICON = { pantry: "check", low: "battery-low", shop: "shopping-cart" };
var LEVEL_CHOICES = LEVELS.map((value) => ({ value, label: LEVEL_LABEL[value] }));
var KitchenView = class extends import_obsidian4.ItemView {
  plugin;
  tab = "plan";
  week;
  drafts = {};
  renderId = 0;
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.week = plugin.store.nextWeek();
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Kitchen";
  }
  getIcon() {
    return "chef-hat";
  }
  get store() {
    return this.plugin.store;
  }
  async onOpen() {
    await this.refresh();
  }
  async show(tab, week) {
    this.tab = tab;
    if (week) this.week = week;
    await this.refresh();
  }
  /** Called when the first day of the week changes. */
  async realign() {
    this.week = this.store.nextWeek();
    await this.refresh();
  }
  async refresh() {
    const id = ++this.renderId;
    const data = await this.store.load();
    const shopping = this.tab === "shopping" ? await this.store.loadShopping(data, this.week) : null;
    if (id !== this.renderId) return;
    const root = this.contentEl;
    const scroll = root.scrollTop;
    const focused = root.ownerDocument.activeElement;
    const focusKey = focused && root.contains(focused) ? focused.getAttribute("data-focus") : null;
    root.empty();
    root.addClass("kitchen");
    this.renderTabs(root);
    if (this.tab === "plan") this.renderPlan(root, data);
    else if (this.tab === "shopping") this.renderShopping(root, data, shopping);
    else if (this.tab === "pantry") this.renderPantry(root, data);
    else this.renderRecipes(root, data);
    root.scrollTop = scroll;
    if (focusKey) root.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }
  /** Run a change and report any failure. The vault's change event redraws the view. */
  run(action) {
    action().catch((e) => {
      notifyError(e);
      void this.refresh();
    });
  }
  // ---- Shared pieces ----
  renderTabs(root) {
    const nav = root.createDiv({ cls: "kitchen-tabs", attr: { role: "tablist" } });
    for (const [tab, label, icon] of TABS) {
      const b = nav.createEl("button", { attr: { role: "tab", "aria-selected": String(tab === this.tab), "data-focus": `tab-${tab}` } });
      (0, import_obsidian4.setIcon)(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.onclick = () => {
        this.contentEl.scrollTop = 0;
        void this.show(tab);
      };
    }
  }
  iconButton(parent, icon, label, onClick) {
    const b = parent.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, "data-focus": label } });
    (0, import_obsidian4.setIcon)(b, icon);
    b.onclick = onClick;
  }
  renderWeekNav(root) {
    const bar = root.createDiv({ cls: "kitchen-bar" });
    const go = (week) => {
      this.week = week;
      void this.refresh();
    };
    this.iconButton(bar, "chevron-left", "Previous week", () => go(addDays(this.week, -7)));
    this.iconButton(bar, "chevron-right", "Next week", () => go(addDays(this.week, 7)));
    const day = { day: "numeric", month: "short" };
    bar.createEl("h3", { text: `${formatDate(this.week, day)} \u2013 ${formatDate(addDays(this.week, 6), { ...day, year: "numeric" })}` });
    for (const [label, week] of [["This week", this.store.thisWeek()], ["Coming week", this.store.nextWeek()]]) {
      const b = bar.createEl("button", { text: label, attr: { "aria-pressed": String(week === this.week), "data-focus": label } });
      b.onclick = () => go(week);
    }
    bar.createDiv({ cls: "kitchen-spacer" });
    return bar;
  }
  addField(parent, id, placeholder, onSubmit) {
    const form = parent.createEl("form", { cls: "kitchen-add" });
    const input = form.createEl("input", { type: "text", placeholder, attr: { "aria-label": placeholder, "data-focus": id } });
    input.value = this.drafts[id] ?? "";
    input.oninput = () => {
      this.drafts[id] = input.value;
    };
    form.createEl("button", { text: "Add", type: "submit" });
    form.onsubmit = (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      this.drafts[id] = input.value = "";
      this.run(() => onSubmit(value));
    };
  }
  openNote(path, e) {
    void this.app.workspace.openLinkText(path, "", e && (e.metaKey || e.ctrlKey) ? "tab" : true);
  }
  count(recipe, pantry) {
    return (recipe.ingredients ?? []).filter((i) => statusOf(pantry, i).status === "shop").length;
  }
  // ---- Plan ----
  renderPlan(root, data) {
    const bar = this.renderWeekNav(root);
    const generate = bar.createEl("button", { text: "Make shopping list", cls: "mod-cta" });
    generate.onclick = () => this.run(async () => {
      await this.store.updateShopping(this.week);
      await this.show("shopping");
    });
    const grid = root.createDiv({ cls: "kitchen-week" });
    const today = toIso(/* @__PURE__ */ new Date());
    for (const date of weekDates(this.week)) {
      const day = grid.createDiv({ cls: "kitchen-day" });
      day.toggleClass("is-today", date === today);
      const head = day.createDiv({ cls: "kitchen-day-head" });
      head.createEl("h4", { text: formatDate(date, { weekday: "long" }) });
      head.createSpan({ cls: "kitchen-muted", text: date === today ? "Today" : formatDate(date, { day: "numeric", month: "short" }) });
      for (const meal of data.meals.filter((m) => m.date === date)) this.renderMeal(day, meal, data);
      const add = day.createEl("button", { cls: "kitchen-add-dinner", attr: { "data-focus": `add-${date}` } });
      (0, import_obsidian4.setIcon)(add.createSpan(), "plus");
      add.createSpan({ text: "Add dinner" });
      add.onclick = () => this.pickRecipe(data, date);
    }
  }
  pickRecipe(data, date) {
    if (!data.recipes.length) {
      new import_obsidian4.Notice("No recipes yet. Save one first.");
      this.plugin.newRecipe();
      return;
    }
    const label = (r) => {
      const n = this.count(r, data.pantry);
      return r.ingredients ? `${r.name} (${n ? `${n} to buy` : "all in pantry"})` : r.name;
    };
    new PickModal(this.app, `Dinner for ${formatDate(date, { weekday: "long" })}`, data.recipes, label, (r) => this.run(() => this.store.editPlan((t) => addMeal(t, date, this.store.linkTo(r))))).open();
  }
  renderMeal(parent, meal, data) {
    const card = parent.createDiv({ cls: "kitchen-meal" });
    card.toggleClass("is-cooked", meal.cooked);
    const head = card.createDiv({ cls: "kitchen-meal-head" });
    const box = head.createEl("input", {
      type: "checkbox",
      attr: { "aria-label": `${meal.title} cooked`, "data-focus": `cooked-${meal.date}-${meal.line}` }
    });
    box.checked = meal.cooked;
    box.onchange = () => this.run(async () => {
      await this.store.editPlan((t) => setCooked(t, meal, box.checked));
      if (box.checked) this.reviewUsed(meal, data.pantry);
    });
    const { recipe } = meal;
    if (recipe) {
      const link = head.createEl("a", { cls: "kitchen-meal-name", text: meal.title, href: "#" });
      link.onclick = (e) => {
        e.preventDefault();
        this.openNote(recipe.file.path, e);
      };
    } else head.createSpan({ cls: "kitchen-meal-name", text: meal.title });
    this.iconButton(head, "x", `Remove ${meal.title}`, () => this.run(() => this.store.editPlan((t) => removeMeal(t, meal))));
    if (meal.cooked) return;
    if (!recipe?.ingredients) {
      if (meal.link) {
        card.createDiv({
          cls: "kitchen-muted",
          text: recipe ? "Add an Ingredients heading to this recipe to check it against the pantry." : "This recipe note no longer exists."
        });
      }
      return;
    }
    const checked = recipe.ingredients.map((ing) => ({ ing, ...statusOf(data.pantry, ing) }));
    const shop = checked.filter((c) => c.status === "shop");
    const home = checked.filter((c) => c.status !== "shop");
    for (const [title, group] of [["To buy", shop], ["From the pantry", home]]) {
      if (!group.length) continue;
      card.createDiv({ cls: "kitchen-group", text: `${title} (${group.length})` });
      for (const c of group) this.renderIngredient(card, c.ing, c.status, c.item, data);
    }
  }
  renderIngredient(parent, ing, status, item, data) {
    const row = parent.createEl("button", { cls: `kitchen-ingredient is-${status}` });
    (0, import_obsidian4.setIcon)(row.createSpan({ cls: "kitchen-icon" }), STATUS_ICON[status]);
    row.createSpan({ text: ing.raw });
    if (status === "low") row.createSpan({ cls: "kitchen-tag", text: "Low" });
    row.onclick = (e) => {
      const menu = new import_obsidian4.Menu();
      const name = item?.name ?? ing.name;
      for (const { value, label } of LEVEL_CHOICES) {
        if (value === "out" && !item) continue;
        menu.addItem((i) => i.setTitle(`${item ? "Pantry" : "Add to pantry"}: ${label}`).setChecked(item?.level === value).onClick(() => this.run(() => this.store.editPantry((t) => setLevel(t, name, value)))));
      }
      if (!item && data.pantry.length) {
        menu.addSeparator();
        menu.addItem((i) => i.setTitle("Same as a pantry item\u2026").setIcon("link").onClick(() => new PickModal(this.app, `"${ing.name}" is the same as\u2026`, data.pantry, (p) => p.name, (p) => this.run(() => this.store.editPantry((t) => addAlias(t, p.key, ing.name)))).open()));
      }
      if (e.detail === 0) {
        const r = row.getBoundingClientRect();
        menu.showAtPosition({ x: r.left, y: r.bottom }, row.ownerDocument);
      } else menu.showAtMouseEvent(e);
    };
  }
  /** After cooking, ask what happened to each pantry item the recipe used. */
  reviewUsed(meal, pantry) {
    const used = /* @__PURE__ */ new Map();
    for (const ing of meal.recipe?.ingredients ?? []) {
      const { item, status } = statusOf(pantry, ing);
      if (item && status !== "shop") used.set(item.key, item);
    }
    if (!used.size) return;
    const items = [...used.values()];
    new ReviewModal(this.app, {
      title: `You cooked ${meal.title}`,
      intro: "How much is left of the pantry items it used? Out keeps an item in your pantry list; Remove deletes it.",
      choices: [...LEVEL_CHOICES, { value: "remove", label: "Remove" }],
      rows: items.map((i) => ({ label: i.name, value: i.level })),
      save: (values) => this.store.editPantry((text) => items.reduce((t, item, i) => {
        const v = values[i];
        if (v === item.level) return t;
        return v === "remove" ? removeItem(t, item.key) : setLevel(t, item.name, v);
      }, text))
    }).open();
  }
  // ---- Shopping ----
  renderShopping(root, data, state) {
    const bar = this.renderWeekNav(root);
    const update = () => this.run(() => this.store.updateShopping(this.week));
    if (!state.exists) {
      const empty = root.createDiv({ cls: "kitchen-empty" });
      empty.createEl("p", { text: "No shopping list for this week yet." });
      empty.createEl("button", { text: "Make shopping list", cls: "mod-cta" }).onclick = update;
      return;
    }
    const week = this.week;
    this.iconButton(bar, "file-text", "Open as note", (e) => this.openNote(this.store.shoppingPath(week), e));
    const done = state.lines.filter((l) => l.checked);
    const put = bar.createEl("button", { text: "Put ticked items in pantry" });
    put.disabled = !done.length;
    put.onclick = () => this.putAway(week, done, data.pantry);
    if (state.stale) {
      const note = root.createDiv({ cls: "kitchen-notice" });
      note.createSpan({ text: "Your plan or pantry changed since this list was made." });
      note.createEl("button", { text: "Update list", cls: "mod-cta" }).onclick = update;
    }
    for (const section of Object.keys(SECTION_TITLE)) {
      const lines2 = state.lines.filter((l) => l.section === section);
      if (!lines2.length && section === "low") continue;
      root.createEl("h4", { text: SECTION_TITLE[section] });
      if (!lines2.length && section === "buy") root.createEl("p", { cls: "kitchen-muted", text: "Nothing to buy for the planned dinners." });
      for (const line of lines2) this.renderShoppingLine(root, week, line);
    }
    this.addField(root, "extra", "Add an item", (v) => this.store.editShopping(week, (t) => addExtra(t, v)));
  }
  renderShoppingLine(root, week, line) {
    const row = root.createEl("label", { cls: "kitchen-row" });
    row.toggleClass("is-checked", line.checked);
    const box = row.createEl("input", { type: "checkbox", attr: { "data-focus": `buy-${line.section}-${line.name}` } });
    box.checked = line.checked;
    box.onchange = () => this.run(() => this.store.editShopping(week, (t) => setChecked(t, line, box.checked)));
    row.createSpan({ cls: "kitchen-row-name", text: line.name });
    row.createSpan({ text: line.amount });
    row.createSpan({ cls: "kitchen-muted kitchen-row-recipes", text: line.recipes.map((r) => r.split("/").pop()).join(", ") });
  }
  putAway(week, lines2, pantry) {
    new ReviewModal(this.app, {
      title: "Put shopping away",
      intro: "Items you add to the pantry come off this list. Skipped items stay ticked.",
      choices: [{ value: "plenty", label: "Plenty" }, { value: "low", label: "Low" }, { value: "skip", label: "Skip" }],
      // Hand-typed extras are often not food, so skip those unless the pantry already tracks them.
      rows: lines2.map((l) => ({
        label: l.name,
        value: l.section === "extras" && !findItem(pantry, statusKey(l)) ? "skip" : "plenty"
      })),
      save: async (values) => {
        const added = lines2.filter((_, i) => values[i] !== "skip");
        await this.store.editPantry((text) => lines2.reduce((t, l, i) => {
          const v = values[i];
          return v === "skip" ? t : setLevel(t, l.name, v);
        }, text));
        await this.store.editShopping(week, (t) => removeLines(t, added));
      }
    }).open();
  }
  // ---- Pantry ----
  renderPantry(root, data) {
    const bar = root.createDiv({ cls: "kitchen-bar" });
    this.addField(bar, "pantry", "Add a pantry item", (v) => {
      const existing = findItem(data.pantry, statusKey({ name: v }));
      if (existing) new import_obsidian4.Notice(`${existing.name} is already in your pantry. Set to Plenty.`);
      return this.store.editPantry((t) => setLevel(t, v, "plenty"));
    });
    bar.createDiv({ cls: "kitchen-spacer" });
    this.iconButton(bar, "file-text", "Open as note", (e) => {
      if (this.app.vault.getFileByPath(this.store.pantryPath)) this.openNote(this.store.pantryPath, e);
      else new import_obsidian4.Notice("Add an item first to create the pantry note.");
    });
    if (!data.pantry.length) {
      root.createDiv({ cls: "kitchen-empty" }).createEl("p", { text: "Your pantry is empty. Add what you keep at home, such as rice, olive oil or eggs." });
    }
    for (const level of LEVELS) {
      const items = data.pantry.filter((i) => i.level === level).sort((a, b) => a.name.localeCompare(b.name));
      if (!items.length) continue;
      root.createEl("h4", { text: `${LEVEL_LABEL[level]} (${items.length})` });
      for (const item of items) {
        const row = root.createDiv({ cls: "kitchen-row" });
        const name = row.createDiv({ cls: "kitchen-row-name", text: item.name });
        if (item.aliases.length) name.createDiv({ cls: "kitchen-muted", text: `Also: ${item.aliases.join(", ")}` });
        segmented(row, item.name, LEVEL_CHOICES, item.level, (v) => this.run(() => this.store.editPantry((t) => setLevel(t, item.name, v))));
        this.iconButton(row, "trash-2", `Remove ${item.name}`, () => this.run(() => this.store.editPantry((t) => removeItem(t, item.key))));
      }
    }
  }
  // ---- Recipes ----
  renderRecipes(root, data) {
    const bar = root.createDiv({ cls: "kitchen-bar" });
    const search = bar.createEl("input", { type: "search", placeholder: "Search recipes", attr: { "aria-label": "Search recipes", "data-focus": "search" } });
    search.value = this.drafts["search"] ?? "";
    bar.createDiv({ cls: "kitchen-spacer" });
    bar.createEl("button", { text: "New recipe", cls: "mod-cta" }).onclick = () => this.plugin.newRecipe();
    const list = root.createDiv();
    const draw = () => {
      list.empty();
      const query = search.value.trim().toLowerCase();
      const hits = data.recipes.filter((r) => r.name.toLowerCase().includes(query) || r.ingredients?.some((i) => i.raw.toLowerCase().includes(query)));
      if (!hits.length) {
        list.createDiv({ cls: "kitchen-empty" }).createEl("p", { text: query ? "No recipes match." : `No recipes yet. Save one here, or put notes in "${this.store.recipesFolder}".` });
      }
      for (const r of hits) {
        const row = list.createDiv({ cls: "kitchen-row" });
        const link = row.createEl("a", { cls: "kitchen-row-name", text: r.name, href: "#" });
        link.onclick = (e) => {
          e.preventDefault();
          this.openNote(r.file.path, e);
        };
        const n = this.count(r, data.pantry);
        row.createSpan({ cls: "kitchen-muted", text: !r.ingredients ? "No Ingredients heading" : n ? `${n} of ${r.ingredients.length} to buy` : "All in pantry" });
      }
    };
    search.oninput = () => {
      this.drafts["search"] = search.value;
      draw();
    };
    draw();
  }
};
var statusKey = ({ name }) => parseIngredient(name).key;

// src/main.ts
var KitchenPlugin = class extends import_obsidian5.Plugin {
  settings = DEFAULT_SETTINGS;
  store;
  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...await this.loadData() };
    this.store = new KitchenStore(this.app, () => this.settings);
    this.registerView(VIEW_TYPE, (leaf) => new KitchenView(leaf, this));
    this.addSettingTab(new KitchenSettingTab(this.app, this));
    this.addRibbonIcon("chef-hat", "Open Kitchen", () => void this.open("plan"));
    this.addCommand({ id: "open-plan", name: "Plan dinners", callback: () => void this.open("plan") });
    this.addCommand({ id: "open-pantry", name: "Open pantry", callback: () => void this.open("pantry") });
    this.addCommand({ id: "new-recipe", name: "New recipe", callback: () => this.newRecipe() });
    this.addCommand({
      id: "make-shopping-list",
      name: "Make shopping list for the coming week",
      callback: async () => {
        const week = this.store.nextWeek();
        try {
          await this.store.updateShopping(week);
          await this.open("shopping", week);
        } catch (e) {
          notifyError(e);
        }
      }
    });
    const refresh = (0, import_obsidian5.debounce)(() => this.views().forEach((v) => void v.refresh()), 50);
    const onChange = (path) => {
      if (this.store.owns(path)) refresh();
    };
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(this.app.vault.on("create", (f) => onChange(f.path)));
      this.registerEvent(this.app.vault.on("modify", (f) => onChange(f.path)));
      this.registerEvent(this.app.vault.on("delete", (f) => onChange(f.path)));
      this.registerEvent(this.app.vault.on("rename", (f, old) => {
        onChange(f.path);
        onChange(old);
      }));
      this.registerEvent(this.app.metadataCache.on("resolved", refresh));
      refresh();
    });
  }
  views() {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map((l) => l.view).filter((v) => v instanceof KitchenView);
  }
  async open(tab, week) {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
    if (leaf.view instanceof KitchenView) await leaf.view.show(tab, week);
  }
  newRecipe() {
    new NewRecipeModal(this.app, async (name, draft) => {
      const file = await this.store.createRecipe(name, draft);
      new import_obsidian5.Notice(`Saved ${file.basename}.`);
    }).open();
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.views().forEach((v) => void v.realign());
  }
};
