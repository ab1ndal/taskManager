"use client";

import { Briefcase, MoreHorizontal, PiggyBank, Stethoscope, Zap } from "lucide-react";
import { useState } from "react";

import { ICON_SECONDARY, ICON_STROKE } from "@/components/icon";
import { toast } from "@/components/toaster";
import { updateEntry } from "./actions";
import { parseAmount } from "./amount";
import { claimAfter, MONEY_CATEGORIES, type MoneyCategory } from "./categories";
import { CategoryIcon } from "./category-look";
import type { EntryInput } from "./entry-schema";
import { weekDay } from "./months";
import type { Card, Entry, Expense } from "./types";
import { columns, iconButton } from "./ui";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function toInput({ date, amountCents, description, memberId, claim, category, cardId, isUnplanned, isMajor }: Expense): EntryInput {
  return { kind: "expense", date, amountCents, description, memberId, claim, category, cardId, isUnplanned, isMajor };
}

/** An entry as one thing to tap. For phones, and for money in, where there is no room for cells. */
export function EntryButton({ entry, detail, onOpen }: { entry: Entry; detail: string; onOpen: () => void }) {
  return (
    <button
      type="button" onClick={onOpen} aria-label={[`Edit ${entry.description}`, money(entry.amountCents), detail, ...marksOf(entry).map((m) => m.name)].join(", ")}
      className={`flex min-h-14 w-full items-center gap-3 border-b border-(--color-border) px-2 py-2 text-left transition-colors duration-150 hover:bg-(--color-surface-sunken) active:bg-(--color-surface-sunken)`}
    >
      <CategoryIcon of={entry} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base sm:text-sm">{entry.description}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-(--color-text-secondary)"><span className="truncate">{detail}</span><Marks entry={entry} /></span>
      </span>
      <span className="text-base font-semibold tabular-nums sm:text-sm">{money(entry.amountCents)}</span>
    </button>
  );
}

/** A saved expense as cells. Leaving a cell, or Enter, saves it; Escape puts the old value back. */
export function SavedRow({
  workspaceId, entry, cards, startsDay, onMore,
}: {
  workspaceId: string;
  entry: Expense;
  cards: readonly Card[];
  /** The day's first row shows the date; the rows under it belong to the same day. */
  startsDay: boolean;
  onMore: () => void;
}) {
  const save = async (change: Partial<EntryInput>): Promise<boolean> => {
    const result = await updateEntry({ workspaceId, entryId: entry.id, entry: { ...toInput(entry), ...change } as EntryInput })
      .catch(() => ({ ok: false as const, error: "No connection. The change was not saved." }));
    if (!result.ok) toast(result.error.replace(/^Invalid input: /, ""), "error");
    return result.ok;
  };
  const cell = "h-11 min-w-0 rounded-sm border border-transparent bg-transparent text-sm transition-colors duration-150 hover:border-current/30 focus:border-current/50";

  return (
    <div className={`${columns} border-t text-sm hover:bg-(--color-surface-sunken) ${startsDay ? "border-(--color-border)" : "border-transparent"}`}>
      <span className="pl-2 tabular-nums"><span className={startsDay ? "font-semibold" : "sr-only"}>{weekDay(entry.date)}</span></span>
      <Cell key={`a-${entry.amountCents}`} name={`Amount of ${entry.description}`} value={money(entry.amountCents)} className={`${cell} w-full px-2 text-right font-semibold tabular-nums`}
        read={(text) => { const amountCents = parseAmount(text); return amountCents === null ? null : { amountCents }; }} save={save} />
      <span className="flex min-w-0 items-center pl-2">
        <CategoryIcon of={entry} size={28} />
        <select
          aria-label={`Category of ${entry.description}`} className={`${cell} w-full cursor-pointer appearance-none truncate px-2`} value={entry.category}
          onChange={(e) => void save({ category: e.target.value as MoneyCategory, claim: claimAfter(entry, e.target.value as MoneyCategory) })}
        >
          {MONEY_CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
        </select>
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-1">
        <Cell key={`w-${entry.description}`} name={`Description, ${entry.description}`} value={entry.description} className={`${cell} flex-1 basis-24 truncate px-2`}
          read={(text) => (text.trim() ? { description: text.trim() } : null)} save={save} />
        <Marks entry={entry} />
      </span>
      <select aria-label={`Card of ${entry.description}`} className={`${cell} w-full cursor-pointer appearance-none truncate px-2`} value={entry.cardId ?? ""} onChange={(e) => void save({ cardId: e.target.value || null })}>
        <option value="">No card</option>
        {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        {entry.cardId && !cards.some((c) => c.id === entry.cardId) && <option value={entry.cardId}>Old card</option>}
      </select>
      <button type="button" aria-label={`More for ${entry.description}`} onClick={onMore} className={iconButton}>
        <MoreHorizontal size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden />
      </button>
    </div>
  );
}

const CLAIM = { office: { name: "Claim: office", Icon: Briefcase }, medical: { name: "Claim: medical", Icon: Stethoscope } } as const;
const CLAIM_TONE = "bg-(--color-kind-work-surface) text-(--color-kind-work-text)";

/** What sets a row apart. One colour per kind of mark, and the word always beside it. */
function marksOf(entry: Entry) {
  if (entry.kind === "income") return [];
  return [
    entry.claim && { ...CLAIM[entry.claim], tone: CLAIM_TONE },
    entry.isUnplanned && { name: "Unplanned", Icon: Zap, tone: "bg-(--color-warning-surface) text-(--color-warning-text)" },
    entry.isMajor && { name: "From savings", Icon: PiggyBank, tone: "bg-(--color-accent-subtle) text-(--color-accent-text)" },
  ].filter((m) => !!m);
}

function Marks({ entry }: { entry: Entry }) {
  return marksOf(entry).map(({ name, Icon, tone }) => (
    <span key={name} className={`inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap ${tone}`}>
      <Icon size={14} strokeWidth={ICON_STROKE} aria-hidden /> {name}
    </span>
  ));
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
