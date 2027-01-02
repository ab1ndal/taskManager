export const MAX_AMOUNT_CENTS = 100_000_000;

const NUMBER = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const SUM = new RegExp(`^${NUMBER}(?:[-+*/]${NUMBER})*$`);

/** Reads an amount or a small sum, such as `6.07+5.51`, as the workbook allowed. Null if it is not one. */
export function parseAmount(text: string): number | null {
  const compact = text.replace(/[\s,$]/g, "").replace(/^=/, "");
  if (!SUM.test(compact)) return null;
  const total = compact.split(/(?=[-+])/).reduce((sum, term) => {
    const [first, ...rest] = term.replace(/^[-+]/, "").split(/(?=[*/])/);
    const value = rest.reduce(
      (v, factor) => (factor[0] === "*" ? v * Number(factor.slice(1)) : v / Number(factor.slice(1))),
      Number(first)
    );
    return sum + (term.startsWith("-") ? -value : value);
  }, 0);
  const cents = Math.round(Number((total * 100).toFixed(4)));
  return Number.isFinite(cents) && cents >= 1 && cents <= MAX_AMOUNT_CENTS ? cents : null;
}

export function formatCents(cents: number, { whole = false } = {}): string {
  const digits = whole ? 0 : 2;
  const text = Math.abs(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${cents < 0 ? "−" : ""}$${text}`;
}
