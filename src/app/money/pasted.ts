import { parseAmount } from "./amount";
import { MONEY_CATEGORIES, type MoneyCategory } from "./categories";
import { parseLine, type ParsedRow } from "./quick-line";

export type PastedRow = ParsedRow & { category: MoneyCategory | null };
export type Pasted = { rows: PastedRow[]; failed: { text: string; error: string }[] };

const categoryOf = (cell: string) =>
  MONEY_CATEGORIES.find((c) => c.label.toLowerCase() === cell.toLowerCase() || c.slug === cell.toLowerCase())?.slug ?? null;

/** `11/3/2026` or `2026-11-03` from a sheet, as the `11/3` a typed line uses. */
function dayOf(cell: string): string | null {
  const iso = /^\d{4}-(\d{1,2})-(\d{1,2})$/.exec(cell);
  if (iso) return `${Number(iso[1])}/${Number(iso[2])}`;
  const us = /^(\d{1,2}\/\d{1,2})(?:\/\d{2,4})?$/.exec(cell);
  return us ? us[1] : null;
}

/** Rows copied from a sheet, in any column order, or plain typed lines. Every line is a row or an error. */
export function readPasted(text: string, month: string, lastDate: string): Pasted {
  const result: Pasted = { rows: [], failed: [] };
  let date = lastDate;
  for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
    let plain = line;
    let category: MoneyCategory | null = null;
    if (line.includes("\t")) {
      const cells = line.split("\t").map((c) => c.trim()).filter(Boolean);
      const take = (test: (cell: string) => unknown) => {
        const at = cells.findIndex((c) => test(c));
        return at < 0 ? "" : cells.splice(at, 1)[0];
      };
      const day = take(dayOf);
      const amount = take((c) => parseAmount(c.replace(/^-/, "")) !== null);
      // Only when something else names the purchase: a row may say nothing but "Rent".
      if (cells.length > 1) category = categoryOf(take(categoryOf));
      plain = [day && dayOf(day), cells.join(" "), amount].filter(Boolean).join(" ");
    }
    const parsed = parseLine(plain, month, date);
    if (!parsed.ok) {
      result.failed.push({ text: line.replace(/\t/g, " ").trim(), error: parsed.error });
      continue;
    }
    date = parsed.rows[0].date;
    result.rows.push(...parsed.rows.map((row) => ({ ...row, category: category ?? (categoryOf(row.description)) })));
  }
  return result;
}
