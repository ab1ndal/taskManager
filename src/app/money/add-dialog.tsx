"use client";

import { Pencil, X } from "lucide-react";
import { useState, useTransition } from "react";

import { Dialog } from "@/components/dialog";
import { ICON_SECONDARY, ICON_STROKE } from "@/components/icon";
import { toast } from "@/components/toaster";
import { addCard, saveEntries } from "./actions";
import { formatCents, parseAmount } from "./amount";
import { defaultClaim, INCOME_SOURCES, MONEY_CATEGORIES, type Claim, type IncomeSource, type MoneyCategory } from "./categories";
import { loadSession, newSession, storeSession, toDraft, toEntry, toLine, type Draft, type Mode, type Session } from "./drafts";
import { MAX_ENTRIES } from "./entry-schema";
import { dayIn, monthLabel, shortDay } from "./months";
import { parseLine } from "./quick-line";
import { findDuplicate, statementGap, usualThisMonth } from "./suggest";
import type { Card, Member, PastExpense } from "./types";
import { dialogBox, field, label, iconButton, primaryButton, quietButton } from "./ui";

const ADD_CARD = "add";

export function AddDialog({
  workspaceId, mode, month, today, me, past, recorded, cards, members, onClose,
}: {
  workspaceId: string;
  mode: Mode;
  month: string;
  today: string;
  me: string;
  past: readonly PastExpense[];
  /** What the open month already holds, in this mode, for spotting duplicates. */
  recorded: readonly { date: string; amountCents: number; description: string }[];
  cards: readonly Card[];
  members: readonly Member[];
  onClose: () => void;
}) {
  const [session, setSession] = useState(() => loadSession(workspaceId, mode, me));
  const [stored, setStored] = useState(true);
  const [newCard, setNewCard] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const update = (change: Partial<Session>) => {
    const next = { ...session, ...change };
    setSession(next);
    setStored(storeSession(workspaceId, mode, next));
  };
  const setDraft = (index: number, change: Partial<Draft>) =>
    update({ drafts: session.drafts.map((d) => (d.index === index ? { ...d, ...change } : d)) });

  const isExpense = mode === "expense";
  const firstDate = today.startsWith(month) ? today : dayIn(month, 1);

  const addLines = (text: string) => {
    let { nextIndex } = session;
    let lastDate = session.drafts.find((d) => d.date.startsWith(month))?.date ?? firstDate;
    const drafts: Draft[] = [];
    const failed = [...session.failed];
    for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
      const parsed = parseLine(line, month, lastDate);
      if (!parsed.ok) {
        failed.push({ index: nextIndex++, text: line.trim(), error: parsed.error });
        continue;
      }
      for (const row of parsed.rows) drafts.unshift(toDraft(row, nextIndex++, mode, past));
      lastDate = parsed.rows[0].date;
    }
    // Newest first, so the row just typed shows beside the field.
    update({ drafts: [...drafts, ...session.drafts], failed, nextIndex, line: "" });
    setError(null);
  };

  const handleAddCard = () => {
    startTransition(async () => {
      const result = await addCard({ workspaceId, name: newCard ?? "" });
      if (!result.ok) return setError(result.error.replace(/^Invalid input: /, ""));
      update({ cardId: result.id });
      setNewCard(null);
      setError(null);
    });
  };

  const entries = session.drafts.map((d) => ({ index: d.index, entry: toEntry(d, session.memberId, session.cardId) }));
  const ready = entries.flatMap(({ index, entry }) => (entry ? [{ index, entry }] : []));
  const uncategorized = entries.length - ready.length;
  const canSave = ready.length > 0 && uncategorized === 0 && session.failed.length === 0 && !session.line.trim();

  const handleSave = () => {
    setError(null);
    startTransition(async () => {
      // Saved in groups, oldest first. The batch id makes sending a group again harmless.
      for (let i = 0; i < ready.length; i += MAX_ENTRIES) {
        const result = await saveEntries({ workspaceId, batchId: session.batchId, entries: ready.slice(i, i + MAX_ENTRIES) })
          .catch((cause: unknown) => {
            console.error("money: saving failed", cause);
            return { ok: false as const, error: "No connection. Your rows are kept on this device. Try again." };
          });
        if (!result.ok) return setError(result.error.replace(/^Invalid input: /, ""));
      }
      const fresh = newSession(session.memberId, session.cardId);
      storeSession(workspaceId, mode, fresh);
      toast(`Saved ${ready.length} ${ready.length === 1 ? "entry" : "entries"}`);
      onClose();
    });
  };

  const totalCents = parseAmount(session.statementTotal);
  const gap = totalCents === null ? null : statementGap(totalCents, session.drafts);
  const waiting = new Set(session.drafts.map((d) => d.description.toLowerCase()));
  const usual = isExpense ? usualThisMonth(past, month).filter((e) => !waiting.has(e.description.toLowerCase())) : [];

  return (
    <Dialog open onClose={onClose} dismissible={!isPending} initialFocusSelector="#money-line" ariaLabelledBy="money-add-title" className={dialogBox}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="money-add-title" className="text-base font-semibold">
          {isExpense ? "Add expenses" : "Add money in"}, {monthLabel(month)}
        </h2>
        <button type="button" onClick={onClose} disabled={isPending} className={quietButton}>Close</button>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        {isExpense && (
          <label className={label}>
            Card
            <select
              className={field}
              value={newCard === null ? session.cardId : ADD_CARD}
              onChange={(e) => (e.target.value === ADD_CARD ? setNewCard("") : (setNewCard(null), update({ cardId: e.target.value })))}
            >
              <option value="">No card</option>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              {session.cardId && !cards.some((c) => c.id === session.cardId) && <option value={session.cardId}>New card</option>}
              <option value={ADD_CARD}>Add a card…</option>
            </select>
          </label>
        )}
        <label className={label}>
          {isExpense ? "Paid by" : "Received by"}
          <select className={field} value={session.memberId} onChange={(e) => update({ memberId: e.target.value })}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      </div>

      {newCard !== null && (
        <form className="mt-2 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); handleAddCard(); }}>
          <label className={`${label} flex-1`}>
            Card nickname, never its number
            <input className={field} value={newCard} onChange={(e) => setNewCard(e.target.value)} maxLength={60} autoComplete="off" />
          </label>
          <button className={primaryButton} disabled={isPending || !newCard.trim()}>Add card</button>
        </form>
      )}

      <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (session.line.trim()) addLines(session.line); }}>
        <label className={`${label} flex-1`}>
          Day, what, amount
          <input
            id="money-line"
            className={field}
            value={session.line}
            onChange={(e) => update({ line: e.target.value })}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (!/\n/.test(text.trim())) return;
              e.preventDefault();
              addLines(text.replace(/\t/g, " "));
            }}
            placeholder={isExpense ? "12 corner bakery 6.07+5.51" : "15 salary 2100"}
            autoComplete="off"
            autoCapitalize="none"
            enterKeyHint="done"
          />
        </label>
        <button className={primaryButton} disabled={!session.line.trim()}>Add</button>
      </form>

      {usual.length > 0 && (
        <section className="mt-3" aria-label="Usual bills not entered yet">
          <h3 className="text-xs font-semibold text-(--color-text-secondary)">Usual, not entered yet</h3>
          <div className="mt-1 flex gap-2 overflow-x-auto pb-1">
            {usual.map((e) => (
              <button
                key={e.description}
                type="button"
                className="shrink-0 min-h-11 rounded-full border border-(--color-border) px-3 text-sm"
                onClick={() => update({
                  drafts: [{
                    ...toDraft({ date: dayIn(month, Math.min(28, Number(e.date.slice(8)))), description: e.description, amountCents: e.amountCents, isRefund: false }, session.nextIndex, mode, past),
                    category: e.category,
                    claim: defaultClaim(e.category),
                  }, ...session.drafts],
                  nextIndex: session.nextIndex + 1,
                })}
              >
                {e.description} <span className="tabular-nums">{formatCents(e.amountCents)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {session.failed.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2" aria-label="Lines to fix">
          {session.failed.map((line) => (
            <li key={line.index} className="flex items-center gap-2 rounded-sm bg-(--color-danger-surface) px-3 py-1 text-sm text-(--color-danger-text)">
              <span className="min-w-0 flex-1 break-words"><strong>{line.text}</strong> {line.error}</span>
              <button
                type="button"
                className="min-h-11 shrink-0 px-2 font-semibold underline disabled:opacity-50"
                disabled={session.line.trim() !== ""}
                onClick={() => {
                  update({ line: line.text, failed: session.failed.filter((l) => l !== line) });
                  document.getElementById("money-line")?.focus();
                }}
              >
                Fix
              </button>
            </li>
          ))}
        </ul>
      )}

      <ul className="mt-2" aria-label="Not saved yet">
        {session.drafts.map((draft) => {
          const others = session.drafts.filter((d) => d !== draft && d.isRefund === draft.isRefund);
          const duplicate = draft.isRefund ? null : findDuplicate(draft, [...recorded, ...(isExpense ? past : []), ...others]);
          return (
            <DraftRow
              key={draft.index}
              draft={draft}
              duplicate={duplicate}
              canEdit={!session.line.trim()}
              onChange={(change) => setDraft(draft.index, change)}
              onRemove={() => update({ drafts: session.drafts.filter((d) => d !== draft) })}
              onEdit={() => {
                update({ line: toLine(draft), drafts: session.drafts.filter((d) => d !== draft) });
                document.getElementById("money-line")?.focus();
              }}
            />
          );
        })}
      </ul>

      <div className="sticky -bottom-4 sm:-bottom-6 -mx-4 sm:-mx-6 mt-3 border-t border-(--color-border) bg-(--color-surface) px-4 sm:px-6 pt-3 pb-4">
        {isExpense && (
          <div className="mb-3 flex items-end gap-3">
            <label className={`${label} w-40`}>
              Statement total, optional
              <input className={field} inputMode="decimal" autoComplete="off" value={session.statementTotal} onChange={(e) => update({ statementTotal: e.target.value })} />
            </label>
            <p role="status" className="min-h-11 flex flex-1 items-center text-sm text-(--color-text-secondary)">
              {gap === null ? "" : gap === 0 ? "Matches the statement." : gap > 0 ? `${formatCents(gap)} still missing.` : `${formatCents(-gap)} more than the statement.`}
            </p>
          </div>
        )}
        {error && <p role="alert" className="mb-2 rounded-sm bg-(--color-danger-surface) px-3 py-2 text-sm text-(--color-danger-text)">{error}</p>}
        {!stored && <p role="alert" className="mb-2 text-sm text-(--color-danger-text)">This device is not keeping unsaved rows. Save before you close.</p>}
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-(--color-text-secondary)">
            {session.failed.length > 0 ? "Fix the marked lines to save."
              : uncategorized > 0 ? `Pick a category for ${uncategorized}.`
              : session.line.trim() && session.drafts.length > 0 ? "Add or clear the typed line to save."
              : session.drafts.length > 0 ? "Kept on this device until you save." : ""}
          </p>
          <button type="button" className={primaryButton} disabled={!canSave || isPending} onClick={handleSave}>
            {isPending ? "Saving…" : `Save ${session.drafts.length || ""}`}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function DraftRow({
  draft, duplicate, canEdit, onChange, onRemove, onEdit,
}: {
  draft: Draft;
  duplicate: string | null;
  canEdit: boolean;
  onChange: (change: Partial<Draft>) => void;
  onRemove: () => void;
  onEdit: () => void;
}) {
  const name = draft.description;
  const mark = (on: boolean) =>
    `min-h-11 rounded-full border px-3 text-sm ${on ? "border-(--color-accent) bg-(--color-accent-subtle) font-semibold text-(--color-accent-text)" : "border-(--color-border) text-(--color-text-secondary)"}`;
  return (
    <li className="border-b border-(--color-border) py-3">
      <div className="flex items-baseline gap-3">
        <span className="w-14 shrink-0 text-sm text-(--color-text-secondary)">{shortDay(draft.date)}</span>
        <span className="min-w-0 flex-1 break-words text-sm">{name}</span>
        <span className="text-sm font-semibold tabular-nums">{formatCents(draft.isRefund ? -draft.amountCents : draft.amountCents)}</span>
      </div>
      {duplicate && (
        <p className="mt-1 text-sm text-(--color-warning-text)">Same day and amount as “{duplicate}”. Remove it if it is the same one.</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {draft.incomeSource ? (
          <>
            <select
              aria-label={`Source of ${name}`}
              className={`${field} max-w-40`}
              value={draft.incomeSource}
              disabled={draft.isRefund}
              onChange={(e) => {
                const incomeSource = e.target.value as IncomeSource;
                onChange({ incomeSource, claim: incomeSource === "reimbursement" ? "office" : null });
              }}
            >
              {INCOME_SOURCES.map((s) => <option key={s.slug} value={s.slug}>{s.label}</option>)}
            </select>
            {draft.incomeSource === "reimbursement" && (
              <select aria-label={`What ${name} repays`} className={`${field} max-w-40`} value={draft.claim ?? ""} onChange={(e) => onChange({ claim: (e.target.value || null) as Claim | null })}>
                <option value="office">For office</option>
                <option value="medical">For medical</option>
                <option value="">Something else</option>
              </select>
            )}
          </>
        ) : (
          <>
            <select
              aria-label={`Category of ${name}`}
              className={`${field} max-w-48 ${draft.category ? "" : "border-(--color-danger-text)"}`}
              value={draft.category ?? ""}
              onChange={(e) => {
                const category = e.target.value as MoneyCategory;
                onChange({ category, claim: defaultClaim(category) });
              }}
            >
              <option value="" disabled>Pick a category</option>
              {MONEY_CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
            </select>
            <button type="button" aria-pressed={draft.claim === "office"} className={mark(draft.claim === "office")} onClick={() => onChange({ claim: draft.claim === "office" ? null : "office" })}>Office</button>
            <button type="button" aria-pressed={draft.isUnplanned} className={mark(draft.isUnplanned)} onClick={() => onChange({ isUnplanned: !draft.isUnplanned })}>Unplanned</button>
            <button type="button" aria-pressed={draft.isMajor} className={mark(draft.isMajor)} onClick={() => onChange({ isMajor: !draft.isMajor })}>From savings</button>
          </>
        )}
        <span className="ml-auto flex">
          <button type="button" className={iconButton} disabled={!canEdit} onClick={onEdit} aria-label={`Edit ${name}`}><Pencil size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden /></button>
          <button type="button" className={iconButton} onClick={onRemove} aria-label={`Remove ${name}`}><X size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden /></button>
        </span>
      </div>
    </li>
  );
}
