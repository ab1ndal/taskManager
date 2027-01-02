"use client";

import { useRef, useState } from "react";

import { toast } from "@/components/toaster";
import { addCard } from "./actions";
import { formatCents, parseAmount } from "./amount";
import { categoryLabel, defaultClaim, incomeSourceLabel, MONEY_CATEGORIES, type IncomeSource, type MoneyCategory } from "./categories";
import type { EntryInput } from "./entry-schema";
import { dayIn, daysInMonth, shortDay } from "./months";
import { answer, discard, enqueue, retryAll, useOutbox, type NewRow, type Waiting } from "./outbox";
import { readPasted, type PastedRow } from "./pasted";
import { parseLine } from "./quick-line";
import { findDuplicate, guessCategory, guessIncomeSource } from "./suggest";
import type { Card, Entry, Member, Mode, PastExpense } from "./types";
import { columns, field, label, quietButton, wideColumns } from "./ui";

const ADD_CARD = "add";
/** The card this person last entered here, so coming back halfway through a statement carries on with it. */
function lastCard(entries: readonly Entry[], me: string): string {
  const mine = entries.filter((e) => e.kind === "expense" && e.enteredById === me);
  const last = mine.sort((a, b) => b.enteredAt.localeCompare(a.enteredAt))[0];
  return (last?.kind === "expense" && last.cardId) || "";
}

const isDay = (text: string) => /^\d{1,2}(\/\d{1,2})?$/.test(text);

/**
 * The sheet's always-ready row: day, amount, description. Enter saves in the background and starts the next one.
 * The category comes from what the household bought before, and is asked for only when that says too little.
 */
