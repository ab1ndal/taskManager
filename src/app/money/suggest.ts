import type { IncomeSource, MoneyCategory } from "./categories";
import { addMonths } from "./months";
import type { PastExpense } from "./types";

const words = (text: string): string[] => [...(text.toLowerCase().match(/\p{L}{3,}/gu) ?? [])];
const keyOf = (text: string) => words(text).join(" ") || text.trim().toLowerCase();

/** Guesses from the household's own past: the same description first, then the words in it. */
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
  return [...scores].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function guessIncomeSource(description: string): IncomeSource {
  if (/salary|pay ?check|payroll|wages/i.test(description)) return "salary";
  if (/reimburs|repa(id|y)|claim/i.test(description)) return "reimbursement";
  if (/refund|return/i.test(description)) return "refund";
  return "other";
}

/** Bills seen in at least three of the four months before this one and not yet in it. */
export function usualThisMonth(past: readonly PastExpense[], month: string): PastExpense[] {
  const recent = [1, 2, 3, 4].map((n) => addMonths(month, -n));
  const groups = new Map<string, PastExpense[]>();
  for (const entry of past) groups.set(keyOf(entry.description), [...(groups.get(keyOf(entry.description)) ?? []), entry]);

  return [...groups.values()].flatMap((entries) => {
    const perMonth = recent.map((m) => entries.filter((e) => e.date.startsWith(m)).length);
    // Something bought several times a month is a habit, not a bill with one amount to repeat.
    const isBill = perMonth.filter((n) => n === 1).length >= 3 && Math.max(...perMonth) === 1;
    if (!isBill || entries.some((e) => e.date.startsWith(month))) return [];
    return [entries.filter((e) => e.date < `${month}-01`).sort((a, b) => b.date.localeCompare(a.date))[0]];
  }).sort((a, b) => b.amountCents - a.amountCents);
}

/** An entry with the same day and amount. It may be a second real purchase, so a person decides. */
export function findDuplicate(
  row: { date: string; amountCents: number },
  existing: readonly { date: string; amountCents: number; description: string }[]
): string | null {
  return existing.find((e) => e.date === row.date && e.amountCents === row.amountCents)?.description ?? null;
}

/** What the statement says minus what has been entered. Refunds lower a statement's total. */
export function statementGap(totalCents: number, rows: readonly { amountCents: number; isRefund: boolean }[]): number {
  return totalCents - rows.reduce((sum, row) => sum + (row.isRefund ? -row.amountCents : row.amountCents), 0);
}
