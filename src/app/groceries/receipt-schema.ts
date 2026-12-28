import { z } from "zod";

import { GROCERY_CATEGORIES, type CategorySlug } from "./categories";
import { toReviewItem, type ReviewGroceryItem } from "./dictate-schema";

/** Contracts for "Scan receipt" (docs/product.md § Groceries). Pure, so tests need no network. */

/** Under the 3 MB `serverActions.bodySizeLimit` in next.config.ts; the phone sends far less. */
export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;

/** Longest side sent to the model: enough to read a long receipt, small enough to stay cheap. */
export const RECEIPT_MAX_SIDE_PX = 2000;

/** Most-used names sent for matching. Bounds the prompt, and so the cost, of a large pantry. */
export const MAX_KNOWN_ITEMS = 400;

export const receiptInputSchema = z.object({
  workspaceId: z.uuid("Expected a UUID"),
  image: z
    .instanceof(Blob, { message: "Expected a photo" })
    .refine((image) => image.size > 0, "That photo was empty — try again")
    .refine((image) => image.size <= MAX_RECEIPT_BYTES, "That photo is too large — try again")
    .refine((image) => image.type === "image/jpeg", "Unsupported photo format"),
});

/** One receipt line as the model returns it. Like dictation, nothing here is trusted yet. */
export const rawReceiptItemSchema = z.object({
  receiptText: z.string().trim().min(1),
  existingItem: z.string().nullable(),
  name: z.string().trim().min(1),
  quantity: z.number().int().positive().max(999).nullable(),
  category: z.string(),
  confidence: z.number().min(0).max(1),
});

export type RawReceiptItem = z.infer<typeof rawReceiptItemSchema>;
export type KnownItem = { name: string; category: CategorySlug; needed: boolean };

/**
 * A matched line takes the stored name and category: the add is keyed on the name, and it would
 * overwrite the category. A match the model invented is ignored and the line becomes a new item.
 */
export function toReceiptReviewItem(raw: RawReceiptItem, known: KnownItem[], today: string): ReviewGroceryItem {
  const find = (name: string) =>
    known.find((item) => item.name.trim().toLowerCase() === name.trim().toLowerCase());
  const match = (raw.existingItem ? find(raw.existingItem) : undefined) ?? find(raw.name);
  const item = toReviewItem({ ...raw, sourceText: raw.receiptText, expiresOn: null }, today);
  return match
    ? { ...item, name: match.name, category: match.category, existingName: match.name, onList: match.needed }
    : item;
}

export function buildReceiptPrompt(known: KnownItem[]): string {
  return [
    "Read this US grocery store receipt and list the products bought, for a vegetarian Indian",
    "household's pantry. Expand store abbreviations (e.g. 'ORG RED ONION' is onions).",
    "Skip prices, totals, tax, bag fees, deposits, coupons, discounts, payment and loyalty lines,",
    "and anything refunded or voided. Combine repeated lines for one product into one item.",
    "",
    "For each product, return:",
    "- receiptText: the product line as printed, without the price",
    "- existingItem: the household's item it belongs to, copied exactly from the list below, or null.",
    "  Ignore brand, variety, colour, size, fat level and 'organic': red onions belong to Onions.",
    "  Do not match a product that is cooked or used differently: coconut milk is not Milk, green",
    "  onions are not Onions, tomato sauce is not Tomatoes, frozen peas are not fresh Peas",
    "- name: the simple everyday product name, without brand, variety, size or 'organic'",
    "- quantity: how many units were bought. For a pack of individually counted things such as eggs,",
    "  the total pieces if printed. For anything sold by weight, 1. Null if unreadable",
    `- category: exactly one of these slugs (label in brackets): ${GROCERY_CATEGORIES.map((c) => `${c.slug} (${c.label})`).join(", ")}`,
    "- confidence: 0 to 1, how sure you are of the product and of the match",
    "",
    "If this is not a receipt, return no items.",
    `Household items: ${JSON.stringify(known.map((item) => item.name))}`,
  ].join("\n");
}
