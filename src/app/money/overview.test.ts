import type { MoneyCategory } from "./categories";
import { axisTop, buildOverview, median, type MonthTotal } from "./overview";

const base = { isMajor: false, officeCents: 0, unplannedCents: 0 };
const spent = (month: string, category: MoneyCategory, dollars: number, more: Partial<MonthTotal> = {}): MonthTotal =>
  ({ ...base, month, kind: "expense", category, amountCents: dollars * 100, ...more });
const received = (month: string, dollars: number, more: Partial<MonthTotal> = {}): MonthTotal =>
  ({ ...base, month, kind: "income", category: null, amountCents: dollars * 100, ...more });

/** Groceries of 100, 200, 300 and so on, one month each. */
const groceries = (months: string[]) => months.map((month, i) => spent(month, "groceries", (i + 1) * 100));
const SPRING = ["2026-01", "2026-02", "2026-03", "2026-04"];

it("is empty until there is an entry", () => {
  expect(buildOverview([], "2026-11", null)).toBeNull();
});

it("keeps major costs out of a month but takes them from savings", () => {
  const overview = buildOverview(
    [received("2026-10", 1000), spent("2026-10", "rent", 600), spent("2026-10", "travel", 700, { isMajor: true })],
    "2026-11", "2026-10"
  )!;
  expect(overview.months).toEqual([
    { month: "2026-10", receivedCents: 100000, spentCents: 60000, keptCents: 40000, majorCents: 70000, isFinished: true },
    { month: "2026-11", receivedCents: 0, spentCents: 0, keptCents: 0, majorCents: 0, isFinished: false },
  ]);
  expect(overview.savedCents).toBe(-30000);
});

it("shows twelve months, and adds up savings and office costs over all of them", () => {
  const overview = buildOverview(
    [received("2024-01", 50), spent("2024-01", "office", 30, { officeCents: 3000 }), received("2026-11", 20, { officeCents: 2000 })],
    "2026-11", null
  )!;
  expect(overview.months).toHaveLength(12);
  expect(overview.months[0].month).toBe("2025-12");
  expect(overview.firstMonth).toBe("2024-01");
  expect(overview.savedCents).toBe(4000);
  expect(overview.office).toEqual({ spentCents: 3000, repaidCents: 2000 });
});

it("compares the last finished month with the six before it, counting a month without spending as zero", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08"];
  const overview = buildOverview([...groceries(months), spent("2026-08", "gifts", 40)], "2026-08", "2026-08")!;
  // February to July: 200 to 700.
  expect(overview.categories).toEqual([
    { category: "groceries", cents: 80000, usualCents: 45000 },
    { category: "gifts", cents: 4000, usualCents: 0 },
  ]);
  expect(overview.insights).toEqual([
    { kind: "category", category: "groceries", cents: 35000, usualCents: 45000 },
    { kind: "category", category: "gifts", cents: 4000, usualCents: 0 },
  ]);
});

it("is not changed by a month that is still being entered", () => {
  const rows = groceries(SPRING);
  const before = buildOverview(rows, "2026-05", "2026-04")!;
  const after = buildOverview([...rows, spent("2026-05", "groceries", 5, { unplannedCents: 500 })], "2026-05", "2026-04")!;
  expect(after.categories).toEqual(before.categories);
  expect(after.insights).toEqual(before.insights);
});

it("says nothing about what is usual with too few finished months", () => {
  const rows = SPRING.map((month) => spent(month, "groceries", 100, { unplannedCents: 1000 }));
  for (const finishedThrough of [null, "2026-02"]) {
    expect(buildOverview(rows, "2026-04", finishedThrough)).toMatchObject({ categories: [], insights: [] });
  }
  // Three are enough for a monthly median, but leave only two to compare the last one with.
  expect(buildOverview(rows, "2026-04", "2026-03")).toMatchObject({ categories: [], insights: [{ kind: "unplanned", cents: 1000 }] });
});

it("leaves costs the office pays back out of where to save, whatever their category", () => {
  const rows = [
    ...SPRING.map((month) => spent(month, "restaurants", 100)),
    spent("2026-04", "restaurants", 400, { isMajor: false, officeCents: 40000, unplannedCents: 40000 }),
  ];
  const overview = buildOverview(rows, "2026-04", "2026-04")!;
  expect(overview.categories).toEqual([{ category: "restaurants", cents: 50000, usualCents: 10000 }]);
  expect(overview.insights).toEqual([]);
});

it("ignores a difference too small to show and an entry dated in the future", () => {
  const rows = [...SPRING.map((month) => spent(month, "groceries", 100)), spent("2026-04", "groceries", 0.2), spent("2028-04", "gifts", 900)];
  const overview = buildOverview(rows, "2026-04", "2026-04")!;
  expect(overview.insights).toEqual([]);
  expect(overview.savedCents).toBe(-40020);
});

it("marks only the current month unfinished until the household says otherwise", () => {
  const unfinished = (finishedThrough: string | null) =>
    buildOverview(groceries(SPRING), "2026-04", finishedThrough)!.months.filter((m) => !m.isFinished).map((m) => m.month);
  expect(unfinished(null)).toEqual(["2026-04"]);
  expect(unfinished("2026-02")).toEqual(["2026-03", "2026-04"]);
  expect(unfinished("2024-02")).toEqual(SPRING);
});

it("lists at most five, largest first", () => {
  const more: MoneyCategory[] = ["car", "gifts", "home", "fees", "travel", "shopping"];
  const rows = [
    ...groceries(SPRING),
    spent("2026-04", "office", 900, { officeCents: 90000 }),
    ...more.map((category, i) => spent("2026-04", category, i + 1)),
  ];
  const { insights } = buildOverview(rows, "2026-04", "2026-04")!;
  expect(insights.map((i) => i.cents)).toEqual([20000, 600, 500, 400, 300]);
});

it.each([[[3, 1, 2], 2], [[1, 2, 4, 9], 3], [[0, 0, 5], 0]])("median of %j is %d", (values, expected) => {
  expect(median(values)).toBe(expected);
});

it.each([[0, 100], [100000, 100000], [450000, 600000], [620001, 800000], [999999, 1000000]])("an axis for %d ends at %d", (max, top) => {
  expect(axisTop(max)).toBe(top);
});
