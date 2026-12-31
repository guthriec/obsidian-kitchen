import { type App, normalizePath, type TFile, TFolder } from "obsidian";
import { addDays, startOfWeek, toIso, type ViewedWeek, weekday, weekToShow } from "./core/dates.ts";
import { addProperties, splitFrontmatter } from "./core/frontmatter.ts";
import { type Ingredient, parseIngredientLine, scaleIngredient } from "./core/ingredients.ts";
import { EMPTY_PANTRY, isTracked, type PantryItem, parsePantry } from "./core/pantry.ts";
import { EMPTY_PLAN, isNotBuying, type Meal, parsePlan } from "./core/plan.ts";
import { parseRecipe, parseServings, type RecipeDraft, renderRecipe } from "./core/recipe.ts";
import { buildShopping, parseShopping, type ParsedLine, renderShopping } from "./core/shopping.ts";
import type { KitchenSettings } from "./settings.ts";

export type Tab = "plan" | "shopping" | "pantry" | "recipes";
export interface Screen { tab: Tab; week?: string }
type NoteScreen = { tab: Exclude<Tab, "recipes">; week?: string };

/** Marks a note as Kitchen's: `kitchen: plan`, `kitchen: pantry`, or `kitchen: shopping` with a `week`. */
const PROPERTY = "kitchen";
/** A shopping note with this as its `week` has no list of its own: it opens the current week's. */
const CURRENT = "current";
const RECENT_WEEK = "kitchen-recent-week";

const usualName = ({ tab, week }: NoteScreen) =>
  tab === "plan" ? "Meal Plan" : tab === "pantry" ? "Pantry" : `Week of ${week}`;

const folderOf = (file: TFile) => file.parent?.path ?? "/";

export interface Recipe {
  file: TFile;
  name: string;
  /** null when the note has no Ingredients heading. */
  ingredients: Ingredient[] | null;
  servings: number | null;
}

export interface PlannedMeal extends Meal {
  recipe: Recipe | null;
  /** The recipe's ingredients, scaled for this meal. */
  ingredients: Ingredient[] | null;
}

export interface LooseIngredient extends Meal { ingredients: Ingredient[] }

export interface KitchenData {
  recipes: Recipe[];
  pantry: PantryItem[];
  meals: PlannedMeal[];
  /** Ingredients planned for a day without a recipe. */
  loose: LooseIngredient[];
  notes: Meal[];
}

/** All reading and writing of the Markdown notes that hold Kitchen's data. */
export class KitchenStore {
  private queue: Promise<unknown> = Promise.resolve();
  private syncing: Promise<unknown> = Promise.resolve();
  /** Paths of the notes created in this session, by their usual names. */
  private created = new Map<string, string>();
  private hasIndexed = false;
  /** Every pantry item seen in this session, including ones removed since. */
  private knownPantryKeys = new Set<string>();
  private hadPantryItems = false;
  private app: App;
  private settings: () => KitchenSettings;

  constructor(app: App, settings: () => KitchenSettings) {
    this.app = app;
    this.settings = settings;
  }

  /** The folder Kitchen's notes are in: wherever the meal plan is, or else the pantry. Null before either exists. */
  private get home(): string | null {
    const note = this.locate({ tab: "plan" }) ?? this.locate({ tab: "pantry" });
    return note && folderOf(note);
  }

  /** The folder whose notes are recipes: the one chosen in settings, or else "Recipes" next to the meal plan. */
  get recipesFolder(): string | null {
    const chosen = this.settings().recipesFolder.trim();
    if (chosen) return normalizePath(chosen);
    return this.home === null ? null : normalizePath(`${this.home}/Recipes`);
  }

  /**
   * Where to create a screen's note: next to the ones that exist. Shopping lists go together, in a
   * "Shopping" folder unless the latest one has been moved elsewhere. The very first note goes
   * wherever Obsidian is set to put new notes.
   */
  private newPath(screen: NoteScreen): string {
    const home = this.homeForNew();
    const folder = screen.tab === "shopping" ? this.latestListFolder() ?? `${home}/Shopping` : home;
    return normalizePath(`${folder}/${usualName(screen)}.md`);
  }

  private homeForNew(): string {
    return this.home ?? this.app.fileManager.getNewFileParent(this.app.workspace.getActiveFile()?.path ?? "").path;
  }

  private latestListFolder(): string | null {
    const week = (f: TFile) => String(this.app.metadataCache.getFileCache(f)?.frontmatter?.week);
    const lists = this.app.vault.getMarkdownFiles().filter((f) => this.screenFor(f.path)?.tab === "shopping");
    lists.sort((a, b) => week(b).localeCompare(week(a)));
    return lists[0] ? folderOf(lists[0]) : null;
  }

