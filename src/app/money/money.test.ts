import { readFileSync } from "node:fs";
import { join } from "node:path";

import { formatCents, parseAmount } from "./amount";
import { claimAfter, INCOME_SOURCE_SLUGS, MONEY_CATEGORY_SLUGS } from "./categories";
import { addMonths, dayLabel, daysInMonth, isMonth, monthRange } from "./months";
import { readPasted } from "./pasted";
import { parseLine } from "./quick-line";
import { findDuplicate, guessCategory, guessIncomeSource, guessRepays } from "./suggest";
import { byDay, share, summarizeMonth } from "./summary";
import type { Entry, PastExpense } from "./types";

describe("slugs", () => {
  const sql = readFileSync(join(__dirname, "../../../supabase/migrations/039_money.sql"), "utf8");
  const listed = (name: string) =>
    [...(sql.match(new RegExp(`constraint ${name} check \\(\\w+ in \\(([^)]*)\\)`))?.[1] ?? "").matchAll(/'(\w+)'/g)].map((m) => m[1]);

  it("match the database", () => {
    expect(listed("money_entries_category").sort()).toEqual([...MONEY_CATEGORY_SLUGS].sort());
    expect(listed("money_card_rewards_category").sort()).toEqual([...MONEY_CATEGORY_SLUGS].sort());
    expect(listed("money_budgets_slot").sort()).toEqual([...MONEY_CATEGORY_SLUGS, "total"].sort());
    expect(listed("money_entries_income_source").sort()).toEqual([...INCOME_SOURCE_SLUGS].sort());
  });
});

describe("parseAmount", () => {
  it.each([
    ["6.07+5.51", 1158], ["=2*6.59", 1318], ["200.52/2", 10026], ["151.7-53.2+44.42", 14292],
    ["$1,234.50", 123450], ["1.005", 101], [".5", 50],
    ["1+", null], ["", null], ["0", null], ["5-9", null], ["1/0", null], ["1e5", null], ["abc", null], ["2000000", null],
  ])("%s is %s", (text, cents) => expect(parseAmount(text)).toBe(cents));

  it("formats with a real minus", () => {
    expect(formatCents(123450)).toBe("$1,234.50");
    expect(formatCents(-123450, { whole: true })).toBe("−$1,235");
  });
});

describe("months", () => {
  it("crosses years and leap days", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -2)).toBe("2026-11");
    expect(daysInMonth("2028-02")).toBe(29);
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2027-01-01" });
  });
  it("refuses what is not a month", () => {
    expect([undefined, "2026-13", "2026-1", "1999-01", "x"].map((m) => isMonth(m))).toEqual([false, false, false, false, false]);
  });
  it("names a day in full", () => {
    expect(dayLabel("2026-11-02")).toBe("Mon, Nov 2");
  });
});

describe("parseLine", () => {
  const read = (line: string) => parseLine(line, "2026-11", "2026-11-09");
  const row = (date: string, description: string, amountCents: number, isRefund = false) => ({ date, description, amountCents, isRefund });

  it.each([
    ["12 corner bakery 10.47", [row("2026-11-12", "corner bakery", 1047)]],
    ["corner bakery 10.47", [row("2026-11-09", "corner bakery", 1047)]],
    ["bakery 6.07+5.51", [row("2026-11-09", "bakery", 1158)]],
    ["bakery 6.07 + 5.51", [row("2026-11-09", "bakery", 1158)]],
    ["3 bakery 6.07 + cafe 5.51", [row("2026-11-03", "bakery", 607), row("2026-11-03", "cafe", 551)]],
    ["pencils + chocolates 82.50", [row("2026-11-09", "pencils + chocolates", 8250)]],
    ["99 Ranch 20", [row("2026-11-09", "99 Ranch", 2000)]],
    ["5 99 Ranch 20", [row("2026-11-05", "99 Ranch", 2000)]],
    ["Route 66 - 12.50", [row("2026-11-09", "Route 66 -", 1250)]],
    ["10/31 parking $1,018.00", [row("2026-10-31", "parking", 101800)]],
    ["5 shoes returned -20", [row("2026-11-05", "shoes returned", 2000, true)]],
    ["Café 4", [row("2026-11-09", "Café", 400)]],
  ])("reads %s", (line, rows) => expect(read(line)).toEqual({ ok: true, rows }));

  it("takes the nearest year for a neighbouring month", () => {
    expect(parseLine("12/30 tea 4", "2027-01", "2027-01-01")).toMatchObject({ rows: [{ date: "2026-12-30" }] });
    expect(parseLine("1/2 tea 4", "2026-12", "2026-12-01")).toMatchObject({ rows: [{ date: "2027-01-02" }] });
  });

  it.each(["bakery", "12", "10.47", "", "11/31 tea 4", "13/2 tea 4", "tea 0", "bakery 6 + cafe"])(
    "explains %j instead of dropping it",
    (line) => expect(read(line)).toEqual({ ok: false, error: expect.stringMatching(/\.$/) })
  );
});

const past = (date: string, description: string, amountCents: number, category: PastExpense["category"]): PastExpense => ({ date, description, amountCents, category });

