/** Months are `2026-11` and days are `2026-11-03`. Plain text, so no time zone can move a date. */

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (month: string) => month.split("-").map(Number) as [number, number];
const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function isMonth(text: string | undefined): text is string {
  return /^20\d\d-(0[1-9]|1[0-2])$/.test(text ?? "");
}

export function addMonths(month: string, count: number): string {
  const [year, number] = parts(month);
  const index = year * 12 + (number - 1) + count;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export function daysInMonth(month: string): number {
  const [year, number] = parts(month);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

/** `to` is the first day of the next month, for a `< to` comparison. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${addMonths(month, 1)}-01` };
}

export function dayIn(month: string, day: number): string {
  return `${month}-${pad(day)}`;
}

export function monthLabel(month: string): string {
  const [year, number] = parts(month);
  return `${NAMES[number - 1]} ${year}`;
}

export function shortDay(date: string): string {
  return `${NAMES[Number(date.slice(5, 7)) - 1].slice(0, 3)} ${Number(date.slice(8))}`;
}

/** The month's weeks, Monday first, cut at the month's edges. */
export function weeksOf(month: string): { from: string; to: string }[] {
  const [year, number] = parts(month);
  const last = daysInMonth(month);
  const weeks: { from: string; to: string }[] = [];
  for (let day = 1; day <= last; ) {
    const weekday = (new Date(Date.UTC(year, number - 1, day)).getUTCDay() + 6) % 7;
    const end = Math.min(last, day + 6 - weekday);
    weeks.push({ from: dayIn(month, day), to: dayIn(month, end) });
    day = end + 1;
  }
  return weeks;
}

/** January to December. Neighbours are far apart, so turning to another month is visible. */
export const MONTH_HUES = [240, 350, 145, 305, 120, 90, 205, 35, 75, 55, 15, 165];

/** "Tue 3". The month is already on the page. */
export function weekDay(date: string): string {
  const name = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return `${name} ${Number(date.slice(8))}`;
}
