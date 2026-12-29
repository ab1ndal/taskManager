import { redirect } from "next/navigation";

import { createClient, getUser } from "@/lib/supabase/server";
import { isCategorySlug, localToday, type CategorySlug } from "./categories";
import { GroceriesClient } from "./groceries-client";
import { recipeDraftSchema, type Recipe } from "./recipe-schema";
import type { GroceryItem } from "./types";

type LotRow = {
  id: string;
  quantity: number | null;
  expires_on: string | null;
  expiry_is_estimate: boolean;
  version: number;
};

type SearchParams = Promise<{ view?: string; workspace?: string }>;

/**
 * The check constraint on `grocery_items.category` (migration 026) restricts the column to the
 * nine known slugs, so this fallback is unreachable today — but the Supabase client here is
 * untyped, so the type system has no way to know that. Falling back to "pantry" rather than
 * dropping the row is deliberate: an unrecognised slug would otherwise silently hide a household's
 * item from the page entirely.
 */
function rowCategory(value: unknown): CategorySlug {
  return typeof value === "string" && isCategorySlug(value) ? value : "pantry";
}

export default async function GroceriesPage({ searchParams }: { searchParams: SearchParams }) {
  const { view, workspace } = await searchParams;

  // One canonical view per URL, so the active tab pill is never ambiguous. Shopping is the default:
  // it is the view with a deadline attached, because someone is standing in a shop.
  if (view !== "stock" && view !== "buy" && view !== "recipes") {
    const params = new URLSearchParams({ view: "buy" });
    if (workspace) params.set("workspace", workspace);
    redirect(`/groceries?${params}`);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await getUser();

  if (userError) {
    console.error("groceries: reading the session failed", { error: userError.message });
  }

  // RLS decides what comes back; the filters below shape the result rather than protect it.
  const { data: members, error: membersError } = user
    ? await supabase
        .from("workspace_members")
        .select("workspace_id, workspaces!inner(id, name, kind)")
        .eq("auth_user_id", user.id)
    : { data: [], error: null };
  if (membersError) throw new Error("Could not load grocery workspaces", { cause: membersError });

  const households = (members ?? [])
    .map((m) => m.workspaces as unknown as { id: string; kind: string })
    .filter((w) => w.kind === "household");

  // `?workspace=` reaches this from the URL, so it is checked against the households just loaded
  // rather than passed through. Unvalidated, a malformed value threw the user to the error
  // boundary, a foreign UUID rendered a working-looking page whose every add failed, and a *work*
  // workspace the user does belong to rendered a full grocery list — which docs/product.md puts in
  // households. /board validates the same parameter the same way.
  const workspaceId =
    households.find((w) => w.id === workspace)?.id ?? households[0]?.id ?? null;

  if (!workspaceId) {
    return (
      <main className="mx-auto w-full max-w-2xl px-3 py-8">
        <p className="text-sm text-(--color-text-secondary)">
          Groceries live in a household workspace. Create one first.
        </p>
      </main>
    );
  }

  // Archived rows are loaded on purpose: they are the autocomplete history, and at a few hundred
  // rows for two people this is one query rather than a suggestions endpoint.
  // Every view loads together because switching between them is client-side.
  const [{ data: rows, error: rowsError }, { data: recipeRows, error: recipesError }] = await Promise.all([
    supabase
      .from("grocery_items")
      .select("id, name, category, needed, times_added, grocery_lots(id, quantity, expires_on, expiry_is_estimate, version)")
      .eq("workspace_id", workspaceId),
    supabase
      .from("recipes")
      .select("id, name, servings, note, ingredients, steps")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false }),
  ]);
  if (rowsError) throw new Error("Could not load grocery items", { cause: rowsError });

  const items: GroceryItem[] = (rows ?? []).map((row) => {
    // One object, not a list: grocery_lots_one_per_item (migration 031) makes the relation 1:1.
    const lot = row.grocery_lots as unknown as LotRow | null;
    return {
      id: row.id as string,
      name: row.name as string,
      category: rowCategory(row.category),
      needed: row.needed as boolean,
      inStock: lot !== null,
      lotId: lot?.id ?? null,
      lotVersion: lot?.version ?? null,
      quantity: lot?.quantity ?? null,
      expiresOn: lot?.expires_on ?? null,
      expiryIsEstimate: lot?.expiry_is_estimate ?? false,
      timesAdded: row.times_added as number,
    };
  });

  // The shopping list matters more than recipes do, so a failure here is shown in that view only.
  if (recipesError) console.error("groceries: loading recipes failed", { error: recipesError.message });
  const recipes: Recipe[] | null = recipesError ? null : (recipeRows ?? []).flatMap((row) => {
    const draft = recipeDraftSchema.safeParse(row);
    if (draft.success) return [{ ...draft.data, id: row.id as string }];
    console.error("groceries: stored recipe is malformed", { id: row.id });
    return [];
  });

  return (
    <main className="pb-[env(safe-area-inset-bottom)]">
      <GroceriesClient
        workspaceId={workspaceId}
        items={items}
        recipes={recipes}
        today={localToday()}
      />
    </main>
  );
}
