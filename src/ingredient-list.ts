import { type App, Menu, setIcon } from "obsidian";
import { type Ingredient, nameKey, parseIngredient } from "./core/ingredients.ts";
import { addAlias, findItem, LEVEL_LABEL, LEVELS, type PantryItem, pantryName, removeAlias, setLevel, type Status, statusOf } from "./core/pantry.ts";
import { isNotBuying, type Meal, setNotBuying } from "./core/plan.ts";
import { PantryPickModal } from "./modals.ts";
import type { KitchenStore } from "./store.ts";

/** What the ingredient list needs from the place showing it. */
export interface IngredientHost {
  app: App;
  store: KitchenStore;
  /** Run a change and report any failure. */
  run(action: () => Promise<unknown>): void;
  /** Go to the pantry and point out the item with this key. */
  showInPantry(key: string): Promise<void>;
}

/** `skip` and `bought` are ingredients the pantry doesn't have, but that need no more shopping. */
type RowStatus = Status | "skip" | "bought";
const STATUS_ICON: Record<RowStatus, string> = { pantry: "check", low: "battery-low", shop: "shopping-cart", skip: "circle-slash", bought: "check" };
export const LEVEL_CHOICES = LEVELS.map((value) => ({ value, label: LEVEL_LABEL[value] }));
export const statusKey = ({ name }: { name: string }) => parseIngredient(name).key;

/**
 * A recipe's ingredients, split by where they come from. Shared by the plan, the recipes tab and recipe notes.
 * `bought` has the keys of ingredients ticked on the week's shopping list, where there is a week.
 */
export function renderIngredients(
  host: IngredientHost, card: HTMLElement, ingredients: { ing: Ingredient; meal?: Meal }[], pantry: PantryItem[], bought: ReadonlySet<string> = new Set(),
) {
  const checked = ingredients.map(({ ing, meal }) => {
    let status: RowStatus = statusOf(pantry, ing).status;
    if (status === "shop" && meal && isNotBuying(meal, ing)) status = "skip";
    else if (status === "shop" && bought.has(ing.key)) status = "bought";
    return { ing, meal, status };
  });
  const groups = [
    ["To buy", checked.filter((c) => c.status === "shop")],
    ["Bought", checked.filter((c) => c.status === "bought")],
    ["Not buying", checked.filter((c) => c.status === "skip")],
    ["From the pantry", checked.filter((c) => c.status === "pantry" || c.status === "low")],
  ] as const;
  for (const [title, group] of groups) {
    if (!group.length) continue;
    card.createDiv({ cls: "kitchen-group", text: `${title} (${group.length})` });
    for (const c of group) renderIngredient(host, card, c.ing, c.status, pantry, c.meal);
  }
}

function renderIngredient(host: IngredientHost, parent: HTMLElement, ing: Ingredient, status: RowStatus, pantry: PantryItem[], meal?: Meal) {
  const row = parent.createEl("button", { cls: `kitchen-ingredient is-${status}` });
  setIcon(row.createSpan({ cls: "kitchen-icon" }), STATUS_ICON[status]);
  row.createSpan({ text: ing.raw });
  if (status === "low") row.createSpan({ cls: "kitchen-tag", text: "Low" });
  const skipped = status === "skip";
  const addSkip = (menu: Menu) => {
    if (!meal || (status !== "shop" && !skipped)) return; // Nothing would be bought anyway.
    menu.addItem((i) => i.setTitle("No need to buy this time").setChecked(skipped)
      .onClick(() => host.run(() => host.store.editPlan((t) => setNotBuying(t, meal, ing, !skipped)))));
    menu.addSeparator();
  };
  row.onclick = (e) => ingredientMenu(host, e, ing.name, pantry, addSkip);
}

/** Everything that links an ingredient to the pantry. Shared by the plan and the shopping list. */
export function ingredientMenu(host: IngredientHost, e: MouseEvent, name: string, pantry: PantryItem[], addFirst?: (menu: Menu) => void) {
  const menu = new Menu();
  addFirst?.(menu);
  const key = nameKey(name);
  const item = findItem(pantry, key);
  const edit = (fn: (text: string) => string) => host.run(() => host.store.editPantry(fn));
  for (const { value, label } of LEVEL_CHOICES) {
    menu.addItem((i) => i.setTitle(`${item ? item.name : `Add "${pantryName(name)}" to pantry`}: ${label}`).setChecked(item?.level === value)
      .onClick(() => edit((t) => setLevel(t, item?.name ?? name, value))));
  }
  menu.addSeparator();
  if (item) menu.addItem((i) => i.setTitle("Show in pantry").setIcon("package").onClick(() => host.run(() => host.showInPantry(item.key))));
  // An ingredient with the item's own name needs no match.
  if (item?.key !== key) {
    menu.addItem((i) => i.setTitle(item ? "Match to a different pantry item…" : "Match to a pantry item…").setIcon("link").onClick(() =>
      new PantryPickModal(host.app, `"${name}" is the same as…`, pantry, (picked, newLevel) => edit((t) =>
        addAlias(newLevel ? setLevel(t, picked, newLevel) : t, statusKey({ name: picked }), name))).open()));
  }
  // The shopping list shows the item's name rather than the recipe's wording, so list all its matches there.
  const forget = item ? (item.key === key ? item.aliases : [name]) : [];
  for (const alias of forget) {
    menu.addItem((i) => i.setTitle(`Forget "${alias}" = ${item!.name}`).setIcon("unlink").onClick(() => edit((t) => removeAlias(t, alias))));
  }
  if (e.type === "click" && e.detail === 0) {
    const el = e.currentTarget as HTMLElement; // Opened from the keyboard, so there is no pointer position.
    const { left, bottom } = el.getBoundingClientRect();
    menu.showAtPosition({ x: left, y: bottom }, el.ownerDocument);
  } else menu.showAtMouseEvent(e);
}
