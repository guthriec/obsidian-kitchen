import { type App, normalizePath, type TFile, TFolder } from "obsidian";
import { addDays, startOfWeek, toIso } from "./core/dates.ts";
import { addProperties, splitFrontmatter } from "./core/frontmatter.ts";
import type { Ingredient } from "./core/ingredients.ts";
import { EMPTY_PANTRY, type PantryItem, parsePantry } from "./core/pantry.ts";
import { EMPTY_PLAN, type Meal, parsePlan } from "./core/plan.ts";
import { applyMatches, MATCHES, parseRecipe, type RecipeDraft, renderRecipe, setMatch } from "./core/recipe.ts";
import { buildShopping, parseShopping, type ParsedLine, renderShopping } from "./core/shopping.ts";
import type { KitchenSettings } from "./settings.ts";

export type Tab = "plan" | "shopping" | "pantry" | "recipes";
export interface Screen { tab: Tab; week?: string }
type NoteScreen = { tab: Exclude<Tab, "recipes">; week?: string };

/** Marks a note as Kitchen's: `kitchen: plan`, `kitchen: pantry`, or `kitchen: shopping` with a `week`. */
const PROPERTY = "kitchen";

export interface Recipe {
  file: TFile;
  name: string;
  /** null when the note has no Ingredients heading. */
  ingredients: Ingredient[] | null;
}

export interface PlannedMeal extends Meal { recipe: Recipe | null }

export interface KitchenData {
  recipes: Recipe[];
  pantry: PantryItem[];
  meals: PlannedMeal[];
}

/** All reading and writing of the Markdown notes that hold Kitchen's data. */
export class KitchenStore {
  private queue: Promise<unknown> = Promise.resolve();
  private syncing: Promise<unknown> = Promise.resolve();
  private app: App;
  private settings: () => KitchenSettings;

  constructor(app: App, settings: () => KitchenSettings) {
    this.app = app;
    this.settings = settings;
  }

  get recipesFolder() { return normalizePath(this.settings().recipesFolder); }

  /** Where a screen's note is created. After that, it is found by its properties, so it can be moved or renamed. */
  private defaultPath({ tab, week }: NoteScreen): string {
    const name = tab === "plan" ? "Meal Plan" : tab === "pantry" ? "Pantry" : `Shopping/Week of ${week}`;
    return normalizePath(`${this.settings().kitchenFolder}/${name}.md`);
  }

  private get planPath() { return this.locate({ tab: "plan" })?.path ?? this.defaultPath({ tab: "plan" }); }

  private kitchenProperty(file: TFile): unknown {
    return this.app.metadataCache.getFileCache(file)?.frontmatter?.[PROPERTY];
  }

  private matches(file: TFile, { tab, week }: NoteScreen): boolean {
    if (this.kitchenProperty(file) !== tab) return false;
    return tab !== "shopping" || String(this.app.metadataCache.getFileCache(file)?.frontmatter?.week) === week;
  }

