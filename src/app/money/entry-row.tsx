"use client";

import { CalendarDays, CornerDownLeft } from "lucide-react";
import { useRef, useState } from "react";

import { ICON_STROKE } from "@/components/icon";
import { toast } from "@/components/toaster";
import { addCard } from "./actions";
import { formatCents, parseAmount } from "./amount";
import { categoryLabel, defaultClaim, incomeSourceLabel, MONEY_CATEGORIES, type IncomeSource, type MoneyCategory } from "./categories";
import { CategoryIcon } from "./category-look";
import type { EntryInput } from "./entry-schema";
import { addMonths, dayIn, daysInMonth, shortDay } from "./months";
import { answer, discard, enqueue, retryAll, useOutbox, type NewRow, type Waiting } from "./outbox";
import { readPasted, type PastedRow } from "./pasted";
import { parseLine } from "./quick-line";
import { findDuplicate, guessCategory, guessIncomeSource, guessRepays } from "./suggest";
import type { Card, Entry, Member, Mode, PastExpense } from "./types";
import { field, label, primaryButton, quietButton } from "./ui";

const ADD_CARD = "add";
/** The card this person last entered here, so coming back halfway through a statement carries on with it. */
function lastCard(entries: readonly Entry[], me: string): string {
  const mine = entries.filter((e) => e.kind === "expense" && e.enteredById === me);
  const last = mine.sort((a, b) => b.enteredAt.localeCompare(a.enteredAt))[0];
  return (last?.kind === "expense" && last.cardId) || "";
}

const isDay = (text: string) => /^\d{1,2}(\/\d{1,2})?$/.test(text);

/**
 * The one place to add: day, amount, description. Enter saves in the background and starts the next one.
 * The category comes from what the household bought before, and is asked for only when that says too little.
 */