describe("suggestions", () => {
  const history = [
    past("2026-07-03", "Streaming", 1500, "subscriptions"), past("2026-08-03", "Streaming", 1500, "subscriptions"),
    past("2026-09-03", "Streaming", 1700, "subscriptions"), past("2026-10-03", "Coffee Roasters", 500, "restaurants"),
    past("2026-10-09", "Coffee Roasters", 600, "groceries"), past("2026-09-09", "Coffee", 600, "restaurants"),
  ];
  it("prefers the newest identical description, then shared words, then nothing", () => {
    expect(guessCategory("coffee  ROASTERS", history)).toBe("groceries");
    expect(guessCategory("Airport coffee", history)).toBe("restaurants");
    expect(guessCategory("Umbrella", history)).toBeNull();
  });
  it("guesses where money came from", () => {
    expect(["Salary", "Office reimbursement", "Shoe refund", "Gift"].map(guessIncomeSource)).toEqual(["salary", "reimbursement", "refund", "other"]);
  });
  it("knows PayPro pays back medical costs, and takes any other repayment as the office's", () => {
    expect(["AJ Paypro", "PayPro (AB)", "pay pro payroll"].map(guessIncomeSource)).toEqual(["reimbursement", "reimbursement", "reimbursement"]);
    expect(["AJ Paypro", "Medical claim", "Office reimbursement"].map(guessRepays)).toEqual(["medical", "medical", "office"]);
  });
  it("asks when the words point to several things, and knows food words without any history", () => {
    const mixed = [past("2026-09-01", "Plaza gift", 100, "gifts"), past("2026-09-02", "Plaza parking", 100, "car")];
    expect(guessCategory("Plaza", mixed)).toBeNull();
    expect(guessCategory("Blue Door Cafe", [])).toBe("restaurants");
  });
  it("points at a possible duplicate", () => {
    expect(findDuplicate({ date: "2026-10-03", amountCents: 500 }, history)).toBe("Coffee Roasters");
    expect(findDuplicate({ date: "2026-10-04", amountCents: 500 }, history)).toBeNull();
  });
});

it("keeps big one-offs out of the month and office costs in it", () => {
  const base = { id: "x", date: "2026-11-02", description: "x", memberId: null, enteredById: null, enteredAt: "", claim: null };
  const expense = { ...base, kind: "expense" as const, category: "other" as const, cardId: null, isUnplanned: false, isMajor: false };
  const entries: Entry[] = [
    { ...expense, amountCents: 1000 },
    { ...expense, amountCents: 300, claim: "office" },
    { ...expense, amountCents: 200, isUnplanned: true },
    { ...expense, amountCents: 90000, isMajor: true },
    { ...base, kind: "income", incomeSource: "salary", amountCents: 5000 },
    { ...base, kind: "income", incomeSource: "reimbursement", claim: "office", amountCents: 100 },
  ];
  expect(summarizeMonth(entries)).toEqual({
    spentCents: 1500, receivedCents: 5100, keptCents: 3600, majorCents: 90000, unplannedCents: 200,
    office: { spentCents: 300, repaidCents: 100 }, medical: { spentCents: 0, repaidCents: 0 },
  });
});

describe("readPasted", () => {
  const read = (text: string) => readPasted(text, "2026-11", "2026-11-01");
  it("reads rows copied from the old sheet, in either column order", () => {
    expect(read("11/3/2026\t$6.07\tRestaurants\tCorner bakery\n2026-11-04\tTaxi home\t=5+6\t")).toEqual({
      rows: [
        { date: "2026-11-03", description: "Corner bakery", amountCents: 607, isRefund: false, category: "restaurants" },
        { date: "2026-11-04", description: "Taxi home", amountCents: 1100, isRefund: false, category: null },
      ],
      failed: [],
    });
  });
  it("keeps a row that only names its category, and returns what it cannot read", () => {
    expect(read("11/1/2026\t2400\tRent\nDate\tAmount\tWhat")).toMatchObject({
      rows: [{ description: "Rent", category: "rent", amountCents: 240000 }],
      failed: [{ text: "Date Amount What" }],
    });
  });
});

it("gives shares like the old sheet, and none of nothing", () => {
  expect([share(2500, 10000), share(-500, 1000), share(100, 0), share(1, 1000), share(0, 1000)]).toEqual(["25%", "-50%", "", "<1%", "0%"]);
});

it("groups by day, skips days without entries, and loses no row", () => {
  const rows = ["2026-11-01", "2026-11-02", "2026-11-02", "2026-11-30"].map((date, id) => ({ date, id }));
  const days = byDay(rows);
  expect(days.map((d) => [d.date, d.rows.length])).toEqual([["2026-11-01", 1], ["2026-11-02", 2], ["2026-11-30", 1]]);
  expect(days.flatMap((d) => d.rows)).toEqual(rows);
});

it("keeps a claim set by hand when the category changes, and moves one that came with it", () => {
  expect(claimAfter({ category: "transit", claim: "office" }, "car")).toBe("office");
  expect(claimAfter({ category: "medical", claim: null }, "car")).toBeNull();
  expect(claimAfter({ category: "medical", claim: "medical" }, "groceries")).toBeNull();
  expect(claimAfter({ category: "other", claim: null }, "medical")).toBe("medical");
});
