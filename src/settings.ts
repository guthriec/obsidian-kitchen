import { type App, PluginSettingTab, Setting } from "obsidian";
import { WEEKDAYS } from "./core/dates.ts";
import type KitchenPlugin from "./main.ts";

export interface KitchenSettings {
  /** Path from the top of the vault. Empty means "Recipes" next to the meal plan. */
  recipesFolder: string;
  /** 0 (Sunday) to 6 (Saturday). */
  firstDay: number;
}

export const DEFAULT_SETTINGS: KitchenSettings = { recipesFolder: "", firstDay: 1 };

export class KitchenSettingTab extends PluginSettingTab {
  private plugin: KitchenPlugin;

  constructor(app: App, plugin: KitchenPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl, plugin } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("Recipes folder")
      .setDesc("Every note in this folder is treated as a recipe. Leave empty to use the Recipes folder next to your meal plan.")
      .addText((t) =>
        t.setPlaceholder("Next to the meal plan").setValue(plugin.settings.recipesFolder).onChange(async (v) => {
          plugin.settings.recipesFolder = v.trim();
          await plugin.saveSettings();
        }));
    new Setting(containerEl).setName("First day of the week").addDropdown((d) => {
      WEEKDAYS.forEach((day, i) => d.addOption(String(i), day));
      d.setValue(String(plugin.settings.firstDay)).onChange(async (v) => {
        plugin.settings.firstDay = Number(v);
        await plugin.saveSettings();
      });
    });
  }
}
