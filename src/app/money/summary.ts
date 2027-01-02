import type { Claim } from "./categories";
import type { Entry, Expense, Income } from "./types";

const total = (entries: readonly Entry[]) => entries.reduce((sum, e) => sum + e.amountCents, 0);

/** The one place that knows what each mark counts toward. */
export function summarizeMonth(entries: readonly Entry[]) {
  const expenses = entries.filter((e): e is Expense => e.kind === "expense");
  const income = entries.filter((e): e is Income => e.kind === "income");
  // Trips, tuition and similar come out of running savings and never count against the month.
  const spentCents = total(expenses.filter((e) => !e.isMajor));
  const receivedCents = total(income);
  const claimed = (claim: Claim) => ({
    spentCents: total(expenses.filter((e) => e.claim === claim)),
    repaidCents: total(income.filter((e) => e.claim === claim)),
  });
  return {
    spentCents,
    receivedCents,
    keptCents: receivedCents - spentCents,
    majorCents: total(expenses.filter((e) => e.isMajor)),
    unplannedCents: total(expenses.filter((e) => e.isUnplanned && !e.isMajor)),
    office: claimed("office"),
    medical: claimed("medical"),
  };
}

export type MonthSummary = ReturnType<typeof summarizeMonth>;

/** One group per day that has entries, in the order given: a statement is checked day by day. */
export function byDay<T extends { date: string }>(entries: readonly T[]): { date: string; rows: T[] }[] {
  const days: { date: string; rows: T[] }[] = [];
  for (const entry of entries) {
    const last = days.at(-1);
    if (last?.date === entry.date) last.rows.push(entry);
    else days.push({ date: entry.date, rows: [entry] });
  }
  return days;
}

/** "12%", or nothing when there is no whole to take a share of. */
export function share(partCents: number, wholeCents: number): string {
  if (wholeCents <= 0) return "";
  const percent = Math.round((partCents / wholeCents) * 100);
  return percent === 0 && partCents > 0 ? "<1%" : `${percent}%`;
}
