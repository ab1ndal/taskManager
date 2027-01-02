"use client";

import { useState } from "react";

import { toast } from "@/components/toaster";
import { updateEntry } from "./actions";
import { parseAmount } from "./amount";
import { defaultClaim, INCOME_SOURCES, MONEY_CATEGORIES, type IncomeSource, type MoneyCategory } from "./categories";
import type { EntryInput } from "./entry-schema";
import { shortDay } from "./months";
import type { Card, Entry } from "./types";
import { columns, wideColumns } from "./ui";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function toInput(entry: Entry): EntryInput {
  const { date, amountCents, description, memberId, claim } = entry;
  const common = { date, amountCents, description, memberId, claim };
  return entry.kind === "expense"
    ? { ...common, kind: "expense", category: entry.category, cardId: entry.cardId, isUnplanned: entry.isUnplanned, isMajor: entry.isMajor }
    : { ...common, kind: "income", incomeSource: entry.incomeSource };
}

/** A saved entry as cells. Leaving a cell, or Enter, saves it; Escape puts the old value back. The date opens the rest. */
export function SavedRow({
  workspaceId, entry, cards, className, marks, onMore,
}: {
  workspaceId: string;
  entry: Entry;
  cards: readonly Card[];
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
  const cardName = entry.kind === "expense" ? cards.find((c) => c.id === entry.cardId)?.name : undefined;
  const quiet = "h-11 min-w-0 rounded-sm border border-transparent bg-transparent text-base sm:text-sm hover:border-current/30 focus:border-current/50";

  return (
    <li className={`${columns} ${entry.kind === "expense" ? wideColumns : ""} items-center border-b border-(--color-border) text-sm ${className}`}>
      <button type="button" aria-label={`More for ${entry.description}`} onClick={onMore} className={`${quiet} px-1 text-left whitespace-nowrap`}>{shortDay(entry.date)}</button>
      <Cell key={`a-${entry.amountCents}`} name={`Amount of ${entry.description}`} value={money(entry.amountCents)} className={`${quiet} w-full px-1 text-right font-semibold tabular-nums`}
        read={(text) => { const amountCents = parseAmount(text); return amountCents === null ? null : { amountCents }; }} save={save} />
      <select
        aria-label={`${entry.kind === "expense" ? "Category" : "Source"} of ${entry.description}`}
        className={`${quiet} w-full appearance-none truncate px-2`}
        value={kind}
        onChange={(e) => void save(entry.kind === "expense"
          ? { category: e.target.value as MoneyCategory, claim: defaultClaim(e.target.value as MoneyCategory) }
          : { incomeSource: e.target.value as IncomeSource, claim: e.target.value === "reimbursement" ? "office" : null })}
      >
        {(entry.kind === "expense" ? MONEY_CATEGORIES : INCOME_SOURCES).map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
      </select>
      <span className="flex min-w-0 items-center">
        <Cell key={`w-${entry.description}`} name={`Description, ${entry.description}`} value={entry.description} className={`${quiet} w-full truncate px-1`}
          read={(text) => (text.trim() ? { description: text.trim() } : null)} save={save} />
        {marks}
      </span>
      {entry.kind === "expense" && (
        <select aria-label={`Card of ${entry.description}`} className={`${quiet} w-full appearance-none truncate px-2 max-sm:hidden`} value={entry.cardId ?? ""} onChange={(e) => void save({ cardId: e.target.value || null })}>
          <option value="">No card</option>
          {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          {entry.cardId && !cardName && <option value={entry.cardId}>Old card</option>}
        </select>
      )}
      {cardName && <span className="col-start-3 col-end-5 truncate px-2 pb-2 text-xs sm:hidden">{cardName}</span>}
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
