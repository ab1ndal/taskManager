"use client";

import { MoreHorizontal } from "lucide-react";
import { useState } from "react";

import { ICON_SECONDARY, ICON_STROKE } from "@/components/icon";
import { toast } from "@/components/toaster";
import { updateEntry } from "./actions";
import { parseAmount } from "./amount";
import { defaultClaim, INCOME_SOURCES, MONEY_CATEGORIES, type IncomeSource, type MoneyCategory } from "./categories";
import type { EntryInput } from "./entry-schema";
import { shortDay } from "./months";
import type { Entry } from "./types";
import { iconButton } from "./ui";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function toInput(entry: Entry): EntryInput {
  const { date, amountCents, description, memberId, claim } = entry;
  const common = { date, amountCents, description, memberId, claim };
  return entry.kind === "expense"
    ? { ...common, kind: "expense", category: entry.category, cardId: entry.cardId, isUnplanned: entry.isUnplanned, isMajor: entry.isMajor }
    : { ...common, kind: "income", incomeSource: entry.incomeSource };
}

/** A saved entry as cells. Leaving a cell, or Enter, saves it; Escape puts the old value back. */
export function SavedRow({
  workspaceId, entry, className, marks, onMore,
}: {
  workspaceId: string;
  entry: Entry;
  className: string;
  marks: React.ReactNode;
  onMore: () => void;
}) {
  const save = async (change: Partial<EntryInput>): Promise<boolean> => {
    const result = await updateEntry({ workspaceId, entryId: entry.id, entry: { ...toInput(entry), ...change } as EntryInput })
      .catch(() => ({ ok: false as const, error: "No connection. The change was not saved." }));
    if (!result.ok) toast(result.error.replace(/^Invalid input: /, ""), "error");
    return result.ok;
  };
  const kind = entry.kind === "expense" ? entry.category : entry.incomeSource;
  const quiet = "h-11 min-w-0 rounded-sm border border-transparent bg-transparent text-base sm:text-sm hover:border-current/30 focus:border-current/50";

  return (
    <li className={`grid grid-cols-[3.25rem_minmax(0,1fr)_5.5rem_2.75rem] items-center gap-x-1 border-b border-(--color-border) text-sm sm:grid-cols-[3.5rem_minmax(0,1fr)_11rem_6.5rem_2.75rem] ${className}`}>
      <span className="pl-1">{shortDay(entry.date)}</span>
      <Cell key={`w-${entry.description}`} name={`What, ${entry.description}`} value={entry.description} className={`${quiet} w-full px-1`}
        read={(text) => (text.trim() ? { description: text.trim() } : null)} save={save} />
      <span className="flex min-w-0 items-center max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-2">
        <select
          aria-label={`${entry.kind === "expense" ? "Category" : "Source"} of ${entry.description}`}
          className={`${quiet} field-sizing-content shrink`}
          value={kind}
          onChange={(e) => void save(entry.kind === "expense"
            ? { category: e.target.value as MoneyCategory, claim: defaultClaim(e.target.value as MoneyCategory) }
            : { incomeSource: e.target.value as IncomeSource, claim: e.target.value === "reimbursement" ? "office" : null })}
        >
          {(entry.kind === "expense" ? MONEY_CATEGORIES : INCOME_SOURCES).map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
        </select>
        {marks}
      </span>
      <Cell key={`a-${entry.amountCents}`} name={`Amount of ${entry.description}`} value={money(entry.amountCents)} className={`${quiet} w-full px-1 text-right font-semibold tabular-nums max-sm:col-start-3 max-sm:row-start-1`}
        read={(text) => { const amountCents = parseAmount(text); return amountCents === null ? null : { amountCents }; }} save={save} />
      <button type="button" aria-label={`More for ${entry.description}`} onClick={onMore} className={`${iconButton} text-current max-sm:col-start-4 max-sm:row-start-1`}>
        <MoreHorizontal size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden />
      </button>
    </li>
  );
}

function Cell({
  name, value, className, read, save,
}: {
  name: string;
  value: string;
  className: string;
  read: (text: string) => Partial<EntryInput> | null;
  save: (change: Partial<EntryInput>) => Promise<boolean>;
}) {
  const [text, setText] = useState(value);
  const commit = async () => {
    if (text === value) return;
    const change = read(text);
    if (!change) {
      toast("That does not work here. The old value is back.", "error");
      return setText(value);
    }
    // A failed save keeps what was typed, so it can be tried again.
    await save(change);
  };
  return (
    <input
      aria-label={name} className={className} value={text} autoComplete="off"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setText(value);
      }}
    />
  );
}
