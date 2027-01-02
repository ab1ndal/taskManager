import { defaultClaim, type Claim, type IncomeSource, type MoneyCategory } from "./categories";
import type { EntryInput } from "./entry-schema";
import type { ParsedRow } from "./quick-line";
import { guessCategory, guessIncomeSource } from "./suggest";
import type { PastExpense } from "./types";

export type Draft = {
  index: number;
  date: string;
  description: string;
  amountCents: number;
  /** On a card statement a refund lowers the total. It is saved as money in. */
  isRefund: boolean;
  category: MoneyCategory | null;
  incomeSource: IncomeSource | null;
  claim: Claim | null;
  isUnplanned: boolean;
  isMajor: boolean;
};
export type FailedLine = { index: number; text: string; error: string };

/** One sitting of entry. It is kept on the device until saved, so closing the app loses nothing. */
export type Session = {
  batchId: string;
  nextIndex: number;
  cardId: string;
  memberId: string;
  line: string;
  statementTotal: string;
  drafts: Draft[];
  failed: FailedLine[];
};
export type Mode = "expense" | "income";

const storageKey = (workspaceId: string, mode: Mode) => `money-drafts:${workspaceId}:${mode}`;

export function newSession(memberId: string, cardId = ""): Session {
  return { batchId: crypto.randomUUID(), nextIndex: 0, cardId, memberId, line: "", statementTotal: "", drafts: [], failed: [] };
}

export function loadSession(workspaceId: string, mode: Mode, memberId: string): Session {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey(workspaceId, mode)) ?? "null") as Session | null;
    if (stored && Array.isArray(stored.drafts) && Array.isArray(stored.failed)) return stored;
  } catch (error) {
    console.error("money: stored drafts could not be read", error);
  }
  return newSession(memberId);
}

/** False when the device refuses to store, so the dialog can warn before it is closed. */
export function storeSession(workspaceId: string, mode: Mode, session: Session): boolean {
  try {
    localStorage.setItem(storageKey(workspaceId, mode), JSON.stringify(session));
    return true;
  } catch (error) {
    console.error("money: drafts could not be stored", error);
    return false;
  }
}

export function toDraft(row: ParsedRow, index: number, mode: Mode, past: readonly PastExpense[]): Draft {
  const isIncome = mode === "income" || row.isRefund;
  const category = isIncome ? null : guessCategory(row.description, past);
  const incomeSource = !isIncome ? null : row.isRefund ? "refund" : guessIncomeSource(row.description);
  return {
    ...row,
    index,
    category,
    incomeSource,
    claim: category ? defaultClaim(category) : incomeSource === "reimbursement" ? "office" : null,
    isUnplanned: false,
    isMajor: false,
  };
}

/** Null while a draft still needs a category. */
export function toEntry(draft: Draft, memberId: string, cardId: string): EntryInput | null {
  const common = {
    date: draft.date,
    description: draft.description,
    amountCents: draft.amountCents,
    memberId: memberId || null,
    claim: draft.claim,
  };
  if (draft.incomeSource) return { ...common, kind: "income", incomeSource: draft.incomeSource };
  if (!draft.category) return null;
  return {
    ...common,
    kind: "expense",
    category: draft.category,
    cardId: cardId || null,
    isUnplanned: draft.isUnplanned,
    isMajor: draft.isMajor,
  };
}

/** The line that would produce this draft, for putting it back in the field to correct. */
export function toLine(draft: Draft): string {
  const amount = (draft.amountCents / 100).toFixed(2);
  return `${Number(draft.date.slice(5, 7))}/${Number(draft.date.slice(8))} ${draft.description} ${draft.isRefund ? "-" : ""}${amount}`;
}
