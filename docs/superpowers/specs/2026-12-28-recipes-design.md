# Recipes: design and build plan

Date: 2026-12-28
Status: approach A approved, built and released to production 2026-12-28. Still open: accuracy and
cost on real screenshots, and a check at iPhone width (see "Build plan").

## What the owner asked for

Add recipes to the app by uploading a screenshot with a small note, store them properly, and be told
what to buy for a recipe. Other ways to add recipes may come later. Keep it simple and very cheap.

Everything below that is not in that paragraph is a proposal.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. Read once, save structured ingredients (recommended)** | One model call per recipe. Pantry checks are plain code: instant and free. An ingredient named differently from its pantry item needs its name fixed once. |
| B. Ask the model at every shopping check | Copes with odd names, but each check is slower and costs money. |
| C. Keep only the screenshot and note | Simplest, but cannot say what to buy. |

## Behaviour

1. **Recipes** is a third view in `/groceries`, beside Shopping list and Pantry. Household
   workspaces only; every member can read, add, edit and delete.
2. **Add recipe** takes one to three screenshots and an optional note.
3. The model fills in name, servings, ingredients and steps. The person corrects these on a review
   screen; nothing is saved before they confirm.
4. Opening a recipe compares it with the current pantry:

```
Palak Paneer · serves 4
Note: use less cream

Buy                      You have
[x] Paneer   400 g       [ ] Onions   2
[x] Cream    1/4 cup     [ ] Garlic   4 cloves

[ Add 2 to shopping list ]
```

Rules:

- **Have it** is decided by name only (owner's decision, 2026-12-28): a pantry item with the same
  name (trimmed, ignoring case and singular or plural) is in stock. The recipe's amounts are shown
  but never compared, and the pantry count is not shown.
- Missing ingredients start ticked. Ones in stock start unticked, and can be ticked if running low.
- Staples (salt, oil, common spices) that are missing are listed but start unticked. Water is dropped.
- An ingredient already on the shopping list says so and starts unticked.
- The shopping list stores no amounts, so it gets "Paneer", not "Paneer 400 g".
- The note is stored as written. It is also given to the model as context, but does not rewrite the
  recipe.
- Screenshots are never stored, as with receipts.

**Out of scope:** meal planning, scaling servings, unit conversion, deducting stock after cooking,
and links or pasted text (see "Later ways to add").

## Data

One migration, `037_recipes.sql`. Existing grocery tables do not change.

- `recipes`: `id`, `workspace_id` (cascade), `name`, `servings` (nullable), `note` (nullable),
  `ingredients` (jsonb), `steps` (text, nullable), `added_by_member_id`, `created_at`.
- `ingredients` is an ordered array of 1 to 60 `{ name, amount, staple }`. `amount` is free text such
  as "1/4 cup", or null. The shape is validated in `recipe-schema.ts`.

Two changes from the approved plan:

- **No `recipe_ingredients` table.** Ingredients are only read and written with their recipe, so one
  row makes every save all-or-nothing and no save RPC is needed.
- **No ingredient category.** Adding to the shopping list already works one out.

Ingredients link to the pantry **by name, not by id**. A match then appears by itself when the item
is added to the pantry later, and forgetting a pantry item cannot damage a recipe.

Members read through RLS with `private.is_workspace_member(workspace_id)`. They have no write grant:
writes go through server actions, which check membership first.

## Reuse

| Need | Existing code |
|---|---|
| Shrink photos and strip location | `src/app/groceries/shrink-photo.ts` |
| Model call, timeout, error mapping | `parseGroceryReceipt` in `dictate-actions.ts` |
| Household names in the prompt, ignoring invented matches | `receipt-schema.ts` |
| Add to the shopping list | `addGroceryItem` with target `list` |

Send all screenshots in a single call. Together they must stay under the 3 MB
`serverActions.bodySizeLimit`, so cap the total at 2.5 MB.

**Cost:** a one-photo receipt measured about $0.0004. A recipe has more output, and up to three
images, so expect more than that but well under one cent. This is an estimate, not yet measured.

## Later ways to add

Every method produces the same draft (name, servings, note, ingredients, steps) and opens the same
review screen. A new method is only a new way to produce that draft; storage, review and the
shopping check stay as they are. Pasted text is the cheapest next one. Links need more care,
because the server would be fetching addresses that a user supplies.

## Build plan

- [x] **1. Buy check.** `checkRecipe` in `recipe-schema.ts`, with unit tests.
- [ ] **2. Reading.** Schema, prompt and `parseRecipe` are built and unit tested with a mocked model.
      **Open:** no accuracy or cost on real recipe screenshots is recorded. Add both here.
- [x] **3. Storage.** Migration 037, with save and delete as server actions. Unit tests cover access
      from another household; no test exercises the RLS policy itself.
- [x] **4. Add and review.** Recipes view, add sheet, review and edit screen.
- [x] **5. Recipe screen.** Buy/have lists, add to shopping list, edit, delete with confirmation.
- [ ] **6. Finish.** `e2e/recipes.spec.ts`, `docs/product.md` and `docs/db.md` are done.
      **Open:** no check at iPhone width is recorded.
- [x] **7. Release.** Migration 037 applied to production and the code deployed, 2026-12-28.

## Known limits

- Names match ignoring case, spacing and simple English plurals ("Onion" and "Onions"). Different
  words for one product ("Coriander" and "Cilantro") do not match. The prompt asks the model to
  reuse household names, and the review screen lets a person correct them.
- The edit screen cannot change whether an ingredient is a staple. Removing it and adding it again
  makes it a non-staple.
