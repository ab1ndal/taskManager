import type { Claim, IncomeSource, MoneyCategory } from "./categories";
import type { PastExpense } from "./types";

const words = (text: string): string[] => [...(text.toLowerCase().match(/\p{L}{3,}/gu) ?? [])];
const keyOf = (text: string) => words(text).join(" ") || text.trim().toLowerCase();

const FOOD = /\b(restaurants?|cafe|coffee|pizza|pizzeria|grill|bakery|taqueria|sushi|ramen|diner|bistro|burgers?|tacos?|boba|dosa|chai|brunch|lunch|dinner)\b/i;
/** Below this share of the votes it is better to ask. On six real months it cut wrong guesses by a third. */
const MIN_AGREEMENT = 0.6;

/** From the household's own past: the same place first, then the words in it. Null means ask. */
export function guessCategory(description: string, past: readonly PastExpense[]): MoneyCategory | null {
  const key = keyOf(description);
  const newestFirst = [...past].sort((a, b) => b.date.localeCompare(a.date));
  const same = newestFirst.find((entry) => keyOf(entry.description) === key);
  if (same) return same.category;

  const wanted = new Set(words(description));
  const scores = new Map<MoneyCategory, number>();
  for (const word of wanted) {
    const uses = newestFirst.filter((entry) => words(entry.description).includes(word));
    // A word used for many things says little, so each word's vote is shared out. Rare words count less.
    for (const { category } of uses) {
      scores.set(category, (scores.get(category) ?? 0) + Math.min(uses.length, 5) / uses.length);
    }
  }
  const total = [...scores.values()].reduce((sum, score) => sum + score, 0);
  const best = [...scores].sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] / total >= MIN_AGREEMENT) return best[0];
  return FOOD.test(description) ? "restaurants" : null;
}

/** The household's medical claims are paid out by PayPro, whatever else the line says. */
const PAYPRO = /\bpay ?pro\b/i;

export function guessIncomeSource(description: string): IncomeSource {
  if (PAYPRO.test(description)) return "reimbursement";
  if (/salary|pay ?check|payroll|wages/i.test(description)) return "salary";
  if (/reimburs|repa(id|y)|claim/i.test(description)) return "reimbursement";
  if (/refund|return/i.test(description)) return "refund";
  return "other";
}

/** Which claim a repayment settles. */
export function guessRepays(description: string): Claim {
  return PAYPRO.test(description) || /\bmedical\b/i.test(description) ? "medical" : "office";
}

/** An entry with the same day and amount. It may be a second real purchase, so a person decides. */
export function findDuplicate(
  row: { date: string; amountCents: number },
  existing: readonly { date: string; amountCents: number; description: string }[]
): string | null {
  return existing.find((e) => e.date === row.date && e.amountCents === row.amountCents)?.description ?? null;
}
