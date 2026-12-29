import { type App, PluginSettingTab, Setting } from "obsidian";
import { WEEKDAYS } from "./core/dates.ts";
import type KitchenPlugin from "./main.ts";

export interface KitchenSettings {
  recipesFolder: string;
  kitchenFolder: string;
  /** 0 (Sunday) to 6 (Saturday). */
  firstDay: number;
}

export const DEFAULT_SETTINGS: KitchenSettings = { recipesFolder: "Recipes", kitchenFolder: "Kitchen", firstDay: 1 };

export class KitchenSettingTab extends PluginSettingTab {
  private plugin: KitchenPlugin;

  constructor(app: App, plugin: KitchenPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl, plugin } = this;
    containerEl.empty();
    const folder = (key: "recipesFolder" | "kitchenFolder", name: string, desc: string) =>
      new Setting(containerEl).setName(name).setDesc(desc).addText((t) =>
        t.setPlaceholder(DEFAULT_SETTINGS[key]).setValue(plugin.settings[key]).onChange(async (v) => {
          plugin.settings[key] = v.trim() || DEFAULT_SETTINGS[key];
          await plugin.saveSettings();
        }));
    folder("recipesFolder", "Recipes folder", "Every note in this folder is treated as a recipe.");
    folder("kitchenFolder", "Kitchen folder", "Holds the meal plan, pantry and shopping lists. Existing notes are not moved when you change this.");
    new Setting(containerEl).setName("First day of the week").addDropdown((d) => {
      WEEKDAYS.forEach((day, i) => d.addOption(String(i), day));
      d.setValue(String(plugin.settings.firstDay)).onChange(async (v) => {
        plugin.settings.firstDay = Number(v);
        await plugin.saveSettings();
      });
    });
  }
}
