"use client";

import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";

import { formatCents } from "./amount";
import { categoryLabel, incomeSourceLabel, type MoneyCategory } from "./categories";
import { CategoryIcon, hueStyle, LOOK } from "./category-look";
import { EditDialog } from "./edit-dialog";
import { EntryRow } from "./entry-row";
import styles from "./money.module.css";
import { MonthHeader } from "./month-header";
import { MONTH_HUES, monthLabel, shortDay, weekDay, weeksOf } from "./months";
import { EntryButton, SavedRow } from "./saved-row";
import { share, summarizeMonth } from "./summary";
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

  const detail = (e: Entry) =>
    [weekDay(e.date), e.kind === "expense" ? categoryLabel(e.category) : incomeSourceLabel(e.incomeSource), e.kind === "expense" ? cards.find((c) => c.id === e.cardId)?.name : members.find((m) => m.id === e.memberId)?.name]
      .filter(Boolean).join(", ");

  return (
    <main className={`${styles.month} pb-[calc(3rem+env(safe-area-inset-bottom))]`} style={{ "--hue": MONTH_HUES[Number(month.slice(5)) - 1] } as CSSProperties}>
      <MonthHeader month={month} today={today} summary={summary} byCategory={byCategory} hrefFor={hrefFor}>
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
            <div aria-hidden className={`${columns} pb-2 text-xs font-semibold text-(--color-text-secondary) max-sm:hidden`}>
              <span className="pl-2">Date</span><span className="px-2 text-right">Amount</span><span className="pl-2">Category</span><span className="px-2">Description</span><span className="px-2">Card</span>
            </div>
          )}
          {weeksOf(month).map((week) => {
            const rows = expenses.filter((e) => e.date >= week.from && e.date <= week.to);
            if (rows.length === 0) return null;
            const counted = summarizeMonth(rows);
            return (
              <section key={week.from} aria-label={`${shortDay(week.from)} to ${shortDay(week.to)}`} className="mb-6">
                <h2 className="flex items-baseline justify-between gap-3 border-b border-(--color-text-secondary) px-2 pt-2 pb-2 text-sm font-semibold">
                  <span>{week.from === week.to ? shortDay(week.from) : `${shortDay(week.from)} to ${Number(week.to.slice(8))}`}</span>
                  <span className="tabular-nums">
                    {counted.unplannedCents > 0 && <span className="mr-3 font-normal text-(--color-text-secondary)">{formatCents(counted.unplannedCents)} unplanned</span>}
                    {formatCents(counted.spentCents)}
                  </span>
                </h2>
                <ul>
                  {rows.map((e) => (
                    <li key={e.id}>
                      <div className="max-sm:hidden"><SavedRow workspaceId={workspaceId} cards={cards} entry={e} onMore={() => setEditing(e)} /></div>
                      <div className="sm:hidden"><EntryButton entry={e} detail={detail(e)} onOpen={() => setEditing(e)} /></div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </section>

        <aside className="min-w-0">
          <section aria-label="Money in" className={`mb-8 ${shown === "income" ? "" : "max-lg:hidden"}`}>
            <h2 className="flex items-baseline justify-between border-b border-(--color-text-secondary) px-2 pt-2 pb-2 text-sm font-semibold">
              <span>Money in</span><span className="tabular-nums">{formatCents(summary.receivedCents)}</span>
            </h2>
            {income.length === 0 && <p className="px-2 py-4 text-sm text-(--color-text-secondary)">No money in yet. Choose Money in above to add a salary.</p>}
            <ul>{income.map((e) => <li key={e.id}><EntryButton entry={e} detail={detail(e)} onOpen={() => setEditing(e)} /></li>)}</ul>
          </section>

          <div className={shown === "expense" ? "" : "max-lg:hidden"}>
            {byCategory.length > 0 && (
              <section aria-label="Where it went" className="mb-8">
                <h2 className="border-b border-(--color-text-secondary) px-2 pt-2 pb-2 text-sm font-semibold">Where it went</h2>
                <ul className="pt-2">
                  {byCategory.map(([category, cents]) => (
                    <li key={category} className="flex items-center gap-3 px-2 py-1.5 text-sm">
                      <CategoryIcon of={category} />
                      <span className="min-w-0 flex-1">
                        <span className="flex justify-between gap-3"><span className="truncate">{categoryLabel(category)}</span><span className="font-semibold tabular-nums">{formatCents(cents, { whole: true })}</span></span>
                        <span className="mt-1 flex items-center gap-2">
                          <span aria-hidden className="h-1.5 flex-1"><span className={`${styles.meter} block h-full rounded-full`} style={{ ...hueStyle(LOOK[category].hue), width: `${(cents / byCategory[0][1]) * 100}%` }} /></span>
                          <span className="text-xs text-(--color-text-secondary) tabular-nums">{share(cents, summary.spentCents)}</span>
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {([["office", "Office", summary.office], ["medical", "Medical", summary.medical]] as const).map(([slug, name, claim]) =>
              claim.spentCents + claim.repaidCents > 0 && (
                <p key={slug} className={`mb-3 flex items-center gap-3 rounded-lg p-3 text-sm ${slug === "office" ? styles.office : styles.claim}`}>
                  <CategoryIcon of={slug} size={36} />
                  <span><strong className="block">{name}: {formatCents(claim.spentCents)} to claim</strong>{formatCents(claim.repaidCents)} repaid this month</span>
                </p>
              )
            )}
          </div>
        </aside>
      </div>

      {editing && <EditDialog workspaceId={workspaceId} entry={editing} cards={cards} members={members} onClose={() => setEditing(null)} />}
    </main>
  );
}
