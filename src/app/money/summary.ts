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

/** "12%", or nothing when there is no whole to take a share of. */
export function share(partCents: number, wholeCents: number): string {
  return wholeCents > 0 ? `${Math.round((partCents / wholeCents) * 100)}%` : "";
}
