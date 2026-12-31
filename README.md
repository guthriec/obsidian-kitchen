# Kitchen for Obsidian

Save recipes, plan the week's dinners, track your pantry and generate a shopping list. Everything is stored as plain Markdown in your vault.

## Install

1. In Obsidian, install and enable **BRAT** from Community plugins.
2. Run **BRAT: Add a beta plugin** from the command palette and enter `guthriec/obsidian-kitchen`.
3. Enable **Kitchen** under Community plugins, then run **Kitchen: Plan dinners** to create its notes.

BRAT also installs updates when there is a new release.

## Try it from source

Needs Node 22.18 or later.

```sh
npm install
npm run build
```

This builds the plugin and installs it in `test-vault`. In Obsidian, choose **Open folder as vault**, pick `test-vault`, and trust the author when asked. Then open `Kitchen/Meal Plan` from the file list.

To use this build in your own vault, copy the contents of `dist/` to `<vault>/.obsidian/plugins/kitchen/` and enable **Kitchen** under Community plugins.

## How it works

Notes with a `kitchen` property open as interactive screens, however you get to them. Kitchen creates them for you, and you can move or rename them freely. New notes are created next to the ones you have, whatever folder that is, with shopping lists in a `Shopping` folder. To call that folder something else, rename it in Obsidian: new lists go wherever the latest one is. To edit the Markdown instead, use the pencil button at the top right; **Open in Kitchen** in the note's **⋯** menu switches back. In a new vault, click the chef's hat in the left sidebar, or run **Kitchen: Plan dinners** from the command palette, to create the notes. The first one goes wherever Obsidian is set to put new notes (**Settings → Files and links**), so open a note in the folder you want if that is set to the current folder.

**Recipes** are the notes in the `Recipes` folder next to your meal plan, or in the folder you choose in settings. Kitchen reads the list under the `Ingredients` heading, amount first (`400 g spaghetti`). Subheadings such as "For the sauce" are fine. A recipe's own note shows the same list as the plan at the top: what to buy and what comes from the pantry. Click an ingredient to update the pantry, or the heading to fold the list away.

**Plan** shows one calendar week. It opens on the week you last looked at, or the current week if that one is over. Add any number of recipes to each day. Every recipe lists what to buy and what comes from the pantry. Scale a dinner with − and +, or type the servings you want; its ingredients and the shopping list follow. Servings come from the recipe's `servings` property. You can also start from a recipe: the calendar button on its card in the Recipes tab, or at the top of its note, adds it to a day. If a dinner needs something you don't have to buy, click it and choose **No need to buy this time**. That leaves it off the shopping list for that dinner only, without adding it to the pantry. The buttons next to **Add dinner** add ingredients without a recipe, which are checked against the pantry and shopped for in the same way, or a note such as "Eating out".

**Pantry** items are Plenty, Low or Out. Plenty and Low count as available; Out or untracked means a shop. Each recipe is checked on its own, so two dinners can rely on the same item. To stop keeping something in the pantry, use the button at the end of its row, or click it in a recipe, the plan or the shopping list and choose **Remove from pantry**. Recipes that need it will then list it to buy. If it has other names, they are kept under **Not in pantry**.

Matching is deliberately strict: Kitchen ignores amounts, plurals, sizes (small, medium, large) and anything after a comma, and otherwise the names must be the same. When a recipe words something differently, click the ingredient and choose **Same as…**, then pick a pantry item or any other ingredient from your recipes, or type a new name. The match then counts in every recipe, and the shopping list combines the two. It is kept in the pantry note, as in `- Rice (aka basmati rice)`, and clicking an item in the Pantry tab lets you change an item's name and its other names. If the pantry has the same thing twice, choose **Add existing item…** there to combine them. Matches between things you don't keep in the pantry are listed under **Not in pantry** at the bottom of the Pantry tab. They have no level and are never restocked; if you add one to the pantry later, its other names come with it. For ingredients the pantry tracks, **Show in pantry** in the same menu jumps to the entry. The shopping list has the same menu: click an item there to open it.

**Shopping** combines the amounts for the week's uncooked dinners and adds everything the pantry is out of or low on under **Pantry restock**. To stop an item being listed there, click it and choose **Remove from pantry**. It updates itself whenever the plan, pantry or a recipe changes, keeping your ticks and anything under Extras. Lists for past weeks are left alone. A tick is cleared if the plan now needs more than you bought. **Restock pantry** sets the level of ticked items your pantry already tracks and takes them off the list. Anything else you ticked stays there as bought, and gets a checkmark in the plan.

For quick access, run **Kitchen: Create grocery list shortcut**. It creates a `Grocery List` note that always opens the current week's list. You can move or rename it.

**After cooking**, tick the dinner in the Plan tab and Kitchen asks what's left of each pantry item it used. The pantry never changes without you choosing it. Ticking the box in the note itself doesn't ask.

## Import recipes from the web

[Obsidian Web Clipper](https://obsidian.md/clipper) can save recipes from any site that publishes standard recipe data. It runs in your browser, so sites you're signed in to work too.

1. Download [recipe-clipper.json](https://github.com/guthriec/obsidian-kitchen/releases/latest/download/recipe-clipper.json) and import it in Web Clipper's settings.
2. Choose your vault in the template, and set the note location to your recipes folder, such as `Kitchen/Recipes`.
3. Open a recipe page, click Web Clipper and save.

The template is selected automatically on recipe pages. Recipes whose method is split into named sections may come through without the steps.

## Files

| Properties | Usual name | Format |
| --- | --- | --- |
| `kitchen: plan` | `Meal Plan.md` | `## 2027-01-04 Monday`, then `- [ ] [[Recipe]]`. `[x]` means cooked, and `×1.5` after the link scales the recipe. `- [ ] 2 salmon fillets` is an ingredient without a recipe, and a bullet without a checkbox is a note. |
| `kitchen: pantry` | `Pantry.md` | Items under `## Plenty`, `## Low` and `## Out`. `- Rice (aka basmati rice)` adds another name. Names for things you don't stock go under `## Not in pantry`. |
| `kitchen: shopping` and `week: 2027-01-04` | `Shopping/Week of 2027-01-04.md` | A checklist you can also use on your phone. |

If two notes have the same properties, Kitchen uses the one with the usual name, or else the first by path. The other opens as ordinary Markdown.

The recipes folder and the first day of the week can be changed in settings.

## Development

- `npm run build` type-checks and builds into `dist/` and the test vault.
- `npm run dev` rebuilds into the test vault on change. Reload the plugin in Obsidian to see it.
- `npm test` runs the unit tests for `src/core/`, which has no Obsidian dependency.
- `npm run vault:reset` restores the test vault's sample plan and pantry, and deletes its shopping lists.

To release, set the new version in `manifest.json` and `package.json`, commit, then push a matching tag such as `v0.1.1`. GitHub Actions tests and builds the plugin and publishes the release.

## License

MIT
