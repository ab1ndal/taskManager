import type { Claim, IncomeSource, MoneyCategory } from "./categories";

type Common = {
  id: string;
  date: string;
  amountCents: number;
  description: string;
  claim: Claim | null;
  memberId: string | null;
  enteredById: string | null;
  enteredAt: string;
};
export type Expense = Common & {
  kind: "expense";
  category: MoneyCategory;
  cardId: string | null;
  isUnplanned: boolean;
  isMajor: boolean;
};
export type Income = Common & { kind: "income"; incomeSource: IncomeSource };
export type Entry = Expense | Income;

export type Card = { id: string; name: string };
export type Member = { id: string; name: string };
/** A past expense, for guessing categories, spotting duplicates, and the usual bills. */
export type PastExpense = { date: string; description: string; amountCents: number; category: MoneyCategory };

export type Mode = Entry["kind"];
