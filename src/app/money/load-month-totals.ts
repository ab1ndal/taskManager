import type { createClient } from "@/lib/supabase/server";
import type { MoneyCategory } from "./categories";
import type { MonthTotal } from "./overview";

/** The most rows the API returns at once. */
const PAGE = 1000;

/** Every month of a household. Throws rather than add up part of them. */
export async function loadMonthTotals(supabase: Awaited<ReturnType<typeof createClient>>, workspaceId: string): Promise<MonthTotal[]> {
  const rows: MonthTotal[] = [];
  for (;;) {
    const { data, count, error } = await supabase
      .from("money_month_totals")
      .select("month, kind, category, is_major, amount_cents, office_cents, unplanned_cents", { count: "exact" })
      .eq("workspace_id", workspaceId)
      .order("month").order("kind").order("category").order("income_source").order("is_major")
      .range(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(`Could not load money totals: ${error.message}`, { cause: error });
    rows.push(
      ...data.map((row) => ({
        month: (row.month as string).slice(0, 7),
        kind: row.kind as MonthTotal["kind"],
        category: row.category as MoneyCategory | null,
        isMajor: row.is_major as boolean,
        amountCents: row.amount_cents as number,
        officeCents: row.office_cents as number,
        unplannedCents: row.unplanned_cents as number,
      }))
    );
    if (count === null) throw new Error("Could not count money totals");
    if (rows.length >= count) return rows;
    if (data.length === 0) throw new Error(`Money totals are incomplete: ${rows.length} of ${count}`);
  }
}
