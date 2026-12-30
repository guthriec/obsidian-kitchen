import { debounce, MarkdownView, Notice, Plugin, TFile, type ViewState, WorkspaceLeaf } from "obsidian";
import { addDays, formatDate, toIso } from "./core/dates.ts";
import { addMeal } from "./core/plan.ts";
import type { IngredientHost } from "./ingredient-list.ts";
import { NewRecipeModal, notifyError, PickModal } from "./modals.ts";
import { RecipePanel } from "./recipe-panel.ts";
import { DEFAULT_SETTINGS, type KitchenSettings, KitchenSettingTab } from "./settings.ts";
import { KitchenStore, type Tab } from "./store.ts";
import { KitchenView, VIEW_TYPE } from "./view.ts";

export default class KitchenPlugin extends Plugin {
  settings: KitchenSettings = DEFAULT_SETTINGS;
  store!: KitchenStore;
  /** Panes where the user chose to edit a Kitchen note as Markdown, and which note. */
  private asMarkdown = new WeakMap<WorkspaceLeaf, string>();
  /** What we add to open recipe notes: an "Add to a day" button in the header, and the ingredients at the top. */
  private recipeNotes = new Map<MarkdownView, { button: HTMLElement; panel: RecipePanel }>();

  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    this.store = new KitchenStore(this.app, () => this.settings);
    this.registerView(VIEW_TYPE, (leaf) => new KitchenView(leaf, this));
    this.addSettingTab(new KitchenSettingTab(this.app, this));
    this.openNotesInKitchen();
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file, _source, leaf) => {
      if (file instanceof TFile && this.store.isRecipe(file)) {
        menu.addItem((i) => i.setTitle("Add to a day…").setIcon("calendar-plus").setSection("action").onClick(() => void this.planRecipe(file)));
      }
      if (!leaf || leaf.view.getViewType() !== "markdown" || !this.store.targetFor(file.path)) return;
      menu.addItem((i) => i.setTitle("Open in Kitchen").setIcon("chef-hat").setSection("pane").onClick(() => {
        this.asMarkdown.delete(leaf);
        void leaf.setViewState({ type: VIEW_TYPE, state: { ...this.store.targetFor(file.path) }, active: true });
      }));
    }));

    this.addRibbonIcon("chef-hat", "Plan dinners", () => { this.open("plan").catch(notifyError); });
    this.addCommand({ id: "open-plan", name: "Plan dinners", callback: () => void this.open("plan") });
    this.addCommand({ id: "open-pantry", name: "Open pantry", callback: () => void this.open("pantry") });
    this.addCommand({
      id: "plan-recipe",
      name: "Add this recipe to a day",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !this.store.isRecipe(file)) return false;
        if (!checking) void this.planRecipe(file);
        return true;
      },
    });
    this.addCommand({ id: "new-recipe", name: "New recipe", callback: () => this.newRecipe() });
    this.addCommand({
      id: "open-shopping",
      name: "Open shopping list",
      callback: async () => {
        try {
          await this.open("shopping");
        } catch (e) {
          notifyError(e);
        }
      },
    });

    this.addCommand({
      id: "create-shortcut",
      name: "Create grocery list shortcut",
      callback: () => {
        this.store.createShortcut().then(({ path, isNew }) =>
          new Notice(isNew ? `Created "${path}". It always opens the current week's list.` : `You already have a shortcut: "${path}".`), notifyError);
      },
    });

    const refresh = debounce(() => {
      this.views().forEach((v) => void v.refresh());
      this.updateRecipeNotes();
    }, 50);
    this.registerEvent(this.app.workspace.on("layout-change", () => this.updateRecipeNotes()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.updateRecipeNotes()));
    this.register(() => this.recipeNotes.forEach(({ button, panel }) => { button.remove(); panel.remove(); }));
    // Wait for the layout so that loading the vault doesn't fire "create" for every note.
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(this.app.vault.on("create", refresh));
      this.registerEvent(this.app.vault.on("modify", refresh));
      this.registerEvent(this.app.vault.on("delete", refresh));
      this.registerEvent(this.app.vault.on("rename", refresh));

      // Keep shopping lists up to date. Obsidian fires "resolved" once changed notes are indexed, which
      // matters because recipes are found through links and Kitchen's notes through their properties.
      // Edits to a list itself don't count, so it never rearranges while someone is typing in it.
      let outdated = false;
      const sync = debounce(() => {
        if (!outdated) return;
        outdated = false;
        this.store.syncShopping().catch((e) => console.error("Kitchen: couldn't update the shopping list", e));
      }, 200, true);
      const onChange = (path: string) => { if (this.store.feedsShopping(path)) outdated = true; };
      this.registerEvent(this.app.metadataCache.on("changed", (f) => onChange(f.path)));
      this.registerEvent(this.app.vault.on("delete", (f) => { onChange(f.path); sync(); }));
      this.registerEvent(this.app.vault.on("rename", (f) => { onChange(f.path); sync(); }));
      this.registerEvent(this.app.metadataCache.on("resolved", () => { refresh(); sync(); }));
      refresh();
      this.updateRecipeNotes();
      // Convert Kitchen notes that were already open when the plugin loaded.
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        const state = leaf.getViewState();
        if (this.store.targetFor(String(state.state?.file ?? ""))) void leaf.setViewState(state);
      }
    });
  }

  /**
   * Obsidian picks a view by file extension and has no API for choosing one per note, so intercept
   * the switch to the Markdown view. This covers the file list, links, search and the quick switcher.
   */
  private openNotesInKitchen() {
    const proto = WorkspaceLeaf.prototype;
    const original = proto.setViewState;
    const plugin = this;
    let active = true;
    const patched = function (this: WorkspaceLeaf, view: ViewState, eState?: any) {
      const path = view.state?.file;
      if (active && view.type === "markdown" && typeof path === "string") {
        if (plugin.asMarkdown.get(this) !== path) {
          plugin.asMarkdown.delete(this);
          const target = plugin.store.targetFor(path);
          if (target) view = { ...view, type: VIEW_TYPE, state: { ...target } };
        }
      }
      return original.call(this, view, eState);
    };
    proto.setViewState = patched;
    this.register(() => {
      active = false; // If another plugin has wrapped this function since, leave it in place as a pass-through.
      if (proto.setViewState === patched) proto.setViewState = original;
    });
  }

  async openAsMarkdown(leaf: WorkspaceLeaf, path: string) {
    this.asMarkdown.set(leaf, path);
    await leaf.setViewState({ type: "markdown", state: { file: path, mode: "source" }, active: true });
  }

  async show(leaf: WorkspaceLeaf, tab: Tab, week: string) {
    const file = await this.store.noteFor(tab, week);
    await leaf.setViewState({ type: VIEW_TYPE, state: { file, tab, week }, active: true });
  }

  private views(): KitchenView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map((l) => l.view).filter((v) => v instanceof KitchenView);
  }

  async open(tab: Tab, week = this.store.recentWeek()): Promise<KitchenView> {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? workspace.getLeaf("tab");
    await this.show(leaf, tab, week);
    await workspace.revealLeaf(leaf);
    return leaf.view as KitchenView;
  }

  /** A pane keeps what we added when it moves to another note, so add, update or remove it to suit. */
  private updateRecipeNotes() {
    const views = this.app.workspace.getLeavesOfType("markdown").map((l) => l.view).filter((v) => v instanceof MarkdownView);
    for (const [view, { button, panel }] of this.recipeNotes) {
      if (views.includes(view) && view.file && this.store.isRecipe(view.file)) continue;
      button.remove();
      panel.remove();
      this.recipeNotes.delete(view);
    }
    for (const view of views) {
      if (!view.file || !this.store.isRecipe(view.file)) continue;
      let added = this.recipeNotes.get(view);
      if (!added) {
        const button = view.addAction("calendar-plus", "Add to a day", () => {
          if (view.file) void this.planRecipe(view.file);
        });
        const host: IngredientHost = {
          app: this.app,
          store: this.store,
          run: (action) => { action().catch(notifyError); },
          showInPantry: async (key) => { await (await this.open("pantry")).showInPantry(key); },
        };
        added = { button, panel: new RecipePanel(host, view) };
        this.recipeNotes.set(view, added);
      }
      added.panel.refresh().catch((e) => console.error("Kitchen: couldn't show the recipe's ingredients", e));
    }
  }

  /** Ask which day to cook a recipe, from today to the end of the coming week. */
  async planRecipe(file: TFile) {
    const { meals, notes } = await this.store.load();
    const today = toIso(new Date());
    const end = addDays(this.store.nextWeek(), 7);
    const days: string[] = [];
    for (let day = today; day < end; day = addDays(day, 1)) days.push(day);
    const name = (day: string) => formatDate(day, { weekday: "long", day: "numeric", month: "short" });
    const label = (day: string) => {
      const planned = [...meals, ...notes].filter((m) => m.date === day).map((m) => m.title).join(", ");
      return `${name(day)}${day === today ? " (today)" : ""}${planned ? ` · ${planned}` : ""}`;
    };
    new PickModal(this.app, `Cook ${file.basename} on…`, days, label, (day) => {
      this.store.editPlan((t) => addMeal(t, day, this.store.linkTo(file)))
        .then(() => new Notice(`Added ${file.basename} to ${name(day)}.`), notifyError);
    }).open();
  }

  newRecipe() {
    new NewRecipeModal(this.app, async (name, draft) => {
      const file = await this.store.createRecipe(name, draft);
      new Notice(`Saved ${file.basename}.`);
    }).open();
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.views().forEach((v) => void v.realign());
  }
}
