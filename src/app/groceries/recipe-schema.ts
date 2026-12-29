import { z } from "zod";

import { singular } from "./category-suggest";
import type { GroceryItem } from "./types";

/** Contracts for recipes (docs/product.md § Groceries). Pure, so tests need no network. */

export const MAX_RECIPE_PHOTOS = 3;

/** All photos together, under the 3 MB `serverActions.bodySizeLimit` in next.config.ts. */
export const MAX_RECIPE_PHOTO_BYTES = 2.5 * 1024 * 1024;

const MAX_INGREDIENTS = 60;

/** Blank text is stored as null, so "no note" has one representation. */
const optionalText = (max: number) =>
  z.string().trim().max(max, `Keep this under ${max} characters`).nullable().transform((text) => text || null);

export const recipeIngredientSchema = z.object({
  // The grocery item name limit: the name becomes a shopping-list item.
  name: z.string().trim().min(1, "Every ingredient needs a name").max(100, "That ingredient name is too long"),
  amount: optionalText(60),
  /** Salt, oil and the like: listed when missing, but not assumed to need buying. */
  staple: z.boolean(),
});

export const recipeDraftSchema = z.object({
  name: z.string().trim().min(1, "Give the recipe a name").max(120, "That recipe name is too long"),
  servings: optionalText(40),
  note: optionalText(500),
  ingredients: z.array(recipeIngredientSchema)
    .min(1, "Add at least one ingredient")
    .max(MAX_INGREDIENTS, `A recipe can have up to ${MAX_INGREDIENTS} ingredients`),
  steps: optionalText(8000),
});

export const recipePhotosSchema = z.object({
  workspaceId: z.uuid("Expected a UUID"),
  note: optionalText(500),
  images: z.array(
    z.instanceof(Blob, { message: "Expected a photo" })
      .refine((image) => image.size > 0, "That photo was empty — try again")
      .refine((image) => image.type === "image/jpeg", "Unsupported photo format"),
  )
    .min(1, "Choose a screenshot")
    .max(MAX_RECIPE_PHOTOS, `Choose up to ${MAX_RECIPE_PHOTOS} screenshots`)
    .refine((images) => images.reduce((sum, image) => sum + image.size, 0) <= MAX_RECIPE_PHOTO_BYTES,
      "Those screenshots are too large together — try fewer"),
});

/** `recipeId` null creates; otherwise that recipe is replaced. */
export const saveRecipeSchema = z.object({
  workspaceId: z.uuid("Expected a UUID"),
  recipeId: z.uuid("Expected a UUID").nullable(),
  draft: recipeDraftSchema,
});

export const deleteRecipeSchema = z.object({
  workspaceId: z.uuid("Expected a UUID"),
  recipeId: z.uuid("Expected a UUID"),
});

/** What the model returns. Untrusted: `toRecipeDraft` trims it to the limits above. */
export const rawRecipeSchema = z.object({
  name: z.string(),
  servings: z.string().nullable(),
  ingredients: z.array(z.object({ name: z.string(), amount: z.string().nullable(), staple: z.boolean() })),
  steps: z.array(z.string()),
});

export type RecipeIngredient = z.infer<typeof recipeIngredientSchema>;
export type RecipeDraft = z.infer<typeof recipeDraftSchema>;
export type Recipe = RecipeDraft & { id: string };
export type SaveRecipeInput = z.input<typeof saveRecipeSchema>;
export type DeleteRecipeInput = z.input<typeof deleteRecipeSchema>;

export function toRecipeDraft(raw: z.infer<typeof rawRecipeSchema>, note: string | null): RecipeDraft {
  const cut = (text: string | null, max: number) => text?.trim().slice(0, max).trim() || null;
  const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  return {
    name: cut(raw.name, 120) ?? "Untitled recipe",
    servings: cut(raw.servings, 40),
    note,
    ingredients: raw.ingredients
      .map((row) => ({ name: capitalise(cut(row.name, 100) ?? ""), amount: cut(row.amount, 60), staple: row.staple }))
      .filter((row) => row.name !== "")
      .slice(0, MAX_INGREDIENTS),
    steps: cut(raw.steps.map((step) => step.trim()).filter(Boolean).join("\n"), 8000),
  };
}

