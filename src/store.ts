import { type App, normalizePath, type TFile, TFolder } from "obsidian";
import { addDays, startOfWeek, toIso } from "./core/dates.ts";
import type { Ingredient } from "./core/ingredients.ts";
import { EMPTY_PANTRY, type PantryItem, parsePantry } from "./core/pantry.ts";
import { EMPTY_PLAN, type Meal, parsePlan } from "./core/plan.ts";
import { parseRecipe, type RecipeDraft, renderRecipe } from "./core/recipe.ts";
import { buildShopping, parseShopping, type ParsedLine, renderShopping } from "./core/shopping.ts";
import type { KitchenSettings } from "./settings.ts";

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

export interface ShoppingState {
  lines: ParsedLine[];
  exists: boolean;
  /** The plan, recipes or pantry changed since the list was written. */
  stale: boolean;
}

/** All reading and writing of the Markdown notes that hold Kitchen's data. */
export class KitchenStore {
  private queue: Promise<unknown> = Promise.resolve();
  private app: App;
  private settings: () => KitchenSettings;

  constructor(app: App, settings: () => KitchenSettings) {
    this.app = app;
    this.settings = settings;
  }

  get recipesFolder() { return normalizePath(this.settings().recipesFolder); }
  private kitchenPath(name: string) { return normalizePath(`${this.settings().kitchenFolder}/${name}`); }
  get pantryPath() { return this.kitchenPath("Pantry.md"); }
  get planPath() { return this.kitchenPath("Meal Plan.md"); }
  shoppingPath(week: string) { return this.kitchenPath(`Shopping/Week of ${week}.md`); }

  thisWeek() { return startOfWeek(toIso(new Date()), this.settings().firstDay); }
  nextWeek() { return addDays(this.thisWeek(), 7); }

  /** Whether a change at `path` can affect what Kitchen shows. */
  owns(path: string): boolean {
    return [this.recipesFolder, normalizePath(this.settings().kitchenFolder)]
      .some((f) => f === "/" || path === f || path.startsWith(`${f}/`));
  }

  private async read(path: string): Promise<string | null> {
    const file = this.app.vault.getFileByPath(path);
    return file ? this.app.vault.cachedRead(file) : null;
  }

  private async readRecipe(file: TFile): Promise<Recipe> {
    return { file, name: file.basename, ingredients: parseRecipe(await this.app.vault.cachedRead(file)) };
  }

  async load(): Promise<KitchenData> {
    const prefix = this.recipesFolder === "/" ? "" : `${this.recipesFolder}/`;
    const files = this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix));
    const [recipes, pantry, plan] = await Promise.all([
      Promise.all(files.map((f) => this.readRecipe(f))),
      this.read(this.pantryPath),
      this.read(this.planPath),
    ]);
    recipes.sort((a, b) => a.name.localeCompare(b.name));
    const byPath = new Map(recipes.map((r) => [r.file.path, r]));
    const meals = await Promise.all(parsePlan(plan ?? "").map(async (meal) => {
      const file = meal.link ? this.app.metadataCache.getFirstLinkpathDest(meal.link, this.planPath) : null;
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

  async loadShopping(data: KitchenData, week: string): Promise<ShoppingState> {
    const text = await this.read(this.shoppingPath(week));
    return {
      lines: parseShopping(text ?? ""),
      exists: text !== null,
      stale: text !== null && this.render(data, week, text) !== text,
    };
  }

  async updateShopping(week: string): Promise<void> {
    const data = await this.load();
    await this.edit(this.shoppingPath(week), "", (text) => this.render(data, week, text));
  }

  editPantry(fn: (text: string) => string) { return this.edit(this.pantryPath, EMPTY_PANTRY, fn); }
  editPlan(fn: (text: string) => string) { return this.edit(this.planPath, EMPTY_PLAN, fn); }
  editShopping(week: string, fn: (text: string) => string) { return this.edit(this.shoppingPath(week), "", fn); }

  /** Edits run one at a time, so two quick clicks can't both try to create the same note. */
  private edit(path: string, initial: string, fn: (text: string) => string): Promise<void> {
    const run = this.queue.then(async () => {
      const file = this.app.vault.getFileByPath(path);
      if (file) await this.app.vault.process(file, fn);
      else await this.create(path, fn(initial));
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

  linkTo(recipe: Recipe): string {
    return this.app.metadataCache.fileToLinktext(recipe.file, this.planPath);
  }
}
