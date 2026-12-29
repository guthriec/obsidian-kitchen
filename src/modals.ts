import { type App, FuzzySuggestModal, Modal, Notice, Setting } from "obsidian";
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
