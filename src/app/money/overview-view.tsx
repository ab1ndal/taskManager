import Link from "next/link";

import { formatCents } from "./amount";
import { categoryLabel } from "./categories";
import { CategoryIcon, hueStyle, LOOK } from "./category-look";
import { FinishedPicker } from "./finished-picker";
import { HouseholdPicker } from "./household-picker";
import styles from "./money.module.css";
import { MonthChart } from "./month-chart";
import { addMonths, monthLabel } from "./months";
import { MIN_DIFFERENCE_CENTS, MIN_MONTHS, type CategoryFigures, type Overview } from "./overview";
import { ViewTabs } from "./view-tabs";

const whole = (cents: number) => formatCents(cents, { whole: true });
const heading = "text-lg font-semibold";
const note = "text-sm text-(--color-text-secondary)";

function difference({ cents, usualCents }: CategoryFigures): string {
  if (Math.abs(cents - usualCents) < MIN_DIFFERENCE_CENTS) return "Same as usual";
  return cents > usualCents ? `${whole(cents - usualCents)} more than usual` : `${whole(usualCents - cents)} less than usual`;
}

export function OverviewView({
  workspaceId, households, thisMonth, finishedThrough, overview,
}: {
  workspaceId: string;
  households: { id: string; name: string }[];
  thisMonth: string;
  finishedThrough: string | null;
  overview: Overview | null;
}) {
  const hrefStart = `/money?${new URLSearchParams({ workspace: workspaceId })}`;
  const picker = <HouseholdPicker households={households} workspaceId={workspaceId} keep={{ view: "overview" }} />;

  if (!overview) {
    return (
      <main>
        <header className={styles.header}>
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-end justify-between gap-3 px-4 pt-2 pb-6"><ViewTabs open="overview" workspaceId={workspaceId} />{picker}</div>
        </header>
        <div className="px-4 py-12 text-center">
          <h1 className="text-lg font-semibold">Nothing to add up yet</h1>
          <p className={`mt-1 ${note}`}>Add a month of spending first. <Link href={hrefStart} className="inline-flex min-h-11 items-center font-semibold text-(--color-accent-text) underline underline-offset-4">Open this month</Link></p>
        </div>
      </main>
    );
  }

  const { firstMonth, months, savedCents, office, finishedCount, categories, insights } = overview;
  const owedCents = office.spentCents - office.repaidCents;
  const ended: string[] = [];
  for (let month = addMonths(thisMonth, -1); month >= firstMonth; month = addMonths(month, -1)) ended.push(month);
  const start = months.findIndex((m) => m.month === finishedThrough);
  const largest = Math.max(...categories.flatMap((c) => [c.cents, c.usualCents]), 1);
  const width = (cents: number) => `${(Math.max(cents, 0) / largest) * 100}%`;
  const month = finishedThrough && monthLabel(finishedThrough);

  return (
    <main className="pb-[calc(3rem+env(safe-area-inset-bottom))]">
      <header className={styles.header}>
        <div className="mx-auto w-full max-w-6xl px-4 pt-2 pb-6">
          <ViewTabs open="overview" workspaceId={workspaceId} />
          <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
            <div>
              <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-balance">
                {whole(Math.abs(savedCents))} {savedCents >= 0 ? "saved" : "overspent"} since {monthLabel(firstMonth)}
              </h1>
              <p className="mt-1 text-sm">All money in, minus all spending, trips and other large costs included. This is not a bank balance.</p>
            </div>
            {picker}
          </div>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-6xl gap-x-12 gap-y-10 px-4 pt-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-10">
          <section aria-labelledby="by-month">
            <h2 id="by-month" className={`${heading} pb-2`}>Month by month</h2>
            <MonthChart key={finishedThrough} months={months} start={start === -1 ? months.length - 1 : start} hrefStart={hrefStart} isMarked={finishedThrough !== null} />
            <details className="pt-2">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-(--color-accent-text) underline underline-offset-4">Show the numbers</summary>
              <table className="w-full text-right text-sm tabular-nums">
                <thead className="text-xs text-(--color-text-secondary)">
                  <tr><th scope="col" className="py-2 text-left font-semibold">Month</th>{["Money in", "Spent", "Kept", "From savings"].map((name) => <th key={name} scope="col" className="py-2 pl-2 font-semibold">{name}</th>)}</tr>
                </thead>
                <tbody>
                  {months.toReversed().map((m) => (
                    <tr key={m.month} className="border-t border-(--color-border)">
                      <th scope="row" className="py-2 text-left font-normal">{monthLabel(m.month).slice(0, 3)} {m.month.slice(0, 4)}</th>
                      {[m.receivedCents, m.spentCents, m.keptCents, m.majorCents].map((cents, i) => <td key={i} className="py-2 pl-2">{whole(cents)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>

          {categories.length > 0 && (
            <section aria-labelledby="by-category">
              <h2 id="by-category" className={heading}>{month} against usual</h2>
              <p className={`pb-2 ${note}`}>Usual is the middle value of the {Math.min(finishedCount - 1, 6)} months before. The line on each bar marks it.</p>
              <ul>
                {categories.map((c) => (
                  <li key={c.category} className="flex items-center gap-3 py-2 text-sm">
                    <CategoryIcon of={c.category} />
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-3"><span>{categoryLabel(c.category)}</span><span className="font-semibold tabular-nums">{whole(c.cents)}</span></span>
                      <span aria-hidden className="relative my-1.5 block h-2 rounded-full bg-(--color-border)">
                        <span className={`${styles.meter} block h-full rounded-full`} style={{ ...hueStyle(LOOK[c.category].hue), width: width(c.cents) }} />
                        <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-(--color-text-primary)" style={{ left: width(c.usualCents) }} />
                      </span>
                      <span className="text-xs text-(--color-text-secondary) tabular-nums">{difference(c)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-10">
          <section aria-labelledby="where-to-save">
            <h2 id="where-to-save" className={`${heading} pb-2`}>Where to save</h2>
            {insights.length > 0 && office.spentCents > 0 && <p className={`pb-2 ${note}`}>Office costs are left out, because they are paid back.</p>}
            {insights.length > 0 && (
              <ul className="mb-4">
                {insights.map((insight) => (
                  <li key={insight.kind === "category" ? insight.category : "unplanned"} className="flex items-center gap-3 border-t border-(--color-border) py-3 text-sm">
                    {insight.kind === "category" && <CategoryIcon of={insight.category} />}
                    <span className="min-w-0">
                      <span className="block font-semibold tabular-nums">
                        {insight.kind === "category" ? `${categoryLabel(insight.category)}: ${whole(insight.cents)} more than usual` : `Unplanned: ${whole(insight.cents)} in a usual month`}
                      </span>
                      <span className="block text-xs text-(--color-text-secondary) tabular-nums">
                        {insight.kind === "category" ? `In ${month}. Usually ${insight.usualCents === 0 ? "nothing" : whole(insight.usualCents)}.` : `Over the last ${Math.min(finishedCount, 6)} finished months.`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {insights.length === 0 && (
              <p className={`pb-4 ${note}`}>
                {finishedThrough === null
                  ? "Say which month you have finished entering, so a half-entered month is not mistaken for a saving."
                  : finishedCount <= MIN_MONTHS
                    ? `This needs ${MIN_MONTHS + 1} finished months to compare. You have ${finishedCount}.`
                    : `Nothing you pay for yourself was above usual in ${month}.`}
              </p>
            )}
            {ended.length > 0 && <FinishedPicker workspaceId={workspaceId} options={ended} value={finishedThrough} />}
          </section>

          {office.spentCents + office.repaidCents > 0 && (
            <section aria-labelledby="office-owed">
              <h2 id="office-owed" className={`${heading} pb-1`}>{owedCents >= 0 ? `Office owes you ${whole(owedCents)}` : `Office repaid ${whole(-owedCents)} extra`}</h2>
              <dl className={`${note} tabular-nums`}>
                <div className="flex justify-between gap-3 py-0.5"><dt>Office costs, all time</dt><dd>{whole(office.spentCents)}</dd></div>
                <div className="flex justify-between gap-3 py-0.5"><dt>Repaid, all time</dt><dd>{whole(office.repaidCents)}</dd></div>
              </dl>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