  private get planPath() { return this.locate({ tab: "plan" })?.path ?? this.newPath({ tab: "plan" }); }

  private kitchenProperty(file: TFile): unknown {
    return this.app.metadataCache.getFileCache(file)?.frontmatter?.[PROPERTY];
  }

  private matches(file: TFile, { tab, week }: NoteScreen): boolean {
    if (this.kitchenProperty(file) !== tab) return false;
    return tab !== "shopping" || String(this.app.metadataCache.getFileCache(file)?.frontmatter?.week) === week;
  }

  /**
   * The note holding a screen's data, found by its properties. If several notes claim to be the same
   * thing, one with the usual name wins, then the first by path.
   */
  private locate(screen: NoteScreen): TFile | null {
    const tagged = this.app.vault.getMarkdownFiles().filter((f) => this.matches(f, screen));
    const renamed = (f: TFile) => Number(f.basename !== usualName(screen));
    tagged.sort((a, b) => renamed(a) - renamed(b) || a.path.localeCompare(b.path));
    if (tagged[0]) return tagged[0];
    // Obsidian takes a moment to index the properties of a note we have just created.
    const created = this.app.vault.getFileByPath(this.created.get(usualName(screen)) ?? "");
    return created && !this.app.metadataCache.getFileCache(created) ? created : null;
  }

  /**
   * Wait until Obsidian has indexed the vault, which can take a while the first time it opens one.
   * Before that, existing notes look missing, and we would create duplicates or empty the lists.
   */
  private async indexed(): Promise<void> {
    const pending = () => this.app.vault.getMarkdownFiles()
      .filter((f) => f.stat.size > 0 && !this.app.metadataCache.getFileCache(f)).length;
    let left = this.hasIndexed ? 0 : pending();
    // Obsidian's "resolved" event can fire long before the end, so watch the count instead. Some notes
    // may never be indexed: stop once there has been no progress for a while.
    for (let idle = 0; left > 0 && idle < 3000; idle += 100) {
      await sleep(100);
      const now = pending();
      if (now < left) idle = 0;
      left = now;
    }
    this.hasIndexed = true;
  }

  /** Which screen to show for a note, judged by its properties. Null for ordinary notes and unused duplicates. */
  screenFor(path: string): Screen | null {
    const file = this.app.vault.getFileByPath(path);
    const tab = file && this.kitchenProperty(file);
    if (tab !== "plan" && tab !== "pantry" && tab !== "shopping") return null;
    const week = tab === "shopping" ? String(this.app.metadataCache.getFileCache(file!)?.frontmatter?.week) : undefined;
    if (week !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(week)) return null;
    return this.locate({ tab, week })?.path === path ? { tab, week } : null;
  }

  private isShortcut(file: TFile): boolean {
    return this.kitchenProperty(file) === "shopping" && this.app.metadataCache.getFileCache(file)?.frontmatter?.week === CURRENT;
  }

  /** What to open for a note: its own screen, or the current week's list for a shortcut. Null for ordinary notes. */
  targetFor(path: string): (Screen & { file: string | null }) | null {
    const file = this.app.vault.getFileByPath(path);
    if (file && this.isShortcut(file)) {
      const screen = { tab: "shopping", week: this.thisWeek() } as const;
      return { ...screen, file: this.locate(screen)?.path ?? null };
    }
    const screen = this.screenFor(path);
    return screen && { ...screen, file: path };
  }

  /** Create a note that always opens the current week's list, unless there is one already. */
  async createShortcut(): Promise<{ path: string; isNew: boolean }> {
    await this.indexed();
    const existing = this.app.vault.getMarkdownFiles().find((f) => this.isShortcut(f));
    if (existing) return { path: existing.path, isNew: false };
    const path = normalizePath(`${this.homeForNew()}/Grocery List.md`);
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error(`There is already a note at "${path}". Rename it and try again.`);
    const text = "Opens the current week's shopping list in the Kitchen plugin. You can move or rename this note.\n";
    await this.create(path, addProperties("", { [PROPERTY]: "shopping", week: CURRENT }) + text);
    return { path, isNew: true };
  }

  /** The note behind a screen. The plan and pantry are created on first use; a shopping list only once dinners are planned. */
  async noteFor(tab: Tab, week: string): Promise<string | null> {
    if (tab === "recipes") return null;
    await this.indexed();
    if (tab === "shopping") await this.syncShopping();
    const screen: NoteScreen = tab === "shopping" ? { tab, week } : { tab };
    const file = this.locate(screen);
    if (file && this.matches(file, screen)) return file.path;
    if (!file && tab === "shopping") return null;
    return this.edit(screen, (t) => t);
  }

