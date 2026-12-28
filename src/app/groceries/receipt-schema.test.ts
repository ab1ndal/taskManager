import { buildReceiptPrompt, toReceiptReviewItem, type KnownItem, type RawReceiptItem } from "./receipt-schema";

const known: KnownItem[] = [{ name: "Onions", category: "produce", needed: true }];
const raw = (patch: Partial<RawReceiptItem> = {}): RawReceiptItem => ({
  receiptText: "ORG RED ONION", existingItem: "onions", name: "Onion", quantity: 2,
  category: "pantry", confidence: 0.9, ...patch,
});

it("uses the stored name and category of a matched item", () => {
  expect(toReceiptReviewItem(raw(), known, "2026-12-27")).toMatchObject({
    name: "Onions", category: "produce", quantity: 2, existingName: "Onions", onList: true, sourceText: "ORG RED ONION",
  });
});

it("ignores a match the model invented", () => {
  const item = toReceiptReviewItem(raw({ existingItem: "Leeks", name: "Leek", category: "produce" }), known, "2026-12-27");
  expect(item).toMatchObject({ name: "Leek", category: "produce" });
  expect(item.existingName).toBeUndefined();
});

it("matches on the plain name when the model missed it", () => {
  expect(toReceiptReviewItem(raw({ existingItem: null, name: "ONIONS" }), known, "2026-12-27").existingName).toBe("Onions");
});

it("sends the household's item names in the prompt", () => {
  expect(buildReceiptPrompt(known)).toContain('["Onions"]');
});
