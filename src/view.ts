import { FileView, Keymap, Menu, Notice, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { addDays, formatDate, toIso, weekDates } from "./core/dates.ts";
import { type Ingredient, parseIngredient } from "./core/ingredients.ts";
import {
  findItem, type Level, LEVEL_LABEL, LEVELS, type PantryItem, removeItem, setLevel, type Status, statusOf,
} from "./core/pantry.ts";
import { addMeal, removeMeal, setCooked } from "./core/plan.ts";
import { addExtra, type ParsedLine, removeLines, type Section, SECTION_TITLE, setChecked } from "./core/shopping.ts";
import type KitchenPlugin from "./main.ts";
import { notifyError, PickModal, ReviewModal, segmented } from "./modals.ts";
import type { KitchenData, PlannedMeal, Recipe, Tab } from "./store.ts";

export const VIEW_TYPE = "kitchen-view";
const TABS: [Tab, string, string][] = [
  ["plan", "Plan", "calendar-days"],
  ["shopping", "Shopping", "shopping-cart"],
  ["pantry", "Pantry", "package"],
  ["recipes", "Recipes", "book-open"],
];
const STATUS_ICON: Record<Status, string> = { pantry: "check", low: "battery-low", shop: "shopping-cart" };
const LEVEL_CHOICES = LEVELS.map((value) => ({ value, label: LEVEL_LABEL[value] }));

/** Shows a Kitchen note (plan, pantry or shopping list) as an interactive screen instead of Markdown. */
export class KitchenView extends FileView {
  allowNoFile = true; // The recipes screen, and weeks without a shopping list, have no note.
  navigation = true;
  private plugin: KitchenPlugin;
  private tab: Tab = "plan";
  private week: string;
  private drafts: Record<string, string> = {};
  private renderId = 0;
  /** Key of the pantry item to point out after jumping to it. */
  private highlight: string | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: KitchenPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.week = plugin.store.nextWeek();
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
    return { ...super.getState(), tab: this.tab, week: this.week };
  }

  async setState(state: any, result: ViewStateResult): Promise<void> {
    const before = `${this.tab} ${this.week}`;
    const screen = typeof state?.file === "string" ? this.store.screenFor(state.file) : null;
    this.tab = screen?.tab ?? state?.tab ?? this.tab;
    this.week = screen?.week ?? state?.week ?? this.week;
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
    this.week = this.store.nextWeek();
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
      for (const meal of data.meals.filter((m) => m.date === date)) this.renderMeal(day, meal, data);
      const add = day.createEl("button", { cls: "kitchen-add-dinner", attr: { "data-focus": `add-${date}` } });
      setIcon(add.createSpan(), "plus");
      add.createSpan({ text: "Add dinner" });
      add.onclick = () => this.pickRecipe(data, date);
    }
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
      this.run(() => this.store.editPlan((t) => addMeal(t, date, this.store.linkTo(r))))).open();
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
      if (box.checked) this.reviewUsed(meal, data.pantry);
    });
    const { recipe } = meal;
    if (recipe) {
      const link = head.createEl("a", { cls: "kitchen-meal-name", text: meal.title, href: "#" });
      link.onclick = (e) => { e.preventDefault(); this.openNote(recipe.file.path, e); };
    } else head.createSpan({ cls: "kitchen-meal-name", text: meal.title });
    this.iconButton(head, "x", `Remove ${meal.title}`, () => this.run(() => this.store.editPlan((t) => removeMeal(t, meal))));

    if (meal.cooked) return;
    if (!recipe?.ingredients) {
      if (meal.link) {
        card.createDiv({
          cls: "kitchen-muted",
          text: recipe ? "Add an Ingredients heading to this recipe to check it against the pantry." : "This recipe note no longer exists.",
        });
      }
      return;
    }
    const checked = recipe.ingredients.map((ing) => ({ ing, ...statusOf(data.pantry, ing) }));
    const shop = checked.filter((c) => c.status === "shop");
    const home = checked.filter((c) => c.status !== "shop");
    for (const [title, group] of [["To buy", shop], ["From the pantry", home]] as const) {
      if (!group.length) continue;
      card.createDiv({ cls: "kitchen-group", text: `${title} (${group.length})` });
      for (const c of group) this.renderIngredient(card, recipe, c.ing, c.status, c.item, data);
    }
  }

  private renderIngredient(parent: HTMLElement, recipe: Recipe, ing: Ingredient, status: Status, item: PantryItem | undefined, data: KitchenData) {
    const row = parent.createEl("button", { cls: `kitchen-ingredient is-${status}` });
    setIcon(row.createSpan({ cls: "kitchen-icon" }), STATUS_ICON[status]);
    row.createSpan({ text: ing.raw });
    if (status === "low") row.createSpan({ cls: "kitchen-tag", text: "Low" });
    row.onclick = (e) => {
      const menu = new Menu();
      const name = item?.name ?? ing.name;
      for (const { value, label } of LEVEL_CHOICES) {
        // Out and "not in the pantry" mean the same here, so only offer Out for tracked items.
        if (value === "out" && !item) continue;
        menu.addItem((i) => i.setTitle(`${item ? "Pantry" : "Add to pantry"}: ${label}`).setChecked(item?.level === value)
          .onClick(() => this.run(() => this.store.editPantry((t) => setLevel(t, name, value)))));
      }
      if (item) {
        menu.addSeparator();
        menu.addItem((i) => i.setTitle("Show in pantry").setIcon("package").onClick(() => this.run(() => this.showInPantry(item.key))));
      }
      if (data.pantry.length || ing.match) menu.addSeparator();
      if (data.pantry.length) {
        menu.addItem((i) => i.setTitle(item ? "Match to a different pantry item…" : "Match to a pantry item…").setIcon("link").onClick(() =>
          new PickModal(this.app, `In ${recipe.name}, "${ing.name}" is…`, data.pantry, (p) => p.name, (p) =>
            this.run(() => this.store.matchIngredient(recipe, ing, p.name))).open()));
      }
      if (ing.match) {
        menu.addItem((i) => i.setTitle("Forget this match").setIcon("unlink").onClick(() =>
          this.run(() => this.store.matchIngredient(recipe, ing, null))));
      }
      if (e.detail === 0) {
        const r = row.getBoundingClientRect(); // Opened from the keyboard, so there is no pointer position.
        menu.showAtPosition({ x: r.left, y: r.bottom }, row.ownerDocument);
      } else menu.showAtMouseEvent(e);
    };
  }

  private async showInPantry(key: string) {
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
  private reviewUsed(meal: PlannedMeal, pantry: PantryItem[]) {
    const used = new Map<string, PantryItem>();
    for (const ing of meal.recipe?.ingredients ?? []) {
      const { item, status } = statusOf(pantry, ing);
      if (item && status !== "shop") used.set(item.key, item);
    }
    if (!used.size) return;
    const items = [...used.values()];
    new ReviewModal<Level | "remove">(this.app, {
      title: `You cooked ${meal.title}`,
      intro: "How much is left of the pantry items it used? Out keeps an item in your pantry list; Remove deletes it.",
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
    const done = list.filter((l) => l.checked);
    const put = bar.createEl("button", { text: "Put ticked items in pantry" });
    put.disabled = !done.length;
    put.onclick = () => this.putAway(week, done, data.pantry);

    for (const section of Object.keys(SECTION_TITLE) as Section[]) {
      const lines = list.filter((l) => l.section === section);
      if (!lines.length && section === "low") continue;
      root.createEl("h4", { text: SECTION_TITLE[section] });
      if (!lines.length && section === "buy") root.createEl("p", { cls: "kitchen-muted", text: "Nothing to buy for the planned dinners." });
      for (const line of lines) this.renderShoppingLine(root, week, line);
    }
    this.addField(root, "extra", "Add an item", (v) => this.store.editShopping(week, (t) => addExtra(t, v)));
  }

  private renderShoppingLine(root: HTMLElement, week: string, line: ParsedLine) {
    const row = root.createEl("label", { cls: "kitchen-row" });
    row.toggleClass("is-checked", line.checked);
    const box = row.createEl("input", { type: "checkbox", attr: { "data-focus": `buy-${line.section}-${line.name}` } });
    box.checked = line.checked;
    box.onchange = () => this.run(() => this.store.editShopping(week, (t) => setChecked(t, line, box.checked)));
    row.createSpan({ cls: "kitchen-row-name", text: line.name });
    row.createSpan({ text: line.amount });
    row.createSpan({ cls: "kitchen-muted kitchen-row-recipes", text: line.recipes.map((r) => r.split("/").pop()).join(", ") });
  }

  private putAway(week: string, lines: ParsedLine[], pantry: PantryItem[]) {
    new ReviewModal<"plenty" | "low" | "skip">(this.app, {
      title: "Put shopping away",
      intro: "Items you add to the pantry come off this list. Skipped items stay ticked.",
      choices: [{ value: "plenty", label: "Plenty" }, { value: "low", label: "Low" }, { value: "skip", label: "Skip" }],
      // Hand-typed extras are often not food, so skip those unless the pantry already tracks them.
      rows: lines.map((l) => ({
        label: l.name,
        value: l.section === "extras" && !findItem(pantry, statusKey(l)) ? "skip" : "plenty",
      })),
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
    const bar = root.createDiv({ cls: "kitchen-bar" });
    this.addField(bar, "pantry", "Add a pantry item", (v) => {
      const existing = findItem(data.pantry, statusKey({ name: v }));
      if (existing) new Notice(`${existing.name} is already in your pantry. Set to Plenty.`);
      return this.store.editPantry((t) => setLevel(t, v, "plenty"));
    });
    if (!data.pantry.length) {
      root.createDiv({ cls: "kitchen-empty" }).createEl("p", { text: "Your pantry is empty. Add what you keep at home, such as rice, olive oil or eggs." });
    }
    for (const level of LEVELS) {
      const items = data.pantry.filter((i) => i.level === level).sort((a, b) => a.name.localeCompare(b.name));
      if (!items.length) continue;
      root.createEl("h4", { text: `${LEVEL_LABEL[level]} (${items.length})` });
      for (const item of items) {
        const row = root.createDiv({ cls: "kitchen-row" });
        row.toggleClass("is-highlighted", item.key === this.highlight);
        const name = row.createDiv({ cls: "kitchen-row-name", text: item.name });
        if (item.aliases.length) name.createDiv({ cls: "kitchen-muted", text: `Also: ${item.aliases.join(", ")}` });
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
        list.createDiv({ cls: "kitchen-empty" }).createEl("p", { text: query ? "No recipes match." : `No recipes yet. Save one here, or put notes in "${this.store.recipesFolder}".` });
      }
      for (const r of hits) {
        const row = list.createDiv({ cls: "kitchen-row" });
        const link = row.createEl("a", { cls: "kitchen-row-name", text: r.name, href: "#" });
        link.onclick = (e) => { e.preventDefault(); this.openNote(r.file.path, e); };
        const n = this.count(r, data.pantry);
        row.createSpan({ cls: "kitchen-muted", text: !r.ingredients ? "No Ingredients heading" : n ? `${n} of ${r.ingredients.length} to buy` : "All in pantry" });
      }
    };
    search.oninput = () => { this.drafts["search"] = search.value; draw(); };
    draw();
  }
}

const statusKey = ({ name }: { name: string }) => parseIngredient(name).key;