export function EntryRow({
  workspaceId, mode, onMode, month, today, me, past, entries, cards, members,
}: {
  workspaceId: string;
  mode: Mode;
  onMode: (mode: Mode) => void;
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
  const [twins, setTwins] = useState<string[]>([]);
  const dayRef = useRef<HTMLInputElement>(null);
  const whatRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const waiting = useOutbox(workspaceId);

  const toRow = (row: PastedRow): NewRow => {
    const common = { date: row.date, description: row.description, amountCents: row.amountCents };
    if (!isExpense || row.isRefund) {
      const incomeSource = row.isRefund ? "refund" : guessIncomeSource(row.description);
      return { state: "sending", entry: { ...common, kind: "income", memberId: isExpense ? null : memberId || null, incomeSource, claim: incomeSource === "reimbursement" ? guessRepays(row.description) : null } };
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
    const found = rows.flatMap((r, i) => {
      const twin = r.isRefund ? null : findDuplicate(r, [...known, ...rows.slice(0, i).filter((other) => !other.isRefund)]);
      return twin ? [`${r.description}, ${shortDay(r.date)}, ${formatCents(r.amountCents)} has the same day and amount as ${twin}.`] : [];
    });
    setTwins((shown) => [...shown, ...found]);
    const next = rows.map(toRow);
    // A row that waits for its category is not added yet, and the question below says so.
    const sent = rows.filter((_, i) => next[i].state === "sending");
    setNote(sent.length === 0 ? "" : sent.length === 1 ? `Added ${sent[0].description}, ${shortDay(sent[0].date)}, ${formatCents(sent[0].amountCents)}.` : `Added ${sent.length}.`);
    enqueue(workspaceId, mode, [...next, ...unread]);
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

  const guessed = isExpense ? guessCategory(what, past) : guessIncomeSource(what);
  const guess = !guessed ? "Will ask you" : isExpense ? categoryLabel(guessed as MoneyCategory) : guessed === "reimbursement" ? `${categoryLabel(guessRepays(what))} repayment` : incomeSourceLabel(guessed as IncomeSource);
  const asked = waiting.find((w) => w.state === "ask");
  const failed = waiting.filter((w) => w.state === "failed");
  const unread = waiting.filter((w) => w.state === "unread");
  const sending = waiting.filter((w) => w.state === "sending").length;
  // "Added" only once the server has it.
  const status = problem ? "" : sending > 0 ? `Saving ${sending}…` : failed.length > 0 ? "" : note;
  const danger = "mt-2 rounded-sm bg-(--color-danger-surface) px-2 text-sm text-(--color-danger-text)";
  const link = "min-h-11 shrink-0 px-2 font-semibold underline";

  // Within half a year a month and day name one date; further away the year would be a guess.
  const earliest = dayIn(addMonths(month, -5), 1);
  const ahead = addMonths(month, 5);
  const latest = today < dayIn(ahead, daysInMonth(ahead)) ? today : dayIn(ahead, daysInMonth(ahead));
  const typed = Number(day);
  const pickable = Number.isInteger(typed) && typed >= 1 && typed <= daysInMonth(month) ? dayIn(month, typed) : null;
  const stepDay = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (!step || !pickable) return;
    e.preventDefault();
    setDay(String(Math.min(daysInMonth(month), Math.max(1, typed + step))));
  };
  const cellLabel = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-(--color-text-secondary)";
  const prefix = "pointer-events-none absolute inset-y-0 left-3 flex items-center text-base font-normal text-(--color-text-secondary) sm:text-sm";

  return (
    <section aria-label="Add" className={`relative -mt-10 rounded-lg shadow-(--shadow-card) bg-(--color-surface) p-3 sm:p-4`}>
      <div role="group" aria-label="What to add" className="mb-3 inline-flex rounded-sm bg-(--color-surface-sunken) p-0.5">
        {(["expense", "income"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => onMode(m)} className={`min-h-11 rounded-sm px-4 text-sm transition-colors duration-150 ${mode === m ? "bg-(--color-accent-subtle) font-semibold text-(--color-accent-text)" : "text-(--color-text-secondary) hover:text-(--color-text-primary)"}`}>
            {m === "expense" ? "Spent" : "Money in"}
          </button>
        ))}
      </div>
      <div
        role="group" aria-label={isExpense ? "New expense" : "New money in"} onPaste={paste}
        onKeyDown={(e) => {
          // A button or a select has its own use for Enter.
          if (e.key !== "Enter" || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return;
          e.preventDefault();
          submit();
        }}
        className="grid grid-cols-[8rem_minmax(0,1fr)] items-end gap-2 sm:grid-cols-[8rem_8rem_minmax(0,1fr)_9rem_auto]"
      >
        <label className={cellLabel}>Date
          <span className="relative">
            {!day.includes("/") && <span aria-hidden className={prefix}>{shortDay(`${month}-01`).split(" ")[0]}</span>}
            {/* A press would place the caret and drop the selection, and "12" would become "112". */}
            <input ref={dayRef} aria-label="Day" className={`${field} ${day.includes("/") ? "" : "pl-12!"} pr-10! tabular-nums`} value={day} inputMode="numeric" onKeyDown={stepDay} onChange={(e) => setDay(e.target.value)} onFocus={(e) => e.target.select()} onMouseDown={(e) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.select(); }} autoComplete="off" enterKeyHint="next" />
            <CalendarDays size={18} strokeWidth={ICON_STROKE} aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-(--color-text-secondary)" />
            {/* The device's own calendar, laid invisibly over the icon. Typing the day stays the quick way, so Tab skips it. */}
            <input
              type="date" aria-label="Pick the date" tabIndex={-1} className="absolute inset-y-0 right-0 h-11 w-11 cursor-pointer opacity-0"
              value={pickable ?? ""} min={earliest} max={latest}
              onClick={(e) => e.currentTarget.showPicker?.()}
              onChange={(e) => {
                const date = e.target.value;
                if (date < earliest || date > latest) return;
                setDay(date.startsWith(month) ? String(Number(date.slice(8))) : `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`);
              }}
            />
          </span>
        </label>
        <label className={cellLabel}>Amount
          <span className="relative">
            <span aria-hidden className={prefix}>$</span>
            <input ref={amountRef} aria-label="Amount" placeholder="24.50" className={`${field} pl-7! tabular-nums`} value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" enterKeyHint="next" />
          </span>
        </label>
        <label className={`${cellLabel} max-sm:col-span-2`}>{isExpense ? "Where or what" : "From"}
          <span className={`${field} flex items-center gap-2 pr-2! has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--color-focus)`}>
            <input ref={whatRef} aria-label="Description" placeholder={isExpense ? "Saffron" : "Salary"} className="-my-px h-11 min-w-0 flex-1 bg-transparent outline-none!" value={what} onChange={(e) => setWhat(e.target.value)} maxLength={220} autoComplete="off" enterKeyHint="done" />
            {/* The category shows as soon as it is known, so nobody has to choose it first. */}
            {what.trim() && (
              <span className="flex max-w-40 shrink-0 items-center gap-1.5 text-sm text-(--color-text-secondary)">
                {isExpense && guessed && <CategoryIcon of={guessed as MoneyCategory} size={26} />}
                <span className="truncate">{guess}</span>
              </span>
            )}
          </span>
        </label>
        {isExpense ? (
          <label className={cellLabel}>Card
            <select
              aria-label="Card" className={`${field} px-2!`} value={newCard === null ? cardId : ADD_CARD}
              onChange={(e) => {
                setNewCard(e.target.value === ADD_CARD ? "" : null);
                if (e.target.value !== ADD_CARD) setCardId(e.target.value);
              }}
            >
              <option value="">No card</option>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={ADD_CARD}>Add a card…</option>
            </select>
          </label>
        ) : (
          /* Expenses are pooled, so only money in has a person. */
          <label className={cellLabel}>Received by
            <select aria-label="Received by" className={`${field} px-2!`} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        )}
        <button type="button" onClick={submit} className={`${primaryButton} gap-2`}>Add <CornerDownLeft size={16} strokeWidth={ICON_STROKE} aria-hidden className="max-sm:hidden" /></button>
      </div>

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
      <p aria-live="polite" className={`pt-2 text-sm text-(--color-text-secondary) ${status ? "" : "max-sm:hidden"}`}>{problem ? "" : status || "Enter adds it and starts the next one. You can also paste rows from Excel."}</p>

      {twins.length > 0 && (
        <div role="status" className="mt-2 flex items-center gap-2 rounded-sm bg-(--color-warning-surface) px-3 text-sm text-(--color-warning-text)">
          <p className="min-w-0 flex-1 py-2 break-words"><strong>Added twice?</strong> {twins.join(" ")}</p>
          <button type="button" className={link} onClick={() => setTwins([])}>Dismiss</button>
        </div>
      )}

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
              onMode(w.mode);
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
              <button type="button" className={link} aria-label={`Discard ${w.entry.description}`} onClick={() => { setNote(""); discard(w.batchId); }}>Discard</button>
            </p>
          ))}
        </div>
      )}
    </section>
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
          <button key={c.slug} type="button" onClick={() => pick(c.slug)} className="flex min-h-11 items-center gap-2 rounded-sm border border-(--color-border) py-1 pr-3 pl-1.5 text-sm transition-colors duration-150 hover:border-(--color-accent) hover:bg-(--color-surface-sunken)"><CategoryIcon of={c.slug} size={28} />{c.label}</button>
        ))}
        <button type="button" onClick={() => discard(row.batchId)} className={quietButton} aria-label={`Discard ${entry.description}`}>Discard</button>
      </div>
    </section>
  );
}
