import { FileView, Keymap, Menu, Notice, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { addDays, formatDate, toIso, weekDates, weekToShow } from "./core/dates.ts";
import { formatNumber, type Ingredient, nameKey, parseIngredient } from "./core/ingredients.ts";
import {
  addAlias, editItem, findItem, type Level, LEVEL_LABEL, LEVELS, type PantryItem, pantryName, removeAlias, removeItem, setLevel, type Status, statusOf,
} from "./core/pantry.ts";
import { addMeal, addNote, editNote, isNotBuying, type Meal, removeMeal, removeMeals, setCooked, setIngredients, setNotBuying, setScale } from "./core/plan.ts";
import { addExtra, type ParsedLine, removeLines, RESTOCK, RESTOCK_TITLE, type Section, SECTION_TITLE, setChecked } from "./core/shopping.ts";
import type KitchenPlugin from "./main.ts";
import { EditItemModal, notifyError, PantryPickModal, PickModal, ReviewModal, segmented, TextModal } from "./modals.ts";
import type { KitchenData, LooseIngredient, PlannedMeal, Recipe, Tab } from "./store.ts";

export const VIEW_TYPE = "kitchen-view";
const TABS: [Tab, string, string][] = [
  ["plan", "Plan", "calendar-days"],
  ["shopping", "Shopping", "shopping-cart"],
  ["pantry", "Pantry", "package"],
  ["recipes", "Recipes", "book-open"],
];
const STATUS_ICON: Record<Status | "skip", string> = { pantry: "check", low: "battery-low", shop: "shopping-cart", skip: "circle-slash" };
const LEVEL_CHOICES = LEVELS.map((value) => ({ value, label: LEVEL_LABEL[value] }));

/** Shows a Kitchen note (plan, pantry or shopping list) as an interactive screen instead of Markdown. */
export class KitchenView extends FileView {
  allowNoFile = true; // The recipes screen, and weeks without a shopping list, have no note.
  navigation = true;
  private plugin: KitchenPlugin;
  private tab: Tab = "plan";
  private week: string;
  /** The current week when this one was opened, to tell later whether it has ended since. */
  private openedIn: string;
  private drafts: Record<string, string> = {};
  private renderId = 0;
  /** Key of the pantry item to point out after jumping to it. */
  private highlight: string | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: KitchenPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.week = plugin.store.recentWeek();
    this.openedIn = plugin.store.thisWeek();
    this.addAction("file-pen-line", "Edit as Markdown", () => {
      if (this.file) this.run(() => this.plugin.openAsMarkdown(this.leaf, this.file!.path));
      else new Notice("This screen has no note to edit.");
    });
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return this.file?.basename ?? TABS.find(([tab]) => tab === this.tab)![1]; }
  getIcon() { return "chef-hat"; }

  private get store() { return this.plugin.store; }

  getState(): Record<string, unknown> {
    return { ...super.getState(), tab: this.tab, week: this.week, openedIn: this.openedIn };
  }

  async setState(state: any, result: ViewStateResult): Promise<void> {
    const before = `${this.tab} ${this.week}`;
    const screen = typeof state?.file === "string" ? this.store.screenFor(state.file) : null;
    this.tab = screen?.tab ?? state?.tab ?? this.tab;
    const current = this.store.thisWeek();
    // Obsidian reopens panes as they were, which may have been weeks ago.
    this.week = screen?.week ?? weekToShow({ week: state?.week ?? this.week, current: state?.openedIn ?? current }, current);
    this.openedIn = current;
    if (this.tab === "plan") this.store.rememberWeek({ week: this.week, current });
    await super.setState(state, result);
    if (before !== `${this.tab} ${this.week}`) {
      result.history = true; // Lets back and forward move between screens.
      this.contentEl.scrollTop = 0;
    }
    await this.refresh();
  }

  private show(tab: Tab, week = this.week) { return this.plugin.show(this.leaf, tab, week); }

  /** Called when the first day of the week changes. */
  async realign() {
    if (this.tab === "shopping" && this.file) return; // Tied to its note's week.
    this.week = this.store.recentWeek();
    await this.refresh();
  }

  async refresh() {
    const id = ++this.renderId;
    const data = await this.store.load();
    const shopping = this.tab === "shopping" ? await this.store.loadShopping(this.week) : null;
    if (id !== this.renderId) return; // A newer refresh has started.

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
    if (focusKey) root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  /** Run a change and report any failure. The vault's change event redraws the view. */
  private run(action: () => Promise<unknown>) {
    action().catch((e) => {
      notifyError(e);
      void this.refresh();
    });
  }

  // ---- Shared pieces ----

  private renderTabs(root: HTMLElement) {
    const nav = root.createDiv({ cls: "kitchen-tabs", attr: { role: "tablist" } });
    for (const [tab, label, icon] of TABS) {
      const b = nav.createEl("button", { attr: { role: "tab", "aria-selected": String(tab === this.tab), "data-focus": `tab-${tab}` } });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.onclick = () => this.run(() => this.show(tab));
    }
  }

  private iconButton(parent: HTMLElement, icon: string, label: string, onClick: (e: MouseEvent) => void) {
    const b = parent.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, "data-focus": label } });
    setIcon(b, icon);
    b.onclick = onClick;
  }

  private renderWeekNav(root: HTMLElement): HTMLElement {
    const bar = root.createDiv({ cls: "kitchen-bar" });
    const go = (week: string) => this.run(() => this.show(this.tab, week));
    this.iconButton(bar, "chevron-left", "Previous week", () => go(addDays(this.week, -7)));
    this.iconButton(bar, "chevron-right", "Next week", () => go(addDays(this.week, 7)));
    const day = { day: "numeric", month: "short" } as const;
    bar.createEl("h3", { text: `${formatDate(this.week, day)} – ${formatDate(addDays(this.week, 6), { ...day, year: "numeric" })}` });
    for (const [label, week] of [["This week", this.store.thisWeek()], ["Coming week", this.store.nextWeek()]] as const) {
      const b = bar.createEl("button", { text: label, attr: { "aria-pressed": String(week === this.week), "data-focus": label } });
      b.onclick = () => go(week);
    }
    bar.createDiv({ cls: "kitchen-spacer" });
    return bar;
  }

  private addField(parent: HTMLElement, id: string, placeholder: string, onSubmit: (v: string) => Promise<unknown>) {
    const form = parent.createEl("form", { cls: "kitchen-add" });
    const input = form.createEl("input", { type: "text", placeholder, attr: { "aria-label": placeholder, "data-focus": id } });
    input.value = this.drafts[id] ?? "";
    input.oninput = () => { this.drafts[id] = input.value; };
    form.createEl("button", { text: "Add", type: "submit" });
    form.onsubmit = (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      this.drafts[id] = input.value = "";
      this.run(() => onSubmit(value));
    };
  }

  private openNote(path: string, e?: MouseEvent) {
    void this.app.workspace.openLinkText(path, "", e ? Keymap.isModEvent(e) : false);
  }

  private count(recipe: Recipe, pantry: PantryItem[]) {
    return (recipe.ingredients ?? []).filter((i) => statusOf(pantry, i).status === "shop").length;
  }

  // ---- Plan ----

  private renderPlan(root: HTMLElement, data: KitchenData) {
    this.renderWeekNav(root);
    const grid = root.createDiv({ cls: "kitchen-week" });
    const today = toIso(new Date());
    for (const date of weekDates(this.week)) {
      const day = grid.createDiv({ cls: "kitchen-day" });
      day.toggleClass("is-today", date === today);
      const head = day.createDiv({ cls: "kitchen-day-head" });
      head.createEl("h4", { text: formatDate(date, { weekday: "long" }) });
      head.createSpan({ cls: "kitchen-muted", text: date === today ? "Today" : formatDate(date, { day: "numeric", month: "short" }) });
      for (const note of data.notes.filter((n) => n.date === date)) this.renderNote(day, note);
      for (const meal of data.meals.filter((m) => m.date === date)) this.renderMeal(day, meal, data);
      const loose = data.loose.filter((l) => l.date === date);
      if (loose.length) this.renderLoose(day, date, loose, data.pantry);
      const bar = day.createDiv({ cls: "kitchen-day-add" });
      const add = bar.createEl("button", { cls: "kitchen-add-dinner", attr: { "data-focus": `add-${date}` } });
      setIcon(add.createSpan(), "plus");
      add.createSpan({ text: "Add dinner" });
      add.onclick = () => this.pickRecipe(data, date);
      const name = formatDate(date, { weekday: "long" });
      this.iconButton(bar, "carrot", `${loose.length ? "Edit" : "Add"} ingredients for ${name}`, () => this.editLoose(date, loose));
      this.iconButton(bar, "sticky-note", `Add a note to ${name}`, () => this.askNote(`Note for ${name}`, "", (t, v) => addNote(t, date, v)));
    }
  }

  private askNote(title: string, value: string, change: (plan: string, text: string) => string) {
    new TextModal(this.app, {
      title, value, desc: "You can link to other notes with [[ ]].", placeholder: "Eating out",
      save: (v) => this.run(() => this.store.editPlan((t) => change(t, v))),
    }).open();
  }

  private renderNote(parent: HTMLElement, note: Meal) {
    const row = parent.createDiv({ cls: "kitchen-note" });
    const text = row.createDiv({ cls: "kitchen-note-text" });
    const edit = () => this.askNote("Edit note", note.text, (t, v) => editNote(t, note, v));
    text.onclick = edit;
    for (const part of note.text.split(/(\[\[[^\]]+\]\])/)) {
      const [, target, alias] = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(part) ?? [];
      if (!target) {
        text.appendText(part);
        continue;
      }
      const link = text.createEl("a", { text: alias ?? target.split("/").pop()!, href: "#" });
      link.onclick = (e) => { e.preventDefault(); e.stopPropagation(); this.openNote(target, e); };
    }
    this.iconButton(row, "pencil", `Edit note "${note.title}"`, edit);
    this.iconButton(row, "x", `Remove note "${note.title}"`, () => this.run(() => this.store.editPlan((t) => removeMeal(t, note))));
  }

  private editLoose(date: string, loose: LooseIngredient[]) {
    new TextModal(this.app, {
      title: `Ingredients for ${formatDate(date, { weekday: "long" })}`, multiline: true, value: loose.map((l) => l.title).join("\n"),
      desc: "For anything you're having without a recipe. One per line, amount first.", placeholder: "2 salmon fillets\n1 bag salad",
      save: (v) => this.run(() => this.store.editPlan((t) => setIngredients(t, date, v))),
    }).open();
  }

  /** A day's separate ingredients, on one card that works like a dinner's. */
  private renderLoose(parent: HTMLElement, date: string, loose: LooseIngredient[], pantry: PantryItem[]) {
    const day = formatDate(date, { weekday: "long" });
    const cooked = loose.every((l) => l.cooked);
    const card = parent.createDiv({ cls: "kitchen-meal" });
    card.toggleClass("is-cooked", cooked);
    const head = card.createDiv({ cls: "kitchen-meal-head" });
    const box = head.createEl("input", { type: "checkbox", attr: { "aria-label": `${day}'s ingredients used`, "data-focus": `used-${date}` } });
    box.checked = cooked;
    box.onchange = () => this.run(async () => {
      await this.store.editPlan((t) => loose.reduce((text, l) => setCooked(text, l, box.checked), t));
      const used = loose.filter((l) => !l.cooked).flatMap((l) => l.ingredients);
      if (box.checked) this.reviewUsed(`You used ${day}'s ingredients`, used, pantry);
    });
    head.createSpan({ cls: "kitchen-meal-name", text: "Ingredients" });
    this.iconButton(head, "x", `Remove ${day}'s ingredients`, () => this.run(() => this.store.editPlan((t) => removeMeals(t, loose))));
    if (cooked) card.createDiv({ cls: "kitchen-muted", text: loose.map((l) => l.title).join(", ") });
    else this.renderIngredients(card, loose.filter((l) => !l.cooked).flatMap((l) => l.ingredients.map((ing) => ({ ing, meal: l }))), pantry);
  }

  private pickRecipe(data: KitchenData, date: string) {
    if (!data.recipes.length) {
      new Notice("No recipes yet. Save one first.");
      this.plugin.newRecipe();
      return;
    }
    const label = (r: Recipe) => {
      const n = this.count(r, data.pantry);
      return r.ingredients ? `${r.name} (${n ? `${n} to buy` : "all in pantry"})` : r.name;
    };
    new PickModal(this.app, `Dinner for ${formatDate(date, { weekday: "long" })}`, data.recipes, label, (r) =>
      this.run(() => this.store.editPlan((t) => addMeal(t, date, this.store.linkTo(r.file))))).open();
  }

  private renderMeal(parent: HTMLElement, meal: PlannedMeal, data: KitchenData) {
    const card = parent.createDiv({ cls: "kitchen-meal" });
    card.toggleClass("is-cooked", meal.cooked);
    const head = card.createDiv({ cls: "kitchen-meal-head" });
    const box = head.createEl("input", {
      type: "checkbox", attr: { "aria-label": `${meal.title} cooked`, "data-focus": `cooked-${meal.date}-${meal.line}` },
    });
    box.checked = meal.cooked;
    box.onchange = () => this.run(async () => {
      await this.store.editPlan((t) => setCooked(t, meal, box.checked));
      if (box.checked) this.reviewUsed(`You cooked ${meal.title}`, meal.ingredients ?? [], data.pantry);
    });
    const { recipe } = meal;
    if (recipe) {
      const link = head.createEl("a", { cls: "kitchen-meal-name", text: meal.title, href: "#" });
      link.onclick = (e) => { e.preventDefault(); this.openNote(recipe.file.path, e); };
    } else head.createSpan({ cls: "kitchen-meal-name", text: meal.title });
    this.iconButton(head, "x", `Remove ${meal.title} from ${formatDate(meal.date, { weekday: "long" })}`, () => this.run(() => this.store.editPlan((t) => removeMeal(t, meal))));

    if (meal.cooked) return;
    if (!recipe || !meal.ingredients) {
      card.createDiv({
        cls: "kitchen-muted",
        text: recipe ? "Add an Ingredients heading to this recipe to check it against the pantry." : "This recipe note no longer exists.",
      });
      return;
    }
    this.renderScale(card, meal, recipe.servings);
    this.renderIngredients(card, meal.ingredients.map((ing) => ({ ing, meal })), data.pantry);
  }

  /** The scale factor, stepped by halves, and the servings it makes, which can be typed in directly. */
  private renderScale(card: HTMLElement, meal: PlannedMeal, servings: number | null) {
    const row = card.createDiv({ cls: "kitchen-scale" });
    const id = `${meal.title} on ${formatDate(meal.date, { weekday: "long" })}`;
    const set = (scale: number) => this.run(async () => {
      await this.store.editPlan((t) => setScale(t, meal, scale));
      await this.refresh(); // Straight away, so quick repeated clicks each count.
    });
    this.iconButton(row, "minus", `Make less ${id}`, () => set(Math.max(0.5, Math.ceil(meal.scale * 2 - 1.001) / 2)));
    row.createSpan({ cls: "kitchen-scale-factor", text: `×${formatNumber(meal.scale)}` });
    this.iconButton(row, "plus", `Make more ${id}`, () => set(Math.floor(meal.scale * 2 + 1.001) / 2));
    if (!servings) return;
    const label = row.createEl("label");
    const input = label.createEl("input", { type: "number", attr: { min: "1", step: "any", "data-focus": `servings-${id}` } });
    const shown = String(Math.round(servings * meal.scale * 100) / 100);
    input.value = shown;
    input.onchange = () => {
      const n = Number(input.value);
      if (n > 0) set(n / servings);
      else input.value = shown;
    };
    label.createSpan({ text: shown === "1" ? "serving" : "servings" });
  }

  /** A recipe's ingredients, split by where they come from. Shared by the plan and the recipes tab. */
  private renderIngredients(card: HTMLElement, ingredients: { ing: Ingredient; meal?: Meal }[], pantry: PantryItem[]) {
    const checked = ingredients.map(({ ing, meal }) => {
      const { status } = statusOf(pantry, ing);
      return { ing, meal, status: status === "shop" && meal && isNotBuying(meal, ing) ? "skip" as const : status };
    });
    const groups = [
      ["To buy", checked.filter((c) => c.status === "shop")],
      ["Not buying", checked.filter((c) => c.status === "skip")],
      ["From the pantry", checked.filter((c) => c.status === "pantry" || c.status === "low")],
    ] as const;
    for (const [title, group] of groups) {
      if (!group.length) continue;
      card.createDiv({ cls: "kitchen-group", text: `${title} (${group.length})` });
      for (const c of group) this.renderIngredient(card, c.ing, c.status, pantry, c.meal);
    }
  }

  private renderIngredient(parent: HTMLElement, ing: Ingredient, status: Status | "skip", pantry: PantryItem[], meal?: Meal) {
    const row = parent.createEl("button", { cls: `kitchen-ingredient is-${status}` });
    setIcon(row.createSpan({ cls: "kitchen-icon" }), STATUS_ICON[status]);
    row.createSpan({ text: ing.raw });
    if (status === "low") row.createSpan({ cls: "kitchen-tag", text: "Low" });
    const skipped = status === "skip";
    const addSkip = (menu: Menu) => {
      if (!meal || (status !== "shop" && !skipped)) return; // Nothing would be bought anyway.
      menu.addItem((i) => i.setTitle("No need to buy this time").setChecked(skipped)
        .onClick(() => this.run(() => this.store.editPlan((t) => setNotBuying(t, meal, ing, !skipped)))));
      menu.addSeparator();
    };
    row.onclick = (e) => this.ingredientMenu(e, ing.name, pantry, addSkip);
  }

  /** Everything that links an ingredient to the pantry. Shared by the plan and the shopping list. */
  private ingredientMenu(e: MouseEvent, name: string, pantry: PantryItem[], addFirst?: (menu: Menu) => void) {
    const menu = new Menu();
    addFirst?.(menu);
    const key = nameKey(name);
    const item = findItem(pantry, key);
    const edit = (fn: (text: string) => string) => this.run(() => this.store.editPantry(fn));
    for (const { value, label } of LEVEL_CHOICES) {
      menu.addItem((i) => i.setTitle(`${item ? item.name : `Add "${pantryName(name)}" to pantry`}: ${label}`).setChecked(item?.level === value)
        .onClick(() => edit((t) => setLevel(t, item?.name ?? name, value))));
    }
    menu.addSeparator();
    if (item) menu.addItem((i) => i.setTitle("Show in pantry").setIcon("package").onClick(() => this.run(() => this.showInPantry(item.key))));
    // An ingredient with the item's own name needs no match.
    if (item?.key !== key) {
      menu.addItem((i) => i.setTitle(item ? "Match to a different pantry item…" : "Match to a pantry item…").setIcon("link").onClick(() =>
        new PantryPickModal(this.app, `"${name}" is the same as…`, pantry, (picked, newLevel) => edit((t) =>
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

  private async showInPantry(key: string) {
    this.drafts["pantry"] = ""; // A leftover search could hide the item.
    this.highlight = key; // Kept in a field so that a redraw doesn't drop it.
    await this.show("pantry");
    this.contentEl.querySelector(".kitchen-row.is-highlighted")?.scrollIntoView({ block: "center" });
    window.setTimeout(() => {
      if (this.highlight !== key) return;
      this.highlight = null;
      this.contentEl.querySelector(".kitchen-row.is-highlighted")?.removeClass("is-highlighted");
    }, 2500);
  }

  /** After cooking, ask what happened to each pantry item the recipe used. */
  private reviewUsed(title: string, ingredients: Ingredient[], pantry: PantryItem[]) {
    const used = new Map<string, PantryItem>();
    for (const ing of ingredients) {
      const { item, status } = statusOf(pantry, ing);
      if (item && status !== "shop") used.set(item.key, item);
    }
    if (!used.size) return;
    const items = [...used.values()];
    new ReviewModal<Level | "remove">(this.app, {
      title,
      intro: "How much is left of the pantry items this used? Out keeps an item in your pantry list; Remove deletes it.",
      choices: [...LEVEL_CHOICES, { value: "remove", label: "Remove" }],
      rows: items.map((i) => ({ label: i.name, value: i.level })),
      save: (values) => this.store.editPantry((text) => items.reduce((t, item, i) => {
        const v = values[i]!;
        if (v === item.level) return t;
        return v === "remove" ? removeItem(t, item.key) : setLevel(t, item.name, v);
      }, text)),
    }).open();
  }

  // ---- Shopping ----

  private renderShopping(root: HTMLElement, data: KitchenData, list: ParsedLine[] | null) {
    const bar = this.renderWeekNav(root);
    if (!list) {
      root.createDiv({ cls: "kitchen-empty" }).createEl("p", { text: "No shopping list for this week. Plan some dinners and it will appear here." });
      return;
    }
    const week = this.week;
    // Only what the pantry already tracks. Anything else stays ticked on the list, which marks it as bought.
    const done = list.filter((l) => l.checked && findItem(data.pantry, statusKey(l)));
    const put = bar.createEl("button", { text: "Restock pantry", attr: { "aria-label": "Update the pantry items you ticked" } });
    put.disabled = !done.length;
    put.onclick = () => this.putAway(week, done);

    const lines = (section: Section) => list.filter((l) => l.section === section);
    const draw = (section: Section) => lines(section).forEach((line) => this.renderShoppingLine(root, week, line, data.pantry));
    root.createEl("h4", { text: SECTION_TITLE.buy });
    if (!lines("buy").length) root.createEl("p", { cls: "kitchen-muted", text: "Nothing to buy for the planned dinners." });
    draw("buy");
    root.createEl("h4", { text: SECTION_TITLE.extras });
    draw("extras");
    this.addField(root, "extra", "Add an item", (v) => this.store.editShopping(week, (t) => addExtra(t, v)));
    const restock = RESTOCK.filter((section) => lines(section).length);
    if (restock.length) root.createEl("h4", { text: RESTOCK_TITLE });
    for (const section of restock) {
      root.createEl("h5", { cls: "kitchen-subhead", text: SECTION_TITLE[section] });
      draw(section);
    }
  }

  private renderShoppingLine(root: HTMLElement, week: string, line: ParsedLine, pantry: PantryItem[]) {
    const row = root.createDiv({ cls: "kitchen-row" });
    row.toggleClass("is-checked", line.checked);
    const box = row.createEl("input", { type: "checkbox", attr: { "aria-label": `${line.name} bought`, "data-focus": `buy-${line.section}-${line.name}` } });
    box.checked = line.checked;
    box.onchange = () => this.run(() => this.store.editShopping(week, (t) => setChecked(t, line, box.checked)));
    const open = (e: MouseEvent) => { e.preventDefault(); this.ingredientMenu(e, line.name, pantry); };
    const item = row.createEl("button", { cls: "kitchen-row-button", attr: { "data-focus": `item-${line.section}-${line.name}` } });
    item.createSpan({ cls: "kitchen-row-name", text: line.name });
    item.createSpan({ text: line.amount });
    item.onclick = open;
    const recipes = row.createDiv({ cls: "kitchen-muted kitchen-row-recipes" });
    line.recipes.forEach((recipe, i) => {
      if (i) recipes.appendText(", ");
      const [target, label] = recipe.split("|");
      const link = recipes.createEl("a", { text: label ?? target!.split("/").pop()!, href: "#" });
      link.onclick = (e) => { e.preventDefault(); this.openNote(target!, e); };
    });
    row.oncontextmenu = open;
  }

  private putAway(week: string, lines: ParsedLine[]) {
    new ReviewModal<"plenty" | "low" | "skip">(this.app, {
      title: "Restock pantry",
      intro: "These ticked items are in your pantry. Updating them takes them off this list. Skipped items stay ticked.",
      choices: [{ value: "plenty", label: "Plenty" }, { value: "low", label: "Low" }, { value: "skip", label: "Skip" }],
      rows: lines.map((l) => ({ label: l.name, value: "plenty" })),
      save: async (values) => {
        const added = lines.filter((_, i) => values[i] !== "skip");
        // The list first: changing the pantry makes the list update, which could remove these lines itself.
        await this.store.editShopping(week, (t) => removeLines(t, added));
        await this.store.editPantry((text) => lines.reduce((t, l, i) => {
          const v = values[i]!;
          return v === "skip" ? t : setLevel(t, l.name, v);
        }, text));
      },
    }).open();
  }

  // ---- Pantry ----

  private renderPantry(root: HTMLElement, data: KitchenData) {
    const form = root.createEl("form", { cls: "kitchen-bar" });
    const label = "Search or add an item";
    const input = form.createEl("input", { type: "search", placeholder: label, attr: { "aria-label": label, "data-focus": "pantry" } });
    input.value = this.drafts["pantry"] ?? "";
    const add = form.createEl("button", { type: "submit", cls: "mod-cta" });
    const addOut = form.createEl("button", { type: "button", text: "Add as Out", attr: { "data-focus": "pantry-out" } });
    const list = root.createDiv();

    const typed = () => {
      const text = input.value.trim();
      return { text, key: statusKey({ name: text }), existing: text ? findItem(data.pantry, statusKey({ name: text })) : undefined };
    };
    const draw = () => {
      const { text, existing } = typed();
      add.toggle(!!text && !existing);
      addOut.toggle(!!text && !existing);
      add.setText(`Add "${pantryName(text)}"`); // Shows exactly what will be saved.
      const query = text.toLowerCase();
      list.empty();
      this.renderPantryItems(list, data.pantry.filter((i) =>
        i === existing || [i.name, ...i.aliases].some((n) => n.toLowerCase().includes(query))), data.pantry);
    };
    input.oninput = () => { this.drafts["pantry"] = input.value; draw(); };
    const submit = (level: Level) => {
      const { text, key, existing } = typed();
      if (!text || existing) return; // An existing item is already showing in the list below.
      this.drafts["pantry"] = input.value = "";
      this.run(async () => {
        await this.store.editPantry((t) => setLevel(t, text, level));
        await this.showInPantry(key);
      });
    };
    form.onsubmit = (e) => { e.preventDefault(); submit("plenty"); };
    addOut.onclick = () => submit("out");
    draw();
  }

  private renderPantryItems(root: HTMLElement, shown: PantryItem[], pantry: PantryItem[]) {
    if (!shown.length) {
      root.createDiv({ cls: "kitchen-empty" }).createEl("p", {
        text: pantry.length ? "Not in your pantry yet." : "Your pantry is empty. Add what you keep at home, such as rice, olive oil or eggs.",
      });
    }
    for (const level of LEVELS) {
      const items = shown.filter((i) => i.level === level).sort((a, b) => a.name.localeCompare(b.name));
      if (!items.length) continue;
      root.createEl("h4", { text: `${LEVEL_LABEL[level]} (${items.length})` });
      for (const item of items) {
        const row = root.createDiv({ cls: "kitchen-row" });
        row.toggleClass("is-highlighted", item.key === this.highlight);
        const name = row.createEl("button", { cls: "kitchen-row-button", attr: { "data-focus": `edit-${item.key}` } });
        const text = name.createDiv({ cls: "kitchen-row-name", text: item.name });
        name.onclick = () => new EditItemModal(this.app, item, pantry, (n, aliases, combine) =>
          this.store.editPantry((t) => editItem(t, item.key, n, aliases, combine))).open();
        if (item.aliases.length) text.createDiv({ cls: "kitchen-muted", text: `Also matches: ${item.aliases.join(", ")}` });
        segmented(row, item.name, LEVEL_CHOICES, item.level, (v) => this.run(() => this.store.editPantry((t) => setLevel(t, item.name, v))));
        this.iconButton(row, "trash-2", `Remove ${item.name}`, () => this.run(() => this.store.editPantry((t) => removeItem(t, item.key))));
      }
    }
  }

  // ---- Recipes ----

  private renderRecipes(root: HTMLElement, data: KitchenData) {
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
        list.createDiv({ cls: "kitchen-empty" }).createEl("p", { text: query ? "No recipes match." : `No recipes yet. Save one here${this.store.recipesFolder === null ? "" : `, or put notes in "${this.store.recipesFolder}"`}.` });
      }
      const grid = list.createDiv({ cls: "kitchen-week" });
      for (const r of hits) {
        const card = grid.createDiv({ cls: "kitchen-meal" });
        const head = card.createDiv({ cls: "kitchen-meal-head" });
        const link = head.createEl("a", { cls: "kitchen-meal-name", text: r.name, href: "#" });
        link.onclick = (e) => { e.preventDefault(); this.openNote(r.file.path, e); };
        this.iconButton(head, "calendar-plus", `Add ${r.name} to a day`, () => void this.plugin.planRecipe(r.file));
        if (r.ingredients) this.renderIngredients(card, r.ingredients.map((ing) => ({ ing })), data.pantry);
        else card.createDiv({ cls: "kitchen-muted", text: "Add an Ingredients heading to this recipe to check it against the pantry." });
      }
    };
    search.oninput = () => { this.drafts["search"] = search.value; draw(); };
    draw();
  }
}

const statusKey = ({ name }: { name: string }) => parseIngredient(name).key;
