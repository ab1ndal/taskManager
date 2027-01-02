"use client";

import { Briefcase, ChevronLeft, ChevronRight, PiggyBank, Stethoscope, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";

import { ICON_PRIMARY, ICON_STROKE } from "@/components/icon";
import { AddDialog } from "./add-dialog";
import { formatCents } from "./amount";
import { categoryLabel, incomeSourceLabel, type MoneyCategory } from "./categories";
import type { Mode } from "./drafts";
import { EditDialog } from "./edit-dialog";
import styles from "./money.module.css";
import { addMonths, monthLabel, shortDay, weeksOf } from "./months";
import { summarizeMonth } from "./summary";
import type { Card, Entry, Expense, Income, Member, PastExpense } from "./types";
import { field, primaryButton, quietButton } from "./ui";

/** January to December. Neighbours are far apart, so turning the page is visible. */
const MONTH_HUES = [240, 350, 145, 305, 120, 90, 205, 35, 75, 55, 15, 165];

export function MoneyClient({
  workspaceId, households, month, today, me, entries, past, cards, members,
}: {
  workspaceId: string;
  households: { id: string; name: string }[];
  month: string;
  today: string;
  me: string;
  entries: Entry[];
  past: PastExpense[];
  cards: Card[];
  members: Member[];
}) {
  const router = useRouter();
  const [shown, setShown] = useState<Mode>("expense");
  const [adding, setAdding] = useState<Mode | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);

  const summary = summarizeMonth(entries);
  const expenses = entries.filter((e): e is Expense => e.kind === "expense");
  const income = entries.filter((e): e is Income => e.kind === "income");
  const memberName = (id: string | null) => members.find((m) => m.id === id)?.name;
  const cardName = (id: string | null) => cards.find((c) => c.id === id)?.name;
  const hrefFor = (target: string) => `/money?${new URLSearchParams({ month: target, workspace: workspaceId })}`;
  const arrow = "grid size-11 place-items-center rounded-sm hover:bg-current/10";

  const byCategory = [...expenses.filter((e) => !e.isMajor).reduce(
    (totals, e) => totals.set(e.category, (totals.get(e.category) ?? 0) + e.amountCents),
    new Map<MoneyCategory, number>()
  )].sort((a, b) => b[1] - a[1]);

  return (
    <main className={`${styles.month} pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-10`} style={{ "--hue": MONTH_HUES[Number(month.slice(5)) - 1] } as CSSProperties}>
      <header className={styles.band}>
        <div className="mx-auto w-full max-w-6xl px-4 pt-3 pb-4">
          <div className="flex flex-wrap items-center gap-1">
            <Link href={hrefFor(addMonths(month, -1))} aria-label={`Go to ${monthLabel(addMonths(month, -1))}`} className={`${arrow} -ml-3`}>
              <ChevronLeft size={ICON_PRIMARY} strokeWidth={ICON_STROKE} aria-hidden />
            </Link>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">{monthLabel(month)}</h1>
            {month < today.slice(0, 7) && (
              <Link href={hrefFor(addMonths(month, 1))} aria-label={`Go to ${monthLabel(addMonths(month, 1))}`} className={arrow}>
                <ChevronRight size={ICON_PRIMARY} strokeWidth={ICON_STROKE} aria-hidden />
              </Link>
            )}
            {households.length > 1 && (
              <select
                aria-label="Household"
                className={`${field} max-w-48 sm:ml-auto`}
                value={workspaceId}
                onChange={(e) => router.push(`/money?${new URLSearchParams({ month, workspace: e.target.value })}`)}
              >
                {households.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            )}
          </div>
          <dl className="mt-2 grid grid-cols-3 gap-3 sm:flex sm:gap-10">
            {([["Money in", summary.receivedCents], ["Spent", summary.spentCents], ["Kept", summary.keptCents]] as const).map(([name, cents]) => (
              <div key={name}>
                <dt className="text-sm">{name}</dt>
                <dd className="text-lg sm:text-xl font-semibold tabular-nums">{formatCents(cents, { whole: true })}</dd>
              </div>
            ))}
          </dl>
          {summary.majorCents > 0 && (
            <p className="mt-2 text-sm">{formatCents(summary.majorCents)} more came from savings and is not counted here.</p>
          )}
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-6xl gap-x-9 px-4 pt-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex gap-1 lg:hidden" role="group" aria-label="Show">
          {(["expense", "income"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={shown === mode}
              onClick={() => setShown(mode)}
              className={`min-h-11 flex-1 rounded-sm text-sm ${shown === mode ? `${styles.band} font-semibold` : "text-(--color-text-secondary)"}`}
            >
              {mode === "expense" ? "Spent" : "Money in"}
            </button>
          ))}
        </div>

        <section aria-label="Spent" className={`min-w-0 ${shown === "expense" ? "" : "max-lg:hidden"}`}>
          <div className="hidden sm:flex items-center justify-between py-1">
            <h2 className="text-base font-semibold">Spent</h2>
            <button type="button" className={primaryButton} onClick={() => setAdding("expense")}>Add expenses</button>
          </div>
          {expenses.length === 0 && (
            <p className="py-10 text-center text-sm text-(--color-text-secondary)">Nothing entered for {monthLabel(month)} yet.</p>
          )}
          {weeksOf(month).map((week) => {
            const rows = expenses.filter((e) => e.date >= week.from && e.date <= week.to);
            if (rows.length === 0) return null;
            const counted = summarizeMonth(rows);
            return (
              <section key={week.from} aria-label={`${shortDay(week.from)} to ${shortDay(week.to)}`}>
                <h3 className="flex justify-between gap-3 border-b border-(--color-border) px-2 pt-4 pb-1 text-sm text-(--color-text-secondary)">
                  <span>{week.from === week.to ? shortDay(week.from) : `${shortDay(week.from)} to ${Number(week.to.slice(8))}`}</span>
                  <span className="tabular-nums">
                    {counted.unplannedCents > 0 && `${formatCents(counted.unplannedCents)} unplanned, `}{formatCents(counted.spentCents)}
                  </span>
                </h3>
                <ul>
                  {rows.map((e) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        onClick={() => setEditing(e)}
                        className={`grid min-h-12 w-full grid-cols-[3.25rem_minmax(0,1fr)_auto] items-baseline gap-x-2 border-b border-(--color-border) px-2 py-2 text-left text-sm sm:grid-cols-[3.5rem_minmax(0,1fr)_9rem_8rem_6rem] ${
                          e.claim === "office" ? styles.office : e.isUnplanned ? styles.unplanned : "hover:bg-(--color-surface-sunken)"
                        }`}
                      >
                        <span className="opacity-90">{shortDay(e.date)}</span>
                        <span className="min-w-0 break-words">{e.description} <Marks entry={e} /></span>
                        <span className="max-sm:col-start-2 max-sm:row-start-2">{e.category === "office" && e.claim === "office" ? "" : categoryLabel(e.category)}</span>
                        <span className="hidden sm:block truncate">{cardName(e.cardId) ?? memberName(e.memberId) ?? ""}</span>
                        <span className="text-right font-semibold tabular-nums max-sm:col-start-3 max-sm:row-start-1">{formatCents(e.amountCents)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </section>

        <aside className="min-w-0">
          <section aria-label="Money in" className={shown === "income" ? "" : "max-lg:hidden"}>
            <div className="flex items-center justify-between py-1">
              <h2 className="text-base font-semibold">Money in</h2>
              <button type="button" className={`${quietButton} max-sm:hidden`} onClick={() => setAdding("income")}>Add money in</button>
            </div>
            {income.length === 0 && <p className="py-3 text-sm text-(--color-text-secondary)">No money in yet.</p>}
            <ul>
              {income.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => setEditing(e)} className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-(--color-border) py-2 text-left text-sm">
                    <span className="min-w-0">
                      <span className="block break-words">{e.description}</span>
                      <span className="block text-(--color-text-secondary)">
                        {[incomeSourceLabel(e.incomeSource), memberName(e.memberId), shortDay(e.date)].filter(Boolean).join(", ")}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatCents(e.amountCents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <div className={shown === "expense" ? "" : "max-lg:hidden"}>
            {([["Office", summary.office], ["Medical", summary.medical]] as const).map(([name, claim]) =>
              claim.spentCents + claim.repaidCents > 0 && (
                <p key={name} className={`mt-5 rounded-sm px-4 py-3 text-sm ${name === "Office" ? styles.office : styles.band}`}>
                  <strong className="block text-base">{name}</strong>
                  {formatCents(claim.spentCents)} to claim this month, {formatCents(claim.repaidCents)} repaid.
                </p>
              )
            )}
            {byCategory.length > 0 && (
              <section aria-label="Where it went" className="mt-6">
                <h2 className="text-base font-semibold">Where it went</h2>
                <ul>
                  {byCategory.map(([category, cents]) => (
                    <li key={category} className="py-2 text-sm">
                      <span className="flex justify-between gap-3"><span>{categoryLabel(category)}</span><span className="tabular-nums">{formatCents(cents, { whole: true })}</span></span>
                      <span aria-hidden className={`mt-1 block h-1.5 overflow-hidden rounded-full ${styles.track}`}>
                        <span className={`block h-full rounded-full ${styles.fill}`} style={{ width: `${(cents / byCategory[0][1]) * 100}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </aside>
      </div>

      <button type="button" onClick={() => setAdding(shown)} className={`${primaryButton} sm:hidden fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] min-h-13 px-5 shadow-(--shadow-lifted)`}>
        {shown === "expense" ? "Add expenses" : "Add money in"}
      </button>

      {adding && (
        <AddDialog
          workspaceId={workspaceId} mode={adding} month={month} today={today} me={me} past={past}
          recorded={adding === "expense" ? expenses : income} cards={cards} members={members} onClose={() => setAdding(null)}
        />
      )}
      {editing && <EditDialog workspaceId={workspaceId} entry={editing} cards={cards} members={members} onClose={() => setEditing(null)} />}
    </main>
  );
}

/** Colour is decoration; the icon and word carry the meaning. */
function Marks({ entry }: { entry: Expense }) {
  const marks = [
    entry.claim === "office" && (["Office", Briefcase] as const),
    entry.claim === "medical" && (["To claim", Stethoscope] as const),
    entry.isUnplanned && (["Unplanned", Zap] as const),
    entry.isMajor && (["From savings", PiggyBank] as const),
  ].filter((m) => m !== false);
  return marks.map(([name, Icon]) => (
    <span key={name} className="ml-1 inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold">
      <Icon size={14} strokeWidth={ICON_STROKE} aria-hidden /> {name}
    </span>
  ));
}
