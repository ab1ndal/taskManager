"use server";

import { revalidatePath } from "next/cache";
import type * as z from "zod";

import { localToday } from "@/app/groceries/categories";
import type { ActionResult } from "@/app/tasks/action-result";
import { assertNoError, run } from "@/app/tasks/action-run";
import { parseInput, ValidationError } from "@/app/tasks/schemas";
import { assertHouseholdWorkspace, assertWorkspaceMember, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  addCardSchema,
  deleteEntrySchema,
  finishedThroughSchema,
  saveEntriesSchema,
  updateEntrySchema,
  type EntryInput,
} from "./entry-schema";

const FOREIGN_KEY_VIOLATION = "23503";
const UNIQUE_VIOLATION = "23505";

/** Every action starts here. Clients cannot write these tables, so this check is the write rule. */
async function authorize(workspaceId: string): Promise<{ userId: string }> {
  const { user } = await requireUser();
  await assertWorkspaceMember(workspaceId, user.id);
  await assertHouseholdWorkspace(workspaceId);
  return { userId: user.id };
}

function toRow(entry: EntryInput) {
  const isExpense = entry.kind === "expense";
  return {
    kind: entry.kind,
    entry_date: entry.date,
    amount_cents: entry.amountCents,
    description: entry.description,
    member_id: entry.memberId,
    claim: entry.claim,
    category: isExpense ? entry.category : null,
    income_source: isExpense ? null : entry.incomeSource,
    card_id: isExpense ? entry.cardId : null,
    is_unplanned: isExpense && entry.isUnplanned,
    is_major: isExpense && entry.isMajor,
  };
}

/** The composite keys in migration 039 refuse a card or member of another household. */
function assertReferences(error: { code?: string } | null) {
  if (error?.code === FOREIGN_KEY_VIOLATION) {
    throw new ValidationError({}, "That card or person is no longer in this household. Pick again.");
  }
}

export async function saveEntries(
  input: z.input<typeof saveEntriesSchema>
): Promise<ActionResult<{ ids: string[] }>> {
  return run("saveEntries", async () => {
    const { workspaceId, batchId, entries } = parseInput(saveEntriesSchema, input);
    const { userId } = await authorize(workspaceId);

    const admin = createAdminClient();
    const { data: member, error: memberError } = await admin
      .from("workspace_members")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("auth_user_id", userId)
      .single();
    assertNoError("load entering member", { error: memberError });

    const rows = entries.map(({ index, entry }) => ({
      ...toRow(entry),
      workspace_id: workspaceId,
      batch_id: batchId,
      batch_index: index,
      entered_by_member_id: member!.id,
    }));
    // A retry after a lost reply finds its rows already there and adds nothing.
    const { data, error } = await admin
      .from("money_entries")
      .upsert(rows, { onConflict: "workspace_id,batch_id,batch_index", ignoreDuplicates: true })
      .select("id");
    assertReferences(error);
    assertNoError("save entries", { error });

    revalidatePath("/money");
    return { ids: (data ?? []).map((row) => row.id as string) };
  });
}

export async function updateEntry(input: z.input<typeof updateEntrySchema>): Promise<ActionResult> {
  return run("updateEntry", async () => {
    const { workspaceId, entryId, entry } = parseInput(updateEntrySchema, input);
    await authorize(workspaceId);

    const { data, error } = await createAdminClient()
      .from("money_entries")
      .update({ ...toRow(entry), updated_at: new Date().toISOString() })
      .eq("id", entryId)
      .eq("workspace_id", workspaceId)
      .select("id");
    assertReferences(error);
    assertNoError("update entry", { error });
    if (!data?.length) throw new ValidationError({}, "Someone deleted this entry. Close this to see the current list.");

    revalidatePath("/money");
    return {};
  });
}

export async function deleteEntry(input: z.input<typeof deleteEntrySchema>): Promise<ActionResult> {
  return run("deleteEntry", async () => {
    const { workspaceId, entryId } = parseInput(deleteEntrySchema, input);
    await authorize(workspaceId);
    assertNoError(
      "delete entry",
      await createAdminClient().from("money_entries").delete().eq("id", entryId).eq("workspace_id", workspaceId)
    );
    revalidatePath("/money");
    return {};
  });
}

export async function addCard(input: z.input<typeof addCardSchema>): Promise<ActionResult<{ id: string }>> {
  return run("addCard", async () => {
    const { workspaceId, name } = parseInput(addCardSchema, input);
    await authorize(workspaceId);
    const { data, error } = await createAdminClient()
      .from("money_cards")
      .insert({ workspace_id: workspaceId, name })
      .select("id")
      .single();
    if (error?.code === UNIQUE_VIOLATION) throw new ValidationError({}, "You already have a card with that name.");
    assertNoError("add card", { error });
    revalidatePath("/money");
    return { id: data!.id as string };
  });
}

/** Averages on the overview use months up to this one. The current month cannot be finished yet. */
export async function setFinishedThrough(input: z.input<typeof finishedThroughSchema>): Promise<ActionResult> {
  return run("setFinishedThrough", async () => {
    const { workspaceId, month } = parseInput(finishedThroughSchema, input);
    await authorize(workspaceId);
    if (month >= localToday().slice(0, 7)) throw new ValidationError({}, "Pick a month that has ended.");
    assertNoError(
      "set finished month",
      await createAdminClient().from("money_progress").upsert({ workspace_id: workspaceId, finished_through: `${month}-01` }, { onConflict: "workspace_id" })
    );
    revalidatePath("/money");
    return {};
  });
}
