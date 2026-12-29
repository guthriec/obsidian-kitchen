# Kitchen for Obsidian

Save recipes, plan the week's dinners, track your pantry and generate a shopping list. Everything is stored as plain Markdown in your vault.

## Try it

In Obsidian, choose **Open folder as vault**, pick `test-vault`, and trust the author when asked. The plugin is already installed there. Click the chef's hat in the ribbon.

To use it in your own vault, copy `test-vault/.obsidian/plugins/kitchen/` to `<vault>/.obsidian/plugins/` and enable **Kitchen** under Community plugins.

## How it works

**Recipes** are the notes in `Recipes/`. Kitchen reads the list under the `Ingredients` heading, amount first (`400 g spaghetti`). Subheadings such as "For the sauce" are fine.

**Plan** shows one calendar week, opening on the coming one. Add any number of recipes to each day. Every recipe lists what to buy and what comes from the pantry.

**Pantry** items are Plenty, Low or Out. Plenty and Low count as available; Out or untracked means a shop. Each recipe is checked on its own, so two dinners can rely on the same item. If a recipe words something differently, click the ingredient and choose **Same as a pantry item…**.

**Shopping** combines the amounts for the week's uncooked dinners and also lists everything running low. Updating the list keeps your ticks and anything under Extras. A tick is cleared if the plan now needs more than you bought.

**After cooking**, tick the dinner in the Plan tab and Kitchen asks what's left of each pantry item it used. The pantry never changes without you choosing it. Ticking the box in the note itself doesn't ask.

## Import recipes from the web

[Obsidian Web Clipper](https://obsidian.md/clipper) can save recipes from any site that publishes standard recipe data. It runs in your browser, so sites you're signed in to work too.

1. In Web Clipper's settings, import `web-clipper/recipe-clipper.json`.
2. Choose your vault in the template. If your recipes folder isn't `Recipes`, change the note location to match.
3. Open a recipe page, click Web Clipper and save.

The template is selected automatically on recipe pages. Recipes whose method is split into named sections may come through without the steps.

## Files

| Note | Format |
| --- | --- |
| `Kitchen/Meal Plan.md` | `## 2027-01-04 Monday`, then `- [ ] [[Recipe]]`. `[x]` means cooked. |
| `Kitchen/Pantry.md` | Items under `## Plenty`, `## Low` and `## Out`. `- Rice (aka basmati rice)` adds another name. |
| `Kitchen/Shopping/Week of 2027-01-04.md` | A checklist you can also use on your phone. |

Folders and the first day of the week can be changed in settings.

## Development

Needs Node 22.18 or later. Run `npm install` first.

- `npm run build` type-checks and builds into `dist/` and the test vault. Commit the test vault's copy along with source changes.
- `npm run dev` rebuilds into the test vault on change. Reload the plugin in Obsidian to see it.
- `npm test` runs the unit tests for `src/core/`, which has no Obsidian dependency.
- `npm run vault:reset` restores the test vault's sample plan and pantry.