export function EntryRow({
  workspaceId, mode, month, today, me, past, entries, cards, members,
}: {
  workspaceId: string;
  mode: Mode;
  month: string;
  today: string;
  me: string;
  past: readonly PastExpense[];
  entries: readonly Entry[];
  cards: readonly Card[];
  members: readonly Member[];
}) {
  const isExpense = mode === "expense";
  const [day, setDay] = useState(today.startsWith(month) ? String(Number(today.slice(8))) : "1");
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [cardId, setCardId] = useState(() => lastCard(entries, me));
  const [memberId, setMemberId] = useState(me);
  const [newCard, setNewCard] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const dayRef = useRef<HTMLInputElement>(null);
  const whatRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const waiting = useOutbox(workspaceId, mode);

  const toRow = (row: PastedRow): NewRow => {
    const common = { date: row.date, description: row.description, amountCents: row.amountCents };
    if (!isExpense || row.isRefund) {
      const incomeSource = row.isRefund ? "refund" : guessIncomeSource(row.description);
      return { state: "sending", entry: { ...common, kind: "income", memberId: isExpense ? null : memberId || null, incomeSource, claim: incomeSource === "reimbursement" ? "office" : null } };
    }
    const category = row.category ?? guessCategory(row.description, past);
    return {
      state: category ? "sending" : "ask",
      entry: { ...common, kind: "expense", memberId: null, category: category ?? "other", claim: category ? defaultClaim(category) : null, cardId: cardId || null, isUnplanned: false, isMajor: false },
    };
  };

  /** A possible duplicate is added and pointed out, never skipped: two equal coffees are both real. */
  const addRows = (rows: PastedRow[], unread: NewRow[] = []) => {
    const known = [...entries, ...past, ...waiting.flatMap((w) => (w.state === "unread" ? [] : [w.entry]))];
    const twins = rows.filter((r) => !r.isRefund && findDuplicate(r, known));
    const added = rows.length === 1 ? `Added ${rows[0].description}, ${shortDay(rows[0].date)}, ${formatCents(rows[0].amountCents)}.` : `Added ${rows.length}.`;
    setNote(twins.length ? `${added} Check ${twins.map((t) => t.description).join(", ")}: same day and amount as another entry.` : added);
    enqueue(workspaceId, mode, [...rows.map(toRow), ...unread]);
  };

  const fail = (message: string, ref: React.RefObject<HTMLInputElement | null>) => {
    setProblem(message);
    ref.current?.focus();
  };

  const submit = () => {
    setProblem(null);
    if (!what.trim()) return whatRef.current?.focus();
    if (!isDay(day.trim())) return fail("Enter the day as 12, or 11/3 for another month.", dayRef);
    // A whole line typed or dictated into the description also works, so an empty amount is not yet a mistake.
    if (!amount.trim() && parseAmount(/(\S+)\s*$/.exec(what)![1]) === null) return amountRef.current?.focus();
    if (amount.trim() && parseAmount(amount.replace(/^\s*-/, "")) === null) return fail("That amount does not work out. Check it.", amountRef);
    if (!day.includes("/") && (Number(day) < 1 || Number(day) > daysInMonth(month))) return fail("That date does not exist.", dayRef);
    const parsed = parseLine(`${day.trim()} ${what} ${amount}`.trim(), month, dayIn(month, 1));
    if (!parsed.ok) return fail(parsed.error, parsed.error.startsWith("That date") ? dayRef : whatRef);
    addRows(parsed.rows.map((row) => ({ ...row, category: null })));
    setWhat("");
    setAmount("");
    dayRef.current?.focus();
    dayRef.current?.select();
  };

  const paste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData("text");
    if (!/[\n\t]/.test(text.trim())) return;
    e.preventDefault();
    setProblem(null);
    const { rows, failed } = readPasted(text, month, dayIn(month, 1));
    addRows(rows, failed.map((line) => ({ state: "unread", ...line })));
  };

  const grid = `${columns} ${isExpense ? wideColumns : ""}`;
  const guessed = isExpense ? guessCategory(what, past) : guessIncomeSource(what);
  const guess = !what.trim() ? "Automatic" : !guessed ? "Will ask" : isExpense ? categoryLabel(guessed as MoneyCategory) : incomeSourceLabel(guessed as IncomeSource);
  const asked = waiting.find((w) => w.state === "ask");
  const failed = waiting.filter((w) => w.state === "failed");
  const unread = waiting.filter((w) => w.state === "unread");
  const danger = "mt-2 rounded-sm bg-(--color-danger-surface) px-2 text-sm text-(--color-danger-text)";
  const link = "min-h-11 shrink-0 px-2 font-semibold underline";

  return (
    <div className="pb-2">
      {/* The cells carry their own names for screen readers. */}
      <div aria-hidden className={`${grid} pt-2 pb-1 text-xs font-semibold text-(--color-text-secondary)`}>
        <span className="px-1">Date</span><span className="px-1 text-right">Amount</span>
        <span className="px-2">{isExpense ? "Category" : "Source"}</span><span className="px-1">Description</span>
        {isExpense && <span className="px-2 max-sm:hidden">Card</span>}
      </div>
      <div
        role="group" aria-label={isExpense ? "New expense" : "New money in"} onPaste={paste}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          submit();
        }}
        className={`${grid} items-center gap-y-1`}
      >
        {/* A press would place the caret and drop the selection, and "12" would become "112". */}
        <input ref={dayRef} aria-label="Day" className={`${field} px-1!`} value={day} onChange={(e) => setDay(e.target.value)} onFocus={(e) => e.target.select()} onMouseDown={(e) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.select(); }} autoComplete="off" enterKeyHint="next" />
        <input ref={amountRef} aria-label="Amount" placeholder="24.50" className={`${field} px-1! text-right tabular-nums`} value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" enterKeyHint="next" />
        {/* Shown, not asked: it follows the description. */}
        <span className="truncate px-2 text-base text-(--color-text-secondary) sm:text-sm">{guess}</span>
        <input ref={whatRef} aria-label="Description" placeholder={isExpense ? "Saffron" : "Salary"} className={`${field} px-1!`} value={what} onChange={(e) => setWhat(e.target.value)} maxLength={220} autoComplete="off" enterKeyHint="done" />
        {/* Set once for a whole statement. On a phone it takes the line below. */}
        {isExpense && (
          <select
            aria-label="Card" className={`${field} px-2! max-sm:col-span-3`} value={newCard === null ? cardId : ADD_CARD}
            onChange={(e) => {
              setNewCard(e.target.value === ADD_CARD ? "" : null);
              if (e.target.value !== ADD_CARD) setCardId(e.target.value);
            }}
          >
            <option value="">No card</option>
            {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value={ADD_CARD}>Add a card…</option>
          </select>
        )}
      </div>

      {/* Expenses are pooled, so only money in has a person. */}
      {!isExpense && (
        <select aria-label="Received by" className={`${field} mt-1 w-auto!`} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      )}

      {newCard !== null && (
        <form
          className="mt-2 flex items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const result = await addCard({ workspaceId, name: newCard }).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
            if (!result.ok) return toast(result.error.replace(/^Invalid input: /, ""), "error");
            setCardId(result.id);
            setNewCard(null);
            whatRef.current?.focus();
          }}
        >
          <label className={`${label} flex-1`}>Card nickname, never its number
            <input className={field} autoFocus value={newCard} onChange={(e) => setNewCard(e.target.value)} maxLength={60} autoComplete="off" />
          </label>
          <button className={quietButton} disabled={!newCard.trim()}>Add card</button>
        </form>
      )}

      {problem && <p role="alert" className="pt-2 text-sm text-(--color-danger-text)">{problem}</p>}
      <p aria-live="polite" className={note && !problem ? "pt-2 text-sm text-(--color-text-secondary)" : "sr-only"}>{problem ? "" : note}</p>

      {asked?.state === "ask" && <Ask row={asked} entry={asked.entry} more={waiting.filter((w) => w.state === "ask").length - 1} />}

      {unread.map((w) => (
        <p key={w.batchId} className={`${danger} flex items-center gap-1`}>
          <span className="min-w-0 flex-1 break-words"><strong>{w.text}</strong> {w.error}</span>
          <button
            type="button" className={`${link} disabled:opacity-50`} disabled={what.trim() !== ""}
            onClick={() => {
              const dated = /^(\d{1,2}\/\d{1,2})(?:\/\d{2,4})?\s+(.*)$/.exec(w.text);
              if (dated) setDay(dated[1]);
              setWhat(dated ? dated[2] : w.text);
              discard(w.batchId);
              whatRef.current?.focus();
            }}
          >Fix</button>
          <button type="button" className={link} aria-label={`Discard ${w.text}`} onClick={() => discard(w.batchId)}>Discard</button>
        </p>
      ))}
      {failed.length > 0 && (
        <div role="alert" className={danger}>
          <p className="flex items-center justify-between gap-2">{failed.length} not saved yet. Kept on this device.
            <button type="button" className={link} onClick={retryAll}>Try again</button>
          </p>
          {failed.map((w) => (
            <p key={w.batchId} className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{shortDay(w.entry.date)} {w.entry.description} {formatCents(w.entry.amountCents)}. {w.error}</span>
              <button type="button" className={link} aria-label={`Discard ${w.entry.description}`} onClick={() => discard(w.batchId)}>Discard</button>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** One tap answers. The same place is not asked about again. */
function Ask({ row, entry, more }: { row: Waiting; entry: EntryInput; more: number }) {
  const pick = (category: MoneyCategory) => {
    if (entry.kind === "expense") answer(row, { ...entry, category, claim: defaultClaim(category) });
  };
  return (
    <section aria-label={`What is ${entry.description}?`} className="mt-2 rounded-sm border border-(--color-border) bg-(--color-surface) p-3">
      <p className="text-sm"><strong>What is {entry.description}?</strong> {shortDay(entry.date)}, {formatCents(entry.amountCents)}{more > 0 && `. ${more} more to answer`}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        {MONEY_CATEGORIES.map((c) => (
          <button key={c.slug} type="button" onClick={() => pick(c.slug)} className="min-h-11 rounded-full border border-(--color-border) px-3 text-sm hover:border-(--color-accent)">{c.label}</button>
        ))}
        <button type="button" onClick={() => discard(row.batchId)} className={quietButton} aria-label={`Discard ${entry.description}`}>Discard</button>
      </div>
    </section>
  );
}