  thisWeek() { return startOfWeek(toIso(new Date()), this.settings().firstDay); }
  nextWeek() { return addDays(this.thisWeek(), 7); }

  /** The week last looked at in the plan, or the current week. Remembered per device, not in the vault. */
  recentWeek(): string {
    const viewed = this.app.loadLocalStorage(RECENT_WEEK) as ViewedWeek | null;
    // Realigned in case the first day of the week has changed.
    return startOfWeek(weekToShow(viewed, this.thisWeek()), this.settings().firstDay);
  }

  rememberWeek(viewed: ViewedWeek) { this.app.saveLocalStorage(RECENT_WEEK, viewed); }

  /** A note's text without its frontmatter, or null if there is no such note. */
  private async read(screen: NoteScreen): Promise<string | null> {
    const file = this.locate(screen);
    return file ? splitFrontmatter(await this.app.vault.cachedRead(file)).body : null;
  }

  private async readRecipe(file: TFile): Promise<Recipe> {
    const servings = parseServings(this.app.metadataCache.getFileCache(file)?.frontmatter?.servings);
    return { file, name: file.basename, ingredients: parseRecipe(await this.app.vault.cachedRead(file)), servings };
  }

  async load(): Promise<KitchenData> {
    const files = this.app.vault.getMarkdownFiles().filter(this.recipeFilter());
    const [recipes, pantry, plan] = await Promise.all([
      Promise.all(files.map((f) => this.readRecipe(f))),
      this.read({ tab: "pantry" }),
      this.read({ tab: "plan" }),
    ]);
    const pantryItems = parsePantry(pantry ?? "");
    if (pantryItems.length) this.hadPantryItems = true;
    for (const { key } of pantryItems.filter(isTracked)) this.knownPantryKeys.add(key);
    recipes.sort((a, b) => a.name.localeCompare(b.name));
    const planPath = this.planPath;
    const byPath = new Map(recipes.map((r) => [r.file.path, r]));
    const entries = parsePlan(plan ?? "");
    const linked = await Promise.all(entries.filter((e) => e.kind === "recipe").map(async (meal) => {
      const file = meal.link ? this.app.metadataCache.getFirstLinkpathDest(meal.link, planPath) : null;
      // A linked note outside the recipes folder still works as a recipe.
      const recipe = file ? (byPath.get(file.path) ?? await this.readRecipe(file)) : null;
      return { ...meal, recipe, ingredients: recipe?.ingredients?.map((i) => scaleIngredient(i, meal.scale)) ?? null };
    }));
    // A bullet that is only a link is a recipe if the linked note is one, and otherwise a note.
    const isNote = (m: PlannedMeal) => m.bare && !m.recipe?.ingredients;
    return {
      recipes,
      pantry: pantryItems,
      meals: linked.filter((m) => !isNote(m)),
      loose: entries.filter((e) => e.kind === "ingredient").map((e) => ({ ...e, ingredients: parseIngredientLine(e.title) })),
      notes: [...entries.filter((e) => e.kind === "note"), ...linked.filter(isNote)].sort((a, b) => a.line - b.line),
    };
  }

  private render(data: KitchenData, week: string, existing: string): string {
    const end = addDays(week, 7);
    const toCook = (m: Meal) => m.date >= week && m.date < end && !m.cooked;
    const toBuy = (m: Meal & { ingredients: Ingredient[] | null }) => m.ingredients?.filter((i) => !isNotBuying(m, i)) ?? [];
    const planned = data.meals.filter(toCook).map((m) => ({ link: m.link!, ingredients: toBuy(m) }));
    // Separate ingredients come from the plan itself, so link to that, showing the day they are for.
    const plan = this.locate({ tab: "plan" });
    if (plan) {
      const link = this.app.metadataCache.fileToLinktext(plan, "");
      planned.push(...data.loose.filter(toCook).map((l) => ({ link: `${link}|${weekday(l.date)}`, ingredients: toBuy(l) })));
    }
    return renderShopping(week, buildShopping(planned, data.pantry), data.pantry, existing, this.knownPantryKeys);
  }

  /** The week's shopping list, or null if it has none. */
  async loadShopping(week: string): Promise<ParsedLine[] | null> {
    const text = await this.read({ tab: "shopping", week });
    return text === null ? null : parseShopping(text);
  }

