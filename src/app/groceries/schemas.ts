// `* as z`, not `{ z }`: the browser bundle otherwise keeps every zod locale, 40 KB gzipped.
import * as z from "zod";

import { CATEGORY_SLUGS, type CategorySlug } from "./categories";

/**
 * Input contracts for the grocery server actions.
 *
 * Actions are public endpoints: arguments arrive from the network, so the form's own checks are
 * convenience. These schemas are the boundary, and the client imports the same ones so the two can
 * never disagree. Mirrors src/app/tasks/schemas.ts.
 */

const uuid = z.uuid("Expected a UUID");

const name = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must be 100 characters or fewer");

const category = z.enum(CATEGORY_SLUGS as readonly [CategorySlug, ...CategorySlug[]], {
  message: "Pick one of the listed categories",
});

/** Bare calendar dates only. `date` columns hold no clock time and neither does an estimate. */
export const expiresOn = z.iso.date("Expiry must be in YYYY-MM-DD format").refine(
  (value) => value >= "2020-01-01" && value <= "2100-01-01",
  "Expiry must be between 2020-01-01 and 2100-01-01",
);

const quantity = z
  .number()
  .int("Quantity must be a whole number")
  .min(1, "Quantity must be at least 1")
  .max(999, "Quantity must be 999 or fewer");

export const addGroceryItemSchema = z.object({
  workspaceId: uuid,
  name,
  /** Omit category to preserve the existing pantry classification. */
  category: category.optional(),
  /** 'stock' puts it in the pantry, 'list' puts it on the shopping list. */
  target: z.enum(["stock", "list"]),
  quantity: quantity.nullish(),
  expiresOn: expiresOn.nullish(),
});

export const suggestGroceryCategorySchema = z.object({ workspaceId: uuid, name });

export const setNeededSchema = z.object({ itemId: uuid, needed: z.boolean() });

export const markBoughtSchema = z.object({
  itemId: uuid,
  quantity: quantity.nullish(),
  /** Omitted means "use the category's shelf life"; null means "no expiry at all". */
  expiresOn: expiresOn.nullish(),
  /** Bought on the shopping list: add nothing if another tap already cleared the entry. */
  onlyIfNeeded: z.boolean().optional(),
});

/**
 * The stock row's version as the caller loaded it. The RPC refuses the write when the row has
 * changed since (migration 035); omitted means write regardless.
 */
const expectedVersion = z.number().int().positive().nullish();

/** Date-only writes never restate quantity or product fields from stale props. */
export const extendLotSchema = z.object({ lotId: uuid, expiresOn, expectedVersion });
export const discardLotSchema = z.object({ lotId: uuid, keepOnList: z.boolean(), expectedVersion });
export const editLotSchema = z.object({
  lotId: uuid, quantity, expiresOn: expiresOn.nullable(),
  expiryIsEstimate: z.boolean().default(false), expectedVersion,
});

export const finishItemSchema = z.object({ itemId: uuid, keepOnList: z.boolean() });

export const adjustQuantitySchema = z.object({
  itemId: uuid,
  delta: z
    .number()
    .int("Delta must be a whole number")
    .refine((value) => value !== 0, "Delta must not be zero")
    .refine((value) => Math.abs(value) <= 99, "Delta must be 99 or fewer"),
});

export const editItemSchema = z.object({
  itemId: uuid,
  name,
  category: category.optional(),
});

export const forgetItemSchema = z.object({ itemId: uuid });

export type AddGroceryItemInput = z.input<typeof addGroceryItemSchema>;
export type SuggestGroceryCategoryInput = z.input<typeof suggestGroceryCategorySchema>;
export type SetNeededInput = z.input<typeof setNeededSchema>;
export type MarkBoughtInput = z.input<typeof markBoughtSchema>;
export type ExtendLotInput = z.input<typeof extendLotSchema>;
export type EditLotInput = z.input<typeof editLotSchema>;
export type DiscardLotInput = z.input<typeof discardLotSchema>;
export type FinishItemInput = z.input<typeof finishItemSchema>;
export type AdjustQuantityInput = z.input<typeof adjustQuantitySchema>;
export type EditItemInput = z.input<typeof editItemSchema>;
export type ForgetItemInput = z.input<typeof forgetItemSchema>;

/** Shown when stock was saved but the item could not be taken off the shopping list. */
export const stillOnListMessage = (name: string) => `${name} was added but is still on your shopping list`;
