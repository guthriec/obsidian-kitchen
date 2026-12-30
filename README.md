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

Notes with a `kitchen` property open as interactive screens, however you get to them. Kitchen creates them for you, and you can move or rename them freely. To edit the Markdown instead, use the pencil button at the top right; **Open in Kitchen** in the note's **⋯** menu switches back. In a new vault, run **Kitchen: Plan dinners** from the command palette once to create the notes.

**Recipes** are the notes in `Recipes/`. Kitchen reads the list under the `Ingredients` heading, amount first (`400 g spaghetti`). Subheadings such as "For the sauce" are fine.

**Plan** shows one calendar week, opening on the coming one. Add any number of recipes to each day. Every recipe lists what to buy and what comes from the pantry. Scale a dinner with − and +, or type the servings you want; its ingredients and the shopping list follow. Servings come from the recipe's `servings` property. You can also start from a recipe: the calendar button on its card in the Recipes tab, or at the top of its note, adds it to a day.

**Pantry** items are Plenty, Low or Out. Plenty and Low count as available; Out or untracked means a shop. Each recipe is checked on its own, so two dinners can rely on the same item.

Matching is deliberately strict: Kitchen ignores amounts, plurals, sizes (small, medium, large) and anything after a comma, and otherwise the names must be the same. When a recipe words something differently, click the ingredient and choose **Match to a pantry item…**. If the pantry doesn't have it yet, type a name there to add it. The match then counts in every recipe. It is kept in the pantry note, as in `- Rice (aka basmati rice)`, and clicking an item in the Pantry tab lets you change an item's name and its other names. For ingredients the pantry tracks, **Show in pantry** in the same menu jumps to the entry. The shopping list has the same menu: click an item there to open it.

**Shopping** combines the amounts for the week's uncooked dinners and also lists everything running low. It updates itself whenever the plan, pantry or a recipe changes, keeping your ticks and anything under Extras. Lists for past weeks are left alone. A tick is cleared if the plan now needs more than you bought.

**After cooking**, tick the dinner in the Plan tab and Kitchen asks what's left of each pantry item it used. The pantry never changes without you choosing it. Ticking the box in the note itself doesn't ask.

## Import recipes from the web

[Obsidian Web Clipper](https://obsidian.md/clipper) can save recipes from any site that publishes standard recipe data. It runs in your browser, so sites you're signed in to work too.

1. In Web Clipper's settings, import `web-clipper/recipe-clipper.json`.
2. Choose your vault in the template. If your recipes folder isn't `Recipes`, change the note location to match.
3. Open a recipe page, click Web Clipper and save.

The template is selected automatically on recipe pages. Recipes whose method is split into named sections may come through without the steps.

## Files

| Properties | Default location | Format |
| --- | --- | --- |
| `kitchen: plan` | `Kitchen/Meal Plan.md` | `## 2027-01-04 Monday`, then `- [ ] [[Recipe]]`. `[x]` means cooked, and `×1.5` after the link scales the recipe. |
| `kitchen: pantry` | `Kitchen/Pantry.md` | Items under `## Plenty`, `## Low` and `## Out`. `- Rice (aka basmati rice)` adds another name. |
| `kitchen: shopping` and `week: 2027-01-04` | `Kitchen/Shopping/Week of 2027-01-04.md` | A checklist you can also use on your phone. |

If two notes have the same properties, Kitchen uses the one at the default location, or else the first by path. The other opens as ordinary Markdown.

Folders and the first day of the week can be changed in settings.

## Development

- `npm run build` type-checks and builds into `dist/` and the test vault.
- `npm run dev` rebuilds into the test vault on change. Reload the plugin in Obsidian to see it.
- `npm test` runs the unit tests for `src/core/`, which has no Obsidian dependency.
- `npm run vault:reset` restores the test vault's sample plan and pantry.

To release, set the new version in `manifest.json` and `package.json`, commit, then push a matching tag such as `v0.1.1`. GitHub Actions tests and builds the plugin and publishes the release.

## License

MIT