  /**
   * The note holding a screen's data. If several notes claim to be the same thing, the one at the
   * default path wins, then the first by path. An untagged note at the default path also counts;
   * it gets its properties the next time Kitchen opens or writes it.
   */
  private locate(screen: NoteScreen): TFile | null {
    const usual = this.app.vault.getFileByPath(this.defaultPath(screen));
    if (usual && this.matches(usual, screen)) return usual;
    const tagged = this.app.vault.getMarkdownFiles().filter((f) => this.matches(f, screen));
    tagged.sort((a, b) => a.path.localeCompare(b.path));
    return tagged[0] ?? (usual && this.kitchenProperty(usual) === undefined ? usual : null);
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

  /** The note behind a screen. The plan and pantry are created on first use; a shopping list only once dinners are planned. */
  async noteFor(tab: Tab, week: string): Promise<string | null> {
    if (tab === "recipes") return null;
    if (tab === "shopping") await this.syncShopping();
    const screen: NoteScreen = tab === "shopping" ? { tab, week } : { tab };
    const file = this.locate(screen);
    if (file && this.matches(file, screen)) return file.path;
    if (!file && tab === "shopping") return null;
    return this.edit(screen, (t) => t);
  }

  thisWeek() { return startOfWeek(toIso(new Date()), this.settings().firstDay); }
  nextWeek() { return addDays(this.thisWeek(), 7); }

  /** A note's text without its frontmatter, or null if there is no such note. */
  private async read(screen: NoteScreen): Promise<string | null> {
    const file = this.locate(screen);
    return file ? splitFrontmatter(await this.app.vault.cachedRead(file)).body : null;
  }

  private async readRecipe(file: TFile): Promise<Recipe> {
    const ingredients = parseRecipe(await this.app.vault.cachedRead(file));
    const matches = this.app.metadataCache.getFileCache(file)?.frontmatter?.[MATCHES];
    return { file, name: file.basename, ingredients: ingredients && applyMatches(ingredients, matches) };
  }

  async load(): Promise<KitchenData> {
    const prefix = this.recipesFolder === "/" ? "" : `${this.recipesFolder}/`;
    const files = this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix));
    const [recipes, pantry, plan] = await Promise.all([
      Promise.all(files.map((f) => this.readRecipe(f))),
      this.read({ tab: "pantry" }),
      this.read({ tab: "plan" }),
    ]);
    recipes.sort((a, b) => a.name.localeCompare(b.name));
    const planPath = this.planPath;
    const byPath = new Map(recipes.map((r) => [r.file.path, r]));
    const meals = await Promise.all(parsePlan(plan ?? "").map(async (meal) => {
      const file = meal.link ? this.app.metadataCache.getFirstLinkpathDest(meal.link, planPath) : null;
      // A linked note outside the recipes folder still works as a recipe.
      const recipe = file ? (byPath.get(file.path) ?? await this.readRecipe(file)) : null;
      return { ...meal, recipe };
    }));
    return { recipes, pantry: parsePantry(pantry ?? ""), meals };
  }

  private render(data: KitchenData, week: string, existing: string): string {
    const end = addDays(week, 7);
    const planned = data.meals
      .filter((m) => m.date >= week && m.date < end && !m.cooked)
      .flatMap((m) => (m.recipe?.ingredients ? [{ link: m.link!, ingredients: m.recipe.ingredients }] : []));
    return renderShopping(week, buildShopping(planned, data.pantry), data.pantry, existing);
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
      const data = await this.load();
      const { firstDay } = this.settings();
      const planned = data.meals.filter((m) => !m.cooked && m.recipe?.ingredients).map((m) => startOfWeek(m.date, firstDay));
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
      const file = this.locate(screen);
      if (file) {
        await this.app.vault.process(file, (text) => {
          const { front, body } = splitFrontmatter(text);
          return addProperties(front, props) + fn(body);
        });
        return file.path;
      }
      const path = this.defaultPath(screen);
      if (this.app.vault.getAbstractFileByPath(path)) {
        throw new Error(`Kitchen needs to create "${path}", but that note is marked as something else.`);
      }
      const initial = screen.tab === "plan" ? EMPTY_PLAN : screen.tab === "pantry" ? EMPTY_PANTRY : "";
      await this.create(path, addProperties("", props) + fn(initial));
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
    const path = normalizePath(`${this.recipesFolder}/${clean}.md`);
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error(`A recipe called "${clean}" already exists.`);
    return this.create(path, renderRecipe(draft));
  }

  /** Remember, in the recipe's own note, which pantry item one of its ingredients is. Null forgets it. */
  async matchIngredient(recipe: Recipe, ingredient: Ingredient, item: string | null): Promise<void> {
    await this.app.fileManager.processFrontMatter(recipe.file, (front) => {
      const matches = setMatch(front[MATCHES], ingredient, item);
      if (matches.length) front[MATCHES] = matches;
      else delete front[MATCHES];
    });
  }

  linkTo(recipe: Recipe): string {
    return this.app.metadataCache.fileToLinktext(recipe.file, this.planPath);
  }
}
