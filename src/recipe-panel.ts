import { type MarkdownView } from "obsidian";
import { statusOf } from "./core/pantry.ts";
import { type IngredientHost, renderIngredients } from "./ingredient-list.ts";

const COLLAPSED = "kitchen-recipe-panel-collapsed";

/** What to buy for a recipe and what the pantry has, shown at the top of its note. */
export class RecipePanel {
  private el = createDiv({ cls: "kitchen kitchen-recipe-panel" });
  private host: IngredientHost;
  private view: MarkdownView;
  private drawn = "";
  private drawId = 0;
  /** Reading view builds its header late and may rebuild it, which drops the panel. */
  private observer = new MutationObserver(() => { if (this.drawn && !this.el.isConnected) this.place(); });

  constructor(host: IngredientHost, view: MarkdownView) {
    this.host = host;
    this.view = view;
    this.observer.observe(view.contentEl, { childList: true, subtree: true });
  }

  async refresh(): Promise<void> {
    const { file } = this.view;
    if (!file) return;
    const id = ++this.drawId;
    const { recipe, pantry } = await this.host.store.loadRecipe(file);
    if (id !== this.drawId) return; // A newer refresh has started, or the panel was removed.
    const ingredients = recipe.ingredients ?? [];
    if (!ingredients.length) {
      this.drawn = "";
      this.el.remove();
      return;
    }
    this.place();
    // Redrawing on every save would make the note jump while someone is typing in it.
    const drawn = JSON.stringify([file.path, ingredients, pantry]);
    if (drawn === this.drawn) return;
    this.drawn = drawn;

    this.el.empty();
    const { app } = this.host;
    const details = this.el.createEl("details");
    details.open = !app.loadLocalStorage(COLLAPSED);
    details.ontoggle = () => app.saveLocalStorage(COLLAPSED, details.open ? null : true);
    const toBuy = ingredients.filter((i) => statusOf(pantry, i).status === "shop").length;
    details.createEl("summary", { text: toBuy ? `${toBuy} to buy, ${ingredients.length - toBuy} in the pantry` : "Everything is in the pantry" });
    renderIngredients(this.host, details, ingredients.map((ing) => ({ ing })), pantry);
  }

  /** Put the panel under the note's title and properties, so that it scrolls with the text. */
  private place() {
    const { contentEl } = this.view;
    if (this.view.getMode() === "preview") {
      const header = contentEl.querySelector(".markdown-reading-view .mod-header");
      if (header && this.el.parentElement !== header) header.append(this.el);
    } else {
      const text = contentEl.querySelector(".markdown-source-view .cm-contentContainer");
      if (text && this.el.nextElementSibling !== text) text.before(this.el);
    }
  }

  remove() {
    this.drawId++;
    this.observer.disconnect();
    this.el.remove();
  }
}
