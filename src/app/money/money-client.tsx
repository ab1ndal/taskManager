"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { formatCents } from "./amount";
import { categoryLabel, incomeSourceLabel, type MoneyCategory } from "./categories";
import { CategoryIcon, hueStyle, LOOK } from "./category-look";
import { EditDialog } from "./edit-dialog";
import { EntryRow } from "./entry-row";
import styles from "./money.module.css";
import { MonthHeader } from "./month-header";
import { dayLabel, monthLabel, weekDay } from "./months";
import { EntryButton, SavedRow } from "./saved-row";
import { byDay, share, summarizeMonth } from "./summary";
import type { Card, Entry, Expense, Income, Member, Mode, PastExpense } from "./types";
import { columns, field } from "./ui";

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
  const [editing, setEditing] = useState<Entry | null>(null);

  const summary = summarizeMonth(entries);
  const expenses = entries.filter((e): e is Expense => e.kind === "expense");
  const income = entries.filter((e): e is Income => e.kind === "income");
  const hrefFor = (target: string) => `/money?${new URLSearchParams({ month: target, workspace: workspaceId })}`;

  const byCategory = [...expenses.filter((e) => !e.isMajor).reduce(
    (totals, e) => totals.set(e.category, (totals.get(e.category) ?? 0) + e.amountCents),
    new Map<MoneyCategory, number>()
  )].sort((a, b) => b[1] - a[1]);

  /** A phone's expenses sit under their day, so only money in repeats the date. */
  const detail = (e: Entry) =>
    (e.kind === "expense"
      ? [categoryLabel(e.category), cards.find((c) => c.id === e.cardId)?.name]
      : [weekDay(e.date), e.claim ? `${categoryLabel(e.claim)} repayment` : incomeSourceLabel(e.incomeSource), members.find((m) => m.id === e.memberId)?.name]
    ).filter(Boolean).join(", ");
  const claims = ([["office", "Office", summary.office], ["medical", "Medical", summary.medical]] as const)
    .filter(([, , claim]) => claim.spentCents + claim.repaidCents > 0);
  const heading = "flex items-baseline justify-between gap-3 border-b border-(--color-border) px-2 pt-2 pb-2 text-sm font-semibold";

  return (
    <main className="pb-[calc(3rem+env(safe-area-inset-bottom))]">
      <MonthHeader month={month} today={today} summary={summary} byCategory={byCategory} hrefFor={hrefFor} canJump={shown === "expense" && byCategory.length > 0}>
        {households.length > 1 && (
          <select
            aria-label="Household" className={`${field} max-w-52`} value={workspaceId}
            onChange={(e) => router.push(`/money?${new URLSearchParams({ month, workspace: e.target.value })}`)}
          >
            {households.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        )}
      </MonthHeader>

      <div className="mx-auto w-full max-w-6xl px-2 sm:px-4">
        <EntryRow
          workspaceId={workspaceId} mode={shown} onMode={setShown} month={month} today={today} me={me}
          past={past} entries={entries} cards={cards} members={members}
        />
      </div>

      <div className="mx-auto grid w-full max-w-6xl gap-x-10 px-2 pt-6 sm:px-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-label="Spent" className={`min-w-0 ${shown === "expense" ? "" : "max-lg:hidden"}`}>
          {expenses.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-lg font-semibold">Nothing spent in {monthLabel(month)} yet</p>
              <p className="mt-1 text-sm text-(--color-text-secondary)">Add the first expense above, or paste the month from Excel.</p>
            </div>
          ) : (
            <div aria-hidden className={`${columns} pb-2 text-xs font-semibold text-(--color-text-secondary) max-md:hidden`}>
              <span className="pl-2">Date</span><span className="px-2 text-right">Amount</span><span className="pl-2">Category</span><span className="px-2">Description</span><span className="px-2">Card</span>
            </div>
          )}
          {byDay(expenses).map(({ date, rows }) => (
            <section key={date} aria-label={dayLabel(date)} className="max-md:mb-4">
              <h2 className="flex items-baseline justify-between gap-3 border-b border-(--color-border) px-2 py-2 text-sm font-semibold md:hidden">
                <span>{dayLabel(date)}</span>
                {rows.length > 1 && <span className="font-normal text-(--color-text-secondary) tabular-nums">{formatCents(rows.reduce((sum, e) => sum + e.amountCents, 0))}</span>}
              </h2>
              <ul>
                {rows.map((e, i) => (
                  <li key={e.id}>
                    <div className="max-md:hidden"><SavedRow workspaceId={workspaceId} cards={cards} entry={e} startsDay={i === 0} onMore={() => setEditing(e)} /></div>
                    <div className="md:hidden"><EntryButton entry={e} detail={detail(e)} onOpen={() => setEditing(e)} /></div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {expenses.length > 0 && (
            <dl aria-label="Total of these rows" className="ml-auto max-w-sm border-t border-(--color-control-idle) px-2 py-3 text-sm tabular-nums">
              {summary.majorCents > 0 && (
                <>
                  <div className="flex justify-between gap-3 py-0.5"><dt>Counted in {monthLabel(month).split(" ")[0]}</dt><dd>{formatCents(summary.spentCents)}</dd></div>
                  <div className="flex justify-between gap-3 py-0.5"><dt>From savings</dt><dd>{formatCents(summary.majorCents)}</dd></div>
                </>
              )}
              <div className="flex justify-between gap-3 py-0.5 font-semibold"><dt>All {expenses.length === 1 ? "1 row" : `${expenses.length} rows`}</dt><dd>{formatCents(summary.spentCents + summary.majorCents)}</dd></div>
            </dl>
          )}
        </section>

        <aside className="min-w-0">
          <section aria-label="Money in" className="mb-8 max-lg:pt-4">
            <h2 className={heading}>
              <span>Money in</span><span className="tabular-nums">{formatCents(summary.receivedCents)}</span>
            </h2>
            {income.length === 0 && <p className="px-2 py-4 text-sm text-(--color-text-secondary)">No money in yet. Choose Money in above to add a salary.</p>}
            <ul>{income.map((e) => <li key={e.id}><EntryButton entry={e} detail={detail(e)} onOpen={() => setEditing(e)} /></li>)}</ul>
          </section>

          <div className={shown === "expense" ? "" : "max-lg:hidden"}>
            {byCategory.length > 0 && (
              <section id="where-it-went" aria-label="Where it went" className="mb-8 scroll-mt-16">
                <h2 className={heading}><span>Where it went</span><span className="tabular-nums">{formatCents(summary.spentCents)}</span></h2>
                <ul className="pt-2">
                  {byCategory.map(([category, cents]) => (
                    <li key={category} className="flex items-center gap-3 px-2 py-1.5 text-sm">
                      <CategoryIcon of={category} />
                      <span className="min-w-0 flex-1">
                        <span className="flex justify-between gap-3"><span className="truncate">{categoryLabel(category)}</span><span className="font-semibold tabular-nums">{formatCents(cents)}</span></span>
                        <span className="mt-1 flex items-center gap-2">
                          <span aria-hidden className="h-1.5 flex-1 rounded-full bg-(--color-border)"><span className={`${styles.meter} min-w-1 block h-full rounded-full`} style={{ ...hueStyle(LOOK[category].hue), width: `${(cents / summary.spentCents) * 100}%` }} /></span>
                          <span className="text-xs text-(--color-text-secondary) tabular-nums">{share(cents, summary.spentCents)}</span>
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                {summary.unplannedCents > 0 && <p className="flex justify-between gap-3 px-2 pt-3 text-sm text-(--color-text-secondary) tabular-nums"><span>Unplanned, counted above</span><span>{formatCents(summary.unplannedCents)}</span></p>}
                {summary.majorCents > 0 && <p className="flex justify-between gap-3 px-2 pt-1 text-sm text-(--color-text-secondary) tabular-nums"><span>From savings, not counted above</span><span>{formatCents(summary.majorCents)}</span></p>}
              </section>
            )}
            {claims.length > 0 && (
              <section aria-label="Claims">
                <h2 className={heading}>Claims</h2>
                <ul>
                  {claims.map(([slug, name, claim]) => (
                    <li key={slug} className="flex items-center gap-3 border-b border-(--color-border) px-2 py-2 text-sm">
                      <CategoryIcon of={slug} size={36} />
                      <dl className="min-w-0 flex-1 tabular-nums">
                        <div className="flex justify-between gap-3"><dt>{name} spent</dt><dd className="font-semibold">{formatCents(claim.spentCents)}</dd></div>
                        <div className="flex justify-between gap-3"><dt>{name} repaid</dt><dd className="font-semibold">{formatCents(claim.repaidCents)}</dd></div>
                      </dl>
                    </li>
                  ))}
                </ul>
                <p className="px-2 pt-2 text-xs text-(--color-text-secondary)">A repayment can be for an earlier month.</p>
              </section>
            )}
          </div>
        </aside>
      </div>

      {editing && <EditDialog workspaceId={workspaceId} entry={editing} cards={cards} members={members} onClose={() => setEditing(null)} />}
    </main>
  );
}
