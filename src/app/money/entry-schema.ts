// `* as z`, not `{ z }`: the browser bundle otherwise keeps every zod locale, 40 KB gzipped.
import * as z from "zod";

import { MAX_AMOUNT_CENTS } from "./amount";
import { CLAIMS, INCOME_SOURCE_SLUGS, MONEY_CATEGORY_SLUGS } from "./categories";
import { isMonth } from "./months";

/** The limits migration 039 enforces. Actions are public endpoints, so this is the boundary. */
const uuid = z.uuid("Expected a UUID");
const common = {
  date: z.iso.date("Pick a date").refine((d) => d >= "2000-01-01" && d < "2100-01-01", "Pick a date"),
  amountCents: z.number().int().min(1, "Enter an amount").max(MAX_AMOUNT_CENTS, "That amount is too large"),
  description: z.string().trim().min(1, "Say what it was").max(200, "Use 200 characters or fewer"),
  memberId: uuid.nullable(),
};

const expense = z.object({
  ...common,
  kind: z.literal("expense"),
  category: z.enum(MONEY_CATEGORY_SLUGS, { message: "Pick a category" }),
  claim: z.enum(CLAIMS).nullable(),
  cardId: uuid.nullable(),
  isUnplanned: z.boolean(),
  isMajor: z.boolean(),
});
const income = z
  .object({
    ...common,
    kind: z.literal("income"),
    incomeSource: z.enum(INCOME_SOURCE_SLUGS),
    claim: z.enum(CLAIMS).nullable(),
  })
  .refine((e) => e.claim === null || e.incomeSource === "reimbursement", "Only a repayment can settle a claim");

export const entrySchema = z.discriminatedUnion("kind", [expense, income]);
export type EntryInput = z.infer<typeof entrySchema>;

export const MAX_ENTRIES = 500;
export const saveEntriesSchema = z.object({
  workspaceId: uuid,
  batchId: uuid,
  entries: z
    .array(z.object({ index: z.number().int().min(0).max(1_000_000), entry: entrySchema }))
    .min(1)
    .max(MAX_ENTRIES),
});
export const updateEntrySchema = z.object({ workspaceId: uuid, entryId: uuid, entry: entrySchema });
export const deleteEntrySchema = z.object({ workspaceId: uuid, entryId: uuid });
export const addCardSchema = z.object({
  workspaceId: uuid,
  name: z
    .string()
    .trim()
    .min(1, "Name the card")
    .max(60, "Use 60 characters or fewer")
    .refine((n) => !/\d{7,}/.test(n.replace(/[ -]/g, "")), "Use a nickname, never the card number"),
});
export const finishedThroughSchema = z.object({ workspaceId: uuid, month: z.string().refine(isMonth, "Pick a month") });
