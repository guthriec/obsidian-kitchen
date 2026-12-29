import { debounce, Notice, Plugin } from "obsidian";
import { NewRecipeModal, notifyError } from "./modals.ts";
import { DEFAULT_SETTINGS, type KitchenSettings, KitchenSettingTab } from "./settings.ts";
import { KitchenStore } from "./store.ts";
import { KitchenView, type Tab, VIEW_TYPE } from "./view.ts";

export default class KitchenPlugin extends Plugin {
  settings: KitchenSettings = DEFAULT_SETTINGS;
  store!: KitchenStore;

  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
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
      },
    });

    const refresh = debounce(() => this.views().forEach((v) => void v.refresh()), 50);
    const onChange = (path: string) => { if (this.store.owns(path)) refresh(); };
    // Wait for the layout so that loading the vault doesn't fire "create" for every note.
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(this.app.vault.on("create", (f) => onChange(f.path)));
      this.registerEvent(this.app.vault.on("modify", (f) => onChange(f.path)));
      this.registerEvent(this.app.vault.on("delete", (f) => onChange(f.path)));
      this.registerEvent(this.app.vault.on("rename", (f, old) => { onChange(f.path); onChange(old); }));
      this.registerEvent(this.app.metadataCache.on("resolved", refresh));
      refresh();
    });
  }

  private views(): KitchenView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map((l) => l.view).filter((v) => v instanceof KitchenView);
  }

  async open(tab: Tab, week?: string) {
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
      new Notice(`Saved ${file.basename}.`);
    }).open();
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.views().forEach((v) => void v.realign());
  }
}
