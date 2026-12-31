import { type App, type FuzzyMatch, FuzzySuggestModal, Modal, Notice, Setting } from "obsidian";
import { nameKey, parseIngredient } from "./core/ingredients.ts";
import { findItem, isTracked, LEVEL_LABEL, LEVELS, type Listing, type PantryItem, pantryName } from "./core/pantry.ts";
import type { RecipeDraft } from "./core/recipe.ts";

export function notifyError(e: unknown): void {
  console.error("Kitchen:", e);
  new Notice(e instanceof Error ? e.message : String(e));
}

export class PickModal<T> extends FuzzySuggestModal<T> {
  private items: T[];
  private label: (item: T) => string;
  private onPick: (item: T) => void;

  constructor(app: App, placeholder: string, items: T[], label: (item: T) => string, onPick: (item: T) => void) {
    super(app);
    this.items = items;
    this.label = label;
    this.onPick = onPick;
    this.setPlaceholder(placeholder);
  }
  getItems() { return this.items; }
  getItemText(item: T) { return this.label(item); }
  onChooseItem(item: T) { this.onPick(item); }
}

/** `isNew` marks an offer to add what was typed, rather than something that already exists. */
interface MatchChoice { name: string; aliases: string[]; level: Listing; isNew?: boolean }

/** Pick what an ingredient is the same as: a pantry item, any other ingredient in use, or a new name. */
export class MatchModal extends FuzzySuggestModal<MatchChoice> {
  private listed: PantryItem[];
  private choices: MatchChoice[];
  private onPick: (name: string, level: Listing) => void;

  constructor(app: App, name: string, pantry: PantryItem[], ingredients: string[], onPick: (name: string, level: Listing) => void) {
    super(app);
    const own = nameKey(name);
    this.listed = pantry.filter((i) => i.key !== own);
    const others = new Map<string, MatchChoice>();
    for (const ing of ingredients) {
      const key = nameKey(ing);
      if (key !== own && !others.has(key) && !findItem(pantry, key)) others.set(key, { name: pantryName(ing), aliases: [], level: "none" });
    }
    this.choices = [
      ...[...this.listed].sort((a, b) => Number(!isTracked(a)) - Number(!isTracked(b))),
      ...[...others.values()].sort((a, b) => a.name.localeCompare(b.name)),
    ];
    this.onPick = onPick;
    this.setPlaceholder(`"${name}" is the same as…`);
    this.emptyStateText = "Type the name to use instead.";
  }
  getItems(): MatchChoice[] { return this.choices; }
  getItemText({ name, aliases }: MatchChoice) { return [name, ...aliases].join(", "); }

  getSuggestions(query: string): FuzzyMatch<MatchChoice>[] {
    const found = super.getSuggestions(query);
    if (!query.trim()) return found;
    const key = parseIngredient(query).key;
    const existing = findItem(this.listed, key);
    const add = (level: Listing): MatchChoice => ({ name: pantryName(query), aliases: [], level, isNew: true });
    const extras = existing ? [existing] : [this.choices.find((c) => nameKey(c.name) === key) ?? add("none"), ...LEVELS.map(add)];
    for (const item of extras) {
      if (!found.some((f) => f.item === item)) found.push({ item, match: { score: 0, matches: [] } });
    }
    return found;
  }

  renderSuggestion(match: FuzzyMatch<MatchChoice>, el: HTMLElement) {
    const { name, level, isNew } = match.item;
    if (isNew) {
      el.setText(level === "none" ? `Use "${name}" without adding it to the pantry` : `Add "${name}" to pantry: ${LEVEL_LABEL[level]}`);
      return;
    }
    super.renderSuggestion(match, el);
    if (level === "none") el.createSpan({ cls: "kitchen-muted", text: " (not in pantry)" });
  }

  onChooseItem({ name, level }: MatchChoice) { this.onPick(name, level); }
}

type SaveItem = (name: string, aliases: string[], combine: string[]) => Promise<void>;

export class EditItemModal extends Modal {
  private item: PantryItem;
  private others: PantryItem[];
  private save: SaveItem;

  constructor(app: App, item: PantryItem, pantry: PantryItem[], save: SaveItem) {
    super(app);
    this.item = item;
    // Combining a pantry item into something outside the pantry would lose its level.
    this.others = pantry.filter((i) => i.key !== item.key && (isTracked(item) || !isTracked(i)));
    this.save = save;
  }