/** `listName` is the pantry's own name for a match, so adding "Onions" reuses "Onion". */
export type RecipeRow = RecipeIngredient & { listName: string; onList: boolean; ticked: boolean };

const exactKey = (name: string) => name.trim().toLowerCase();
/**
 * The same for singular and plural: dictation stores "Onion" where a recipe says "Onions". Only ever
 * compared with another key, so a word may be misspelt ("chily") as long as both forms agree.
 */
const productKey = (name: string) => exactKey(name).split(/\s+/).map((word) => singular(word)
  .replace(/ie?$/, "y") // chili, chilies; cookie, cookies
  .replace(/(sh|ch|x)e$/, "$1") // radish, radishes
  .replace(/(ea|oa)ve$/, "$1f")) // bay leaf, bay leaves
  .join(" ");

/**
 * Splits a recipe into what to buy and what is already in the pantry, by name only: the pantry
 * counts items while recipes use grams and cups, so amounts are shown but never compared.
 */
export function checkRecipe(
  ingredients: RecipeIngredient[],
  items: Pick<GroceryItem, "name" | "inStock" | "needed">[],
): { buy: RecipeRow[]; have: RecipeRow[] } {
  const known = new Map<string, typeof items>();
  for (const item of items) {
    const key = productKey(item.name);
    known.set(key, [...(known.get(key) ?? []), item]);
  }
  const buy: RecipeRow[] = [];
  const have: RecipeRow[] = [];
  for (const ingredient of ingredients) {
    // A pantry can hold both "Onion" and "Onions"; either one in stock means the household has it.
    const matches = known.get(productKey(ingredient.name)) ?? [];
    const item = matches.find((match) => match.inStock)
      ?? matches.find((match) => exactKey(match.name) === exactKey(ingredient.name))
      ?? matches[0];
    const onList = matches.some((match) => match.needed);
    const row = { ...ingredient, listName: item?.name ?? ingredient.name, onList };
    if (item?.inStock) have.push({ ...row, ticked: false });
    else buy.push({ ...row, ticked: !onList && !ingredient.staple });
  }
  return { buy, have };
}

export function buildRecipePrompt(knownNames: string[], note: string | null): string {
  return [
    "Read the recipe in these screenshots, for a vegetarian Indian household. Several screenshots are",
    "parts of one recipe, and may overlap. Ignore app buttons, ads, comments and other recipes.",
    "",
    "Return:",
    "- name: the dish name",
    "- servings: as written, without the word 'serves' (e.g. '4' or '2-3'), or null",
    "- ingredients: every ingredient once, in the order given. Leave out plain water and ice",
    "  - name: if one of the household items below is the same product, copy that name exactly.",
    "    Otherwise the simple name used to shop for it, without amount, brand or preparation",
    "    ('finely chopped red onions' is Onions). Do not swap products that are cooked or used",
    "    differently: coconut milk is not Milk, green onions are not Onions, coriander powder is not",
    "    fresh coriander, tomato paste is not Tomatoes",
    "  - amount: as written (e.g. '1/4 cup', '2 large'), joined with ' + ' if it is used more than once, or null",
    "  - staple: true only for salt, sugar, cooking oil, ghee, and dry spices or spice powders",
    "- steps: the method, one entry per step, without numbering. Empty if none is shown",
    "",
    "Never invent an ingredient, amount or step that is not shown. If there is no recipe, return no ingredients.",
    ...(note ? [`The person's own note, for context only: ${JSON.stringify(note)}`] : []),
    `Household items: ${JSON.stringify(knownNames)}`,
  ].join("\n");
}
