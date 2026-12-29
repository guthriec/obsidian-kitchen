import { debounce, Notice, Plugin, type ViewState, WorkspaceLeaf } from "obsidian";
import { NewRecipeModal, notifyError } from "./modals.ts";
import { DEFAULT_SETTINGS, type KitchenSettings, KitchenSettingTab } from "./settings.ts";
import { KitchenStore, type Tab } from "./store.ts";
import { KitchenView, VIEW_TYPE } from "./view.ts";

export default class KitchenPlugin extends Plugin {
  settings: KitchenSettings = DEFAULT_SETTINGS;
  store!: KitchenStore;
  /** Panes where the user chose to edit a Kitchen note as Markdown, and which note. */
  private asMarkdown = new WeakMap<WorkspaceLeaf, string>();

  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    this.store = new KitchenStore(this.app, () => this.settings);
    this.registerView(VIEW_TYPE, (leaf) => new KitchenView(leaf, this));
    this.addSettingTab(new KitchenSettingTab(this.app, this));
    this.openNotesInKitchen();
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file, _source, leaf) => {
      if (!leaf || leaf.view.getViewType() !== "markdown" || !this.store.screenFor(file.path)) return;
      menu.addItem((i) => i.setTitle("Open in Kitchen").setIcon("chef-hat").setSection("pane").onClick(() => {
        this.asMarkdown.delete(leaf);
        void leaf.setViewState({ type: VIEW_TYPE, state: { file: file.path }, active: true });
      }));
    }));

    this.addCommand({ id: "open-plan", name: "Plan dinners", callback: () => void this.open("plan") });
    this.addCommand({ id: "open-pantry", name: "Open pantry", callback: () => void this.open("pantry") });
    this.addCommand({ id: "new-recipe", name: "New recipe", callback: () => this.newRecipe() });
    this.addCommand({
      id: "open-shopping",
      name: "Open shopping list for the coming week",
      callback: async () => {
        try {
          await this.open("shopping");
        } catch (e) {
          notifyError(e);
        }
      },
    });

    const refresh = debounce(() => this.views().forEach((v) => void v.refresh()), 50);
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
      // Convert Kitchen notes that were already open when the plugin loaded.
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        const state = leaf.getViewState();
        if (this.store.screenFor(String(state.state?.file ?? ""))) void leaf.setViewState(state);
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
          const screen = plugin.store.screenFor(path);
          if (screen) view = { ...view, type: VIEW_TYPE, state: { file: path, ...screen } };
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

  async open(tab: Tab, week = this.store.nextWeek()) {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? workspace.getLeaf("tab");
    await this.show(leaf, tab, week);
    await workspace.revealLeaf(leaf);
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
