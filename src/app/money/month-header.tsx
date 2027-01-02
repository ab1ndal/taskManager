import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { ICON_PRIMARY, ICON_STROKE } from "@/components/icon";
import { formatCents } from "./amount";
import type { MoneyCategory } from "./categories";
import { hueStyle, LOOK } from "./category-look";
import styles from "./money.module.css";
import { monthLabel } from "./months";
import { share, type MonthSummary } from "./summary";
import { ViewTabs } from "./view-tabs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function MonthHeader({
  workspaceId, month, today, summary, byCategory, hrefFor, canJump, children,
}: {
  workspaceId: string;
  month: string;
  today: string;
  summary: MonthSummary;
  byCategory: readonly (readonly [MoneyCategory, number])[];
  hrefFor: (month: string) => string;
  canJump: boolean;
  children: React.ReactNode;
}) {
  const year = Number(month.slice(0, 4));
  const thisMonth = today.slice(0, 7);
  const { receivedCents, spentCents, keptCents } = summary;
  // Under a dollar, "$0 over" would be wrong.
  const whole = (cents: number) => formatCents(cents, { whole: cents === 0 || Math.abs(cents) >= 100 });
  const arrow = `${styles.tab} grid size-11 rounded-sm shrink-0 place-items-center`;
  const nextYear = `${year + 1}-${month.slice(5)}`;

  return (
    <header className={styles.header}>
      <div className="mx-auto w-full max-w-6xl px-4 pt-2 pb-14">
        <ViewTabs open="month" workspaceId={workspaceId} />
        <nav aria-label="Months" className="flex items-center">
          <Link href={hrefFor(`${year - 1}-${month.slice(5)}`)} aria-label={`Go to ${year - 1}`} className={`${arrow} -ml-3`}><ChevronLeft size={ICON_PRIMARY} strokeWidth={ICON_STROKE} aria-hidden /></Link>
          <span className="text-sm font-semibold tabular-nums">{year}</span>
          {year < Number(thisMonth.slice(0, 4)) && (
            <Link href={hrefFor(nextYear > thisMonth ? thisMonth : nextYear)} aria-label={`Go to ${year + 1}`} className={arrow}><ChevronRight size={ICON_PRIMARY} strokeWidth={ICON_STROKE} aria-hidden /></Link>
          )}
          <ol className={`${styles.tabs} relative ml-2 flex min-w-0 flex-1 overflow-x-auto py-1 sm:justify-between`}>
            {MONTHS.map((name, i) => {
              const target = `${year}-${String(i + 1).padStart(2, "0")}`;
              if (target > thisMonth) return null;
              const isOpen = target === month;
              return (
                <li key={name}>
                  <Link
                    href={hrefFor(target)} aria-label={monthLabel(target)} aria-current={isOpen ? "page" : undefined}
                    ref={isOpen ? (el) => el?.parentElement?.parentElement?.scrollTo({ left: el.offsetLeft - 120 }) : undefined}
                    className={`${styles.tab} flex min-h-11 items-center rounded-sm px-3 text-sm`}
                  >
                    {name}
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-balance tabular-nums">
              {receivedCents === 0 ? `${whole(spentCents)} spent` : keptCents >= 0 ? `${whole(keptCents)} kept` : `${whole(-keptCents)} over`} in {monthLabel(month).split(" ")[0]}
            </h1>
            <p className="mt-1 text-sm tabular-nums">
              {receivedCents === 0
                ? "Add money in to see what you kept."
                : `Spent ${formatCents(spentCents)}, ${share(spentCents, receivedCents)} of the ${formatCents(receivedCents)} that came in.`}
              {summary.majorCents > 0 && ` Another ${formatCents(summary.majorCents)} came from savings and is not counted here.`}
            </p>
          </div>
          {children}
        </div>

        {/* The whole bar is the money that came in. The words above and the list below say the same. */}
        {spentCents + receivedCents > 0 && <div aria-hidden className={`${styles.whole} mt-4 flex h-9 gap-px overflow-hidden rounded-sm`}>
          {byCategory.map(([category, cents]) => {
            const { hue, Icon } = LOOK[category];
            return (
              <span key={category} className={`${styles.part} grid min-w-0 basis-0 place-items-center overflow-hidden`} style={{ ...hueStyle(hue), flexGrow: cents }}>
                {cents / Math.max(receivedCents, spentCents) > 0.07 && <Icon size={16} strokeWidth={ICON_STROKE} />}
              </span>
            );
          })}
          {keptCents > 0 && (
            <span className="grid min-w-0 basis-0 place-items-center overflow-hidden text-xs font-semibold" style={{ flexGrow: keptCents }}>{keptCents / receivedCents > 0.15 && "Kept"}</span>
          )}
        </div>}
        {canJump && <a href="#where-it-went" className="-mb-3 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4 lg:hidden">See where it went</a>}
      </div>
    </header>
  );
}
