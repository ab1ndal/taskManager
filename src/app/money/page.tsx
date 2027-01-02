import { redirect } from "next/navigation";

import { localToday } from "@/app/groceries/categories";
import { createClient, getUser } from "@/lib/supabase/server";
import type { Claim, IncomeSource, MoneyCategory } from "./categories";
import { MoneyClient } from "./money-client";
import { loadMonthTotals } from "./load-month-totals";
import { addMonths, isMonth, monthRange } from "./months";
import { buildOverview } from "./overview";
import { OverviewView } from "./overview-view";
import type { Entry, PastExpense } from "./types";

type SearchParams = Promise<{ month?: string; view?: string; workspace?: string }>;

/** How far back suggestions look. Also the most rows the API returns at once. */
const PAST_LIMIT = 1000;

export default async function MoneyPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const today = localToday();
  const thisMonth = today.slice(0, 7);

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await getUser();
  if (userError) console.error("money: reading the session failed", { error: userError.message });

  const { data: memberships, error: membershipsError } = user
    ? await supabase
        .from("workspace_members")
        .select("id, workspaces!inner(id, name, kind)")
        .eq("auth_user_id", user.id)
    : { data: [], error: null };
  if (membershipsError) throw new Error("Could not load households", { cause: membershipsError });

  const households = (memberships ?? [])
    .map((m) => ({ memberId: m.id as string, ...(m.workspaces as unknown as { id: string; name: string; kind: string }) }))
    .filter((w) => w.kind === "household")
    .sort((a, b) => a.name.localeCompare(b.name));
  // Checked against the user's own households, as /groceries does, never passed through from the URL.
  const household = households.find((w) => w.id === params.workspace) ?? households[0];
  if (!household) {
    return (
      <main className="mx-auto w-full max-w-2xl px-3 py-8">
        <p className="text-sm text-(--color-text-secondary)">Money lives in a household workspace. Create one first.</p>
      </main>
    );
  }

  if (params.view === "overview") {
    const [totals, progress] = await Promise.all([
      loadMonthTotals(supabase, household.id),
      supabase.from("money_progress").select("finished_through").eq("workspace_id", household.id).maybeSingle(),
    ]);
    if (progress.error) throw new Error(`Could not load money: ${progress.error.message}`, { cause: progress.error });
    const finishedThrough = (progress.data?.finished_through as string | undefined)?.slice(0, 7) ?? null;
    return (
      <OverviewView
        workspaceId={household.id}
        households={households.map(({ id, name }) => ({ id, name }))}
        thisMonth={thisMonth}
        finishedThrough={finishedThrough}
        overview={buildOverview(totals, thisMonth, finishedThrough)}
      />
    );
  }

  const month = isMonth(params.month) && params.month <= thisMonth ? params.month : thisMonth;
  if (params.month !== undefined && params.month !== month) {
    redirect(`/money?${new URLSearchParams({ month, workspace: household.id })}`);
  }

  // RLS decides what comes back; the filters shape the result rather than protect it.
  const { from, to } = monthRange(month);
  const [entries, past, cards, members] = await Promise.all([
    supabase
      .from("money_entries")
      .select("id, kind, entry_date, amount_cents, description, category, income_source, claim, is_unplanned, is_major, card_id, member_id, entered_by_member_id, created_at")
      .eq("workspace_id", household.id)
      .gte("entry_date", from)
      .lt("entry_date", to)
      .order("entry_date")
      .order("created_at")
      .order("batch_index"),
    supabase
      .from("money_entries")
      .select("entry_date, amount_cents, description, category")
      .eq("workspace_id", household.id)
      .eq("kind", "expense")
      .lt("entry_date", `${addMonths(month, 2)}-01`)
      .order("entry_date", { ascending: false })
      .limit(PAST_LIMIT),
    supabase.from("money_cards").select("id, name").eq("workspace_id", household.id).is("archived_at", null).order("name"),
    supabase.from("workspace_members").select("id, display_name").eq("workspace_id", household.id).order("display_name"),
  ]);
  const loadError = entries.error ?? past.error ?? cards.error ?? members.error;
  if (loadError) throw new Error(`Could not load money: ${loadError.message}`, { cause: loadError });

  const rows: Entry[] = (entries.data ?? []).map((row) => {
    const common = {
      id: row.id as string,
      date: row.entry_date as string,
      amountCents: row.amount_cents as number,
      description: row.description as string,
      claim: row.claim as Claim | null,
      memberId: row.member_id as string | null,
      enteredById: row.entered_by_member_id as string | null,
      enteredAt: row.created_at as string,
    };
    return row.kind === "income"
      ? { ...common, kind: "income", incomeSource: row.income_source as IncomeSource }
      : {
          ...common,
          kind: "expense",
          category: row.category as MoneyCategory,
          cardId: row.card_id as string | null,
          isUnplanned: row.is_unplanned as boolean,
          isMajor: row.is_major as boolean,
        };
  });

  return (
    <MoneyClient
      key={`${household.id}-${month}`}
      workspaceId={household.id}
      households={households.map(({ id, name }) => ({ id, name }))}
      month={month}
      today={today}
      me={household.memberId}
      entries={rows}
      past={(past.data ?? []).map(
        (row): PastExpense => ({
          date: row.entry_date as string,
          amountCents: row.amount_cents as number,
          description: row.description as string,
          category: row.category as MoneyCategory,
        })
      )}
      cards={(cards.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string }))}
      members={(members.data ?? []).map((m) => ({ id: m.id as string, name: m.display_name as string }))}
    />
  );
}