  /**
   * Bring shopping lists in line with the plan, pantry and recipes, creating one for each week with
   * dinners to cook. Past weeks are left as a record. Runs one at a time, so an update based on
   * older data can never overwrite a newer one.
   */
  syncShopping(): Promise<void> {
    const run = this.syncing.then(async () => {
      await this.indexed();
      // A missing plan or pantry is usually about to come back, from a sync or an undo. Updating the
      // lists without it would clear them, along with everything ticked.
      if (!this.locate({ tab: "plan" }) || (this.hadPantryItems && !this.locate({ tab: "pantry" }))) return;
      const data = await this.load();
      const { firstDay } = this.settings();
      const planned = [...data.meals, ...data.loose].filter((m) => !m.cooked && m.ingredients).map((m) => startOfWeek(m.date, firstDay));
      const listed = this.app.vault.getMarkdownFiles().flatMap((f) => {
        const { tab, week } = this.screenFor(f.path) ?? {};
        return tab === "shopping" && week === startOfWeek(week!, firstDay) ? [week!] : [];
      });
      const current = this.thisWeek();
      for (const week of new Set([...planned, ...listed])) {
        if (week < current) continue;
        const text = await this.read({ tab: "shopping", week });
        if (text !== null && this.render(data, week, text).trim() === text.trim()) continue;
        await this.editShopping(week, (t) => this.render(data, week, t));
      }
    });
    this.syncing = run.catch(() => undefined);
    return run;
  }

  /** Whether shopping lists depend on this note: the plan, the pantry, a recipe or anything planned as one. */
  feedsShopping(path: string): boolean {
    return this.screenFor(path)?.tab !== "shopping" && path.endsWith(".md");
  }

  async editPantry(fn: (text: string) => string) { await this.edit({ tab: "pantry" }, fn); }
  async editPlan(fn: (text: string) => string) { await this.edit({ tab: "plan" }, fn); }
  async editShopping(week: string, fn: (text: string) => string) { await this.edit({ tab: "shopping", week }, fn); }

  /**
   * Change a screen's note, creating it if needed, and return its path. `fn` never sees the
   * frontmatter, so it can't lose the user's own properties. Edits run one at a time, so two quick
   * clicks can't both try to create the same note.
   */
  private edit(screen: NoteScreen, fn: (body: string) => string): Promise<string> {
    const props: Record<string, string> = { [PROPERTY]: screen.tab, ...(screen.week ? { week: screen.week } : {}) };
    const run = this.queue.then(async () => {
      await this.indexed();
      const file = this.locate(screen);
      if (file) {
        await this.app.vault.process(file, (text) => {
          const { front, body } = splitFrontmatter(text);
          return addProperties(front, props) + fn(body);
        });
        return file.path;
      }
      const path = this.newPath(screen);
      if (this.app.vault.getAbstractFileByPath(path)) {
        throw new Error(`Kitchen needs to create "${path}", but there is already a note there. Rename it, or give it the property "${PROPERTY}: ${screen.tab}" to use it.`);
      }
      const initial = screen.tab === "plan" ? EMPTY_PLAN : screen.tab === "pantry" ? EMPTY_PANTRY : "";
      await this.create(path, addProperties("", props) + fn(initial));
      this.created.set(usualName(screen), path);
      return path;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async create(path: string, text: string): Promise<TFile> {
    const folder = path.split("/").slice(0, -1).join("/");
    if (folder && !(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) {
      await this.app.vault.createFolder(folder);
    }
    return this.app.vault.create(path, text);
  }

  async createRecipe(name: string, draft: RecipeDraft): Promise<TFile> {
    const clean = name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
    if (!clean) throw new Error("Give the recipe a name.");
    // The recipes folder goes next to the meal plan, so there has to be one.
    if (this.recipesFolder === null) await this.editPlan((t) => t);
    const path = normalizePath(`${this.recipesFolder}/${clean}.md`);
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error(`A recipe called "${clean}" already exists.`);
    return this.create(path, renderRecipe(draft));
  }

  /** A recipe note with the pantry to check it against. */
  async loadRecipe(file: TFile): Promise<{ recipe: Recipe; pantry: PantryItem[] }> {
    const [recipe, pantry] = await Promise.all([this.readRecipe(file), this.read({ tab: "pantry" })]);
    return { recipe, pantry: parsePantry(pantry ?? "") };
  }

  isRecipe(file: TFile): boolean {
    return file.extension === "md" && this.recipeFilter()(file);
  }

  private recipeFilter(): (file: TFile) => boolean {
    const folder = this.recipesFolder;
    if (folder === null) return () => false;
    return folder === "/" ? () => true : (file) => file.path.startsWith(`${folder}/`);
  }

  linkTo(file: TFile): string {
    return this.app.metadataCache.fileToLinktext(file, this.planPath);
  }
}
