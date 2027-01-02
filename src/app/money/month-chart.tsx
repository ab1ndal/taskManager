"use client";

import Link from "next/link";
import { useState, type CSSProperties, type MouseEvent } from "react";

import { formatCents } from "./amount";
import styles from "./money.module.css";
import { monthLabel } from "./months";
import { axisTop, type MonthFigures } from "./overview";

const whole = (cents: number) => formatCents(cents, { whole: true });
const kept = (cents: number) => (cents >= 0 ? `${whole(cents)} kept` : `${whole(-cents)} over`);

/** Money in beside money spent. The slider over the bars picks a month by tap, drag, hover or arrow key. */
export function MonthChart({ months, start, hrefStart, isMarked }: { months: MonthFigures[]; start: number; hrefStart: string; isMarked: boolean }) {
  const [selected, setSelected] = useState(start);
  // Only while the mouse is over the bars, so moving away to the link keeps the month that was picked.
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = hovered ?? selected;
  const open = months[shown];
  const top = axisTop(Math.max(...months.flatMap((m) => [m.receivedCents, m.spentCents])));
  const height = (cents: number) => ({ height: `${(Math.max(cents, 0) / top) * 100}%` });

  const monthAt = (e: MouseEvent<HTMLInputElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.floor(((e.clientX - box.left) / box.width) * months.length);
    return Math.min(Math.max(at, 0), months.length - 1);
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <p className="text-lg font-semibold tabular-nums">{monthLabel(open.month)}: {kept(open.keptCents)}</p>
        <Link href={`${hrefStart}&month=${open.month}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-(--color-accent-text) underline underline-offset-4">
          Open {monthLabel(open.month)}
        </Link>
      </div>
      <dl className="flex min-h-11 flex-wrap gap-x-6 gap-y-1 pb-3 text-sm tabular-nums">
        <div className="flex items-center gap-2"><dt className="flex items-center gap-2"><span aria-hidden className={`${styles.received} size-3 rounded-xs`} />Money in</dt><dd className="font-semibold">{whole(open.receivedCents)}</dd></div>
        <div className="flex items-center gap-2"><dt className="flex items-center gap-2"><span aria-hidden className={`${styles.spent} size-3 rounded-xs`} />Spent</dt><dd className="font-semibold">{whole(open.spentCents)}</dd></div>
        {open.majorCents !== 0 && <div className="flex items-center gap-2"><dt>From savings, not in the chart</dt><dd className="font-semibold">{whole(open.majorCents)}</dd></div>}
      </dl>

      <div className="flex gap-2">
        <div aria-hidden className="relative h-44 w-12 shrink-0 text-right text-xs text-(--color-text-secondary) tabular-nums">
          {[1, 0.5, 0].map((part) => <span key={part} className="absolute right-0 translate-y-1/2" style={{ bottom: `${part * 100}%` }}>{whole(top * part)}</span>)}
        </div>
        <div className={`${styles.picker} relative min-w-0 flex-1`}>
          <div aria-hidden className="absolute inset-x-0 top-0 h-44">
            {[1, 0.5, 0].map((part) => <span key={part} className="absolute inset-x-0 border-t border-(--color-border)" style={{ bottom: `${part * 100}%` }} />)}
          </div>
          <input
            type="range" min={0} max={months.length - 1} value={shown} aria-label="Month"
            aria-valuetext={`${monthLabel(open.month)}: ${whole(open.receivedCents)} in, ${whole(open.spentCents)} spent, ${kept(open.keptCents)}`}
            className={`${styles.slider} absolute inset-0 z-10 m-0 size-full`} style={{ "--months": months.length } as CSSProperties}
            onChange={(e) => { setHovered(null); setSelected(Number(e.target.value)); }} onClick={(e) => setSelected(monthAt(e))}
            onPointerMove={(e) => e.pointerType === "mouse" && setHovered(monthAt(e))} onPointerLeave={() => setHovered(null)}
          />
          <ol aria-hidden className="relative flex rounded-sm">
            {months.map((m, i) => (
              <li key={m.month} className={`min-w-0 flex-1 rounded-sm ${i === shown ? "bg-(--color-accent-subtle)" : ""}`}>
                <span className={`flex h-44 items-end justify-center gap-0.5 px-0.5 ${!m.isFinished ? "opacity-50" : ""}`}>
                  <span className={`${styles.received} w-full max-w-4 rounded-t-xs`} style={height(m.receivedCents)} />
                  <span className={`${styles.spent} w-full max-w-4 rounded-t-xs`} style={height(m.spentCents)} />
                </span>
                <span className={`block pt-2 pb-1 text-center text-xs ${i === shown ? "font-semibold" : "text-(--color-text-secondary)"}`}>{monthLabel(m.month).slice(0, 3)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      {months.some((m) => !m.isFinished) && (
        <p className="pt-2 text-xs text-(--color-text-secondary)">
          Pale months are not finished yet.{!isMarked && " Others may be half entered until you say which month is finished."}
        </p>
      )}
    </div>
  );
}