  onOpen(): void {
    let { name } = this.item;
    let aliases = this.item.aliases;
    const picked = new Set<PantryItem>();
    const listed = (i: PantryItem) => aliases.some((a) => nameKey(a) === i.key);
    this.setTitle(`Edit ${name}`);
    this.modalEl.addClass("kitchen-recipe-modal");
    new Setting(this.contentEl).setName("Name").addText((t) => t.setValue(name).onChange((v) => { name = v; }));
    const names = new Setting(this.contentEl).setName("Other names").setClass("kitchen-tall")
      .setDesc("One per line. A recipe that uses any of these names counts as using this item.");
    const warning = createDiv({ cls: "kitchen-combine", attr: { "aria-live": "polite" } });
    const explain = () => {
      const gone = [...picked].filter(listed).map((i) => i.name).join(", ");
      warning.setText(gone && `Saving combines ${gone} into this item${isTracked(this.item) ? `, which stays at ${LEVEL_LABEL[this.item.level]}` : ""}.`);
    };
    names.addTextArea((t) => {
      t.setValue(aliases.join("\n")).onChange((v) => { aliases = v.split("\n"); explain(); });
      if (!this.others.length) return;
      names.addButton((b) => b.setButtonText("Add existing item…").onClick(() => {
        const choices = this.others.filter((i) => !listed(i));
        new PickModal(this.app, `${this.item.name} is the same as…`, choices, (i) => [i.name, ...i.aliases].join(", "), (i) => {
          picked.add(i);
          aliases = [...aliases, i.name, ...i.aliases].filter((a) => a.trim());
          t.setValue(aliases.join("\n"));
          explain();
        }).open();
      }));
    });
    this.contentEl.append(warning);
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Save").setCta().onClick(async () => {
      try {
        await this.save(name, aliases, [...picked].map((i) => i.key));
        this.close();
      } catch (e) {
        notifyError(e);
      }
    }));
  }
}

/** Ask for some text: one line, or several when `multiline` is set. */
export class TextModal extends Modal {
  private opts: { title: string; desc: string; value?: string; placeholder: string; multiline?: boolean; save: (value: string) => void };

  constructor(app: App, opts: TextModal["opts"]) {
    super(app);
    this.opts = opts;
  }

  onOpen(): void {
    const { title, desc, value = "", placeholder, multiline, save } = this.opts;
    this.setTitle(title);
    this.modalEl.addClass("kitchen-recipe-modal");
    const submit = () => {
      this.close();
      save(input.value);
    };
    const row = new Setting(this.contentEl).setClass("kitchen-tall").setDesc(desc);
    const attrs = { placeholder, attr: { "aria-label": title } };
    const input: HTMLElement & { value: string } = multiline ? row.controlEl.createEl("textarea", attrs) : row.controlEl.createEl("input", attrs);
    input.value = value;
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.isComposing || (multiline && !e.metaKey && !e.ctrlKey)) return;
      e.preventDefault();
      submit();
    });
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Save").setCta().onClick(submit));
    input.focus();
  }
}

export class NewRecipeModal extends Modal {
  private name = "";
  private draft: RecipeDraft = { servings: "", source: "", ingredients: "", method: "" };
  private save: (name: string, draft: RecipeDraft) => Promise<void>;

  constructor(app: App, save: (name: string, draft: RecipeDraft) => Promise<void>) {
    super(app);
    this.save = save;
  }

  onOpen(): void {
    this.setTitle("New recipe");
    this.modalEl.addClass("kitchen-recipe-modal");
    const { contentEl, draft } = this;
    new Setting(contentEl).setName("Name").addText((t) => t.onChange((v) => { this.name = v; }));
    new Setting(contentEl).setName("Servings").addText((t) => t.onChange((v) => { draft.servings = v; }));
    new Setting(contentEl).setName("Source").setDesc("Link or book, if any.").addText((t) => t.onChange((v) => { draft.source = v; }));
    new Setting(contentEl).setName("Ingredients").setDesc("One per line, amount first.").setClass("kitchen-tall").addTextArea((t) =>
      t.setPlaceholder("400 g spaghetti\n2 cloves garlic, crushed\nOlive oil").onChange((v) => { draft.ingredients = v; }));
    new Setting(contentEl).setName("Method").setDesc("One step per line.").setClass("kitchen-tall").addTextArea((t) =>
      t.onChange((v) => { draft.method = v; }));
    new Setting(contentEl).addButton((b) => b.setButtonText("Save recipe").setCta().onClick(async () => {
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
}

export interface Choice<V extends string> { value: V; label: string }

/** A row of buttons where exactly one is active. */
export function segmented<V extends string>(
  parent: HTMLElement, label: string, choices: Choice<V>[], current: V, onChange: (v: V) => void,
): void {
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

/** Asks for one decision per item. Closing it without saving changes nothing. */
export class ReviewModal<V extends string> extends Modal {
  private opts: {
    title: string;
    intro: string;
    choices: Choice<V>[];
    rows: { label: string; value: V }[];
    save: (values: V[]) => Promise<void>;
  };

  constructor(app: App, opts: ReviewModal<V>["opts"]) {
    super(app);
    this.opts = opts;
  }

  onOpen(): void {
    const { title, intro, choices, rows, save } = this.opts;
    const values = rows.map((r) => r.value);
    this.setTitle(title);
    this.contentEl.createEl("p", { text: intro });
    const list = this.contentEl.createDiv({ cls: "kitchen-review" });
    rows.forEach((row, i) => {
      const el = list.createDiv({ cls: "kitchen-row" });
      el.createSpan({ cls: "kitchen-row-name", text: row.label });
      segmented(el, row.label, choices, row.value, (v) => { values[i] = v; });
    });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Leave pantry as is").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Update pantry").setCta().onClick(async () => {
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
}
