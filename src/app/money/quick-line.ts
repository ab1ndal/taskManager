import { parseAmount } from "./amount";
import { addMonths, dayIn, daysInMonth } from "./months";

export type ParsedRow = { date: string; description: string; amountCents: number; isRefund: boolean };
export type ParsedLine = { ok: true; rows: ParsedRow[] } | { ok: false; error: string };

const NUMBER = String.raw`\$?(?:\d[\d,]*(?:\.\d+)?|\.\d+)`;
// Spaces are allowed around a plus only: "Route 66 - 12.50" is a name and an amount, not a subtraction.
const AMOUNT_AT_END = new RegExp(String.raw`(?:^|\s)(-?)(=?${NUMBER}(?:(?:[-*/]|\s*\+\s*)${NUMBER})*)$`);
/** A plus with a word after it starts another purchase; a plus with a number after it is a sum. */
const NEXT_PURCHASE = /\s*\+\s*(?=\p{L})/u;

function readDate(text: string, month: string, lastDate: string): { date: string; rest: string } | null {
  const full = /^(\d{1,2})\/(\d{1,2})\s+(?=\S)/.exec(text);
  if (full) {
    const [number, day] = [Number(full[1]), Number(full[2])];
    if (number < 1 || number > 12) return null;
    // A statement crosses at most into a neighbouring month, so take the year that is nearest.
    const sameYear = `${month.slice(0, 4)}-${String(number).padStart(2, "0")}`;
    const distance = number - Number(month.slice(5));
    const target = distance > 6 ? addMonths(sameYear, -12) : distance < -6 ? addMonths(sameYear, 12) : sameYear;
    if (day < 1 || day > daysInMonth(target)) return null;
    return { date: dayIn(target, day), rest: text.slice(full[0].length) };
  }
  const short = /^(\d{1,2})\s+(?=\S)/.exec(text);
  const day = Number(short?.[1]);
  if (short && day >= 1 && day <= daysInMonth(month)) {
    return { date: dayIn(month, day), rest: text.slice(short[0].length) };
  }
  return { date: lastDate, rest: text };
}

function readPurchase(text: string): Omit<ParsedRow, "date"> | string {
  const match = AMOUNT_AT_END.exec(text);
  if (!match) return "Add the amount at the end.";
  const description = text.slice(0, match.index).trim();
  if (!description) return "Say what it was before the amount.";
  if (description.length > 200) return "Shorten the description to 200 characters.";
  const amountCents = parseAmount(match[2]);
  if (amountCents === null) return "That amount does not work out. Check it.";
  return { description, amountCents, isRefund: match[1] === "-" };
}

/**
 * Reads `12 corner bakery 10.47`. Without a day it keeps `lastDate`; `11/3` names another month.
 * Every line comes back as rows or as an error to show. Nothing is skipped.
 */
export function parseLine(line: string, month: string, lastDate: string): ParsedLine {
  const text = line.replace(/\s+/g, " ").trim();
  const dated = readDate(text, month, lastDate);
  if (!dated) return { ok: false, error: "That date does not exist." };

  const pieces = dated.rest.split(NEXT_PURCHASE).map(readPurchase);
  const separate = pieces.filter((piece) => typeof piece !== "string");
  // "Pencils + chocolates 82.50" has one amount, so it stays one purchase.
  const found = separate.length === pieces.length ? separate : [readPurchase(dated.rest)];
  const error = found.find((piece) => typeof piece === "string");
  if (error !== undefined) return { ok: false, error: error as string };
  return { ok: true, rows: found.map((piece) => ({ ...(piece as Omit<ParsedRow, "date">), date: dated.date })) };
}
