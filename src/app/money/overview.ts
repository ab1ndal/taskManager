import type { MoneyCategory } from "./categories";
import { addMonths } from "./months";

/** One group of the `money_month_totals` view. `month` is `2026-11`. */
export type MonthTotal = {
  month: string;
  kind: "expense" | "income";
  category: MoneyCategory | null;
  isMajor: boolean;
  amountCents: number;
  officeCents: number;
  unplannedCents: number;
};

export type MonthFigures = {
  month: string;
  receivedCents: number;
  spentCents: number;
  keptCents: number;
  /** Trips, tuition and similar. They come out of savings and are not part of `spentCents`. */
  majorCents: number;
  /** False while entries may still be missing. With no month marked, only the current one is known to be. */
  isFinished: boolean;
};
export type CategoryFigures = { category: MoneyCategory; cents: number; usualCents: number };
export type Insight =
  | { kind: "category"; category: MoneyCategory; cents: number; usualCents: number }
  | { kind: "unplanned"; cents: number };

const MONTHS_SHOWN = 12;
const USUAL_MONTHS = 6;
/** Fewer than this cannot say what is usual. */
export const MIN_MONTHS = 3;
const MAX_INSIGHTS = 5;
/** Amounts are shown in whole dollars, so a smaller difference would read as $0. */
export const MIN_DIFFERENCE_CENTS = 100;

const sum = (rows: readonly MonthTotal[], of: (row: MonthTotal) => number) => rows.reduce((total, row) => total + of(row), 0);
const amount = (row: MonthTotal) => row.amountCents;
/** What the household pays itself. Office costs are paid back, so spending less on them saves nothing. */
const ownAmount = (row: MonthTotal) => row.amountCents - row.officeCents;

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  for (let month = first; month <= last; month = addMonths(month, 1)) months.push(month);
  return months;
}

/** Null until the household has an entry. `finishedThrough` is the last month with nothing left to enter. */
export function buildOverview(allRows: readonly MonthTotal[], thisMonth: string, finishedThrough: string | null) {
  // A mistyped future date is not money saved or spent yet.
  const rows = allRows.filter((row) => row.month <= thisMonth);
  if (rows.length === 0) return null;
  const firstMonth = rows.reduce((first, row) => (row.month < first ? row.month : first), thisMonth);
  const income = rows.filter((row) => row.kind === "income");
  const expenses = rows.filter((row) => row.kind === "expense");
  const everyday = expenses.filter((row) => !row.isMajor);

  const earliestShown = addMonths(thisMonth, 1 - MONTHS_SHOWN);
  const months = monthsBetween(firstMonth > earliestShown ? firstMonth : earliestShown, thisMonth).map((month): MonthFigures => {
    const inMonth = (row: MonthTotal) => row.month === month;
    const receivedCents = sum(income.filter(inMonth), amount);
    const spentCents = sum(everyday.filter(inMonth), amount);
    return {
      month,
      receivedCents,
      spentCents,
      keptCents: receivedCents - spentCents,
      majorCents: sum(expenses.filter((row) => row.isMajor && inMonth(row)), amount),
      isFinished: finishedThrough === null ? month < thisMonth : month <= finishedThrough,
    };
  });

  return {
    firstMonth,
    months,
    savedCents: sum(income, amount) - sum(expenses, amount),
    office: {
      spentCents: sum(expenses, (row) => row.officeCents),
      repaidCents: sum(income, (row) => row.officeCents),
    },
    ...compareWithUsual(everyday, firstMonth, finishedThrough),
  };
}
export type Overview = NonNullable<ReturnType<typeof buildOverview>>;

/** The last finished month against the finished months before it. */
function compareWithUsual(everyday: readonly MonthTotal[], firstMonth: string, finishedThrough: string | null) {
  const nothing = { finishedCount: 0, categories: [] as CategoryFigures[], insights: [] as Insight[] };
  if (finishedThrough === null) return nothing;

  const finished = monthsBetween(firstMonth, finishedThrough);
  const before = finished.slice(0, -1).slice(-USUAL_MONTHS);
  const compare = (of: (row: MonthTotal) => number): CategoryFigures[] => {
    if (before.length < MIN_MONTHS) return [];
    const spentOn = (category: MoneyCategory, month: string) =>
      sum(everyday.filter((row) => row.category === category && row.month === month), of);
    return [...new Set(everyday.map((row) => row.category!))]
      .map((category) => ({
        category,
        cents: spentOn(category, finishedThrough),
        usualCents: median(before.map((month) => spentOn(category, month))),
      }))
      .filter(({ cents, usualCents }) => cents !== 0 || usualCents !== 0)
      .sort((a, b) => b.cents - a.cents);
  };

  const categories = compare(amount);
  const insights: Insight[] = compare(ownAmount)
    .filter(({ cents, usualCents }) => cents - usualCents >= MIN_DIFFERENCE_CENTS)
    .map(({ category, cents, usualCents }) => ({ kind: "category", category, cents: cents - usualCents, usualCents }));
  if (finished.length >= MIN_MONTHS) {
    const unplanned = median(
      finished.slice(-USUAL_MONTHS).map((month) => sum(everyday.filter((row) => row.month === month), (row) => Math.min(row.unplannedCents, ownAmount(row))))
    );
    if (unplanned >= MIN_DIFFERENCE_CENTS) insights.push({ kind: "unplanned", cents: unplanned });
  }
  return { finishedCount: finished.length, categories, insights: insights.sort((a, b) => b.cents - a.cents).slice(0, MAX_INSIGHTS) };
}

/** A round top for the axis, at least as large as the highest bar, that halves into a round number. */
export function axisTop(maxCents: number): number {
  const dollars = Math.max(maxCents / 100, 1);
  const power = 10 ** Math.floor(Math.log10(dollars));
  const step = [1, 2, 4, 6, 8, 10].find((n) => n * power >= dollars)!;
  return step * power * 100;
}
