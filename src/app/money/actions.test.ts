jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));
jest.mock("@/lib/supabase/admin", () => ({ createAdminClient: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { localToday } from "@/app/groceries/categories";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createFakeSupabase, type Tables } from "@/test/supabase-fake";
import { addCard, deleteEntry, saveEntries, setFinishedThrough, updateEntry } from "./actions";
import type { EntryInput } from "./entry-schema";

const HOME = "a0000000-0000-4000-8000-000000000001";
const WORK = "a0000000-0000-4000-8000-000000000002";
const OTHER_HOME = "a0000000-0000-4000-8000-000000000003";
const ME = "b0000000-0000-4000-8000-000000000001";
const ENTRY = "c0000000-0000-4000-8000-000000000001";
const FOREIGN = "c0000000-0000-4000-8000-000000000002";
const BATCH = "d0000000-0000-4000-8000-000000000001";

const coffee: EntryInput = {
  kind: "expense", date: "2026-11-03", amountCents: 450, description: "Coffee", memberId: ME,
  category: "restaurants", claim: null, cardId: null, isUnplanned: false, isMajor: false,
};

/** `write` stands in for the one insert, so a test can look at the rows or fail it. */
function setup(write?: jest.Mock) {
  const tables: Tables = {
    workspaces: [{ id: HOME, kind: "household" }, { id: WORK, kind: "work" }, { id: OTHER_HOME, kind: "household" }],
    workspace_members: [
      { id: ME, workspace_id: HOME, auth_user_id: "user-1" },
      { id: "m-2", workspace_id: WORK, auth_user_id: "user-1" },
    ],
    money_entries: [{ id: ENTRY, workspace_id: HOME, description: "Tea" }, { id: FOREIGN, workspace_id: OTHER_HOME, description: "Theirs" }],
    money_cards: [],
    money_progress: [],
  };
  const fake = createFakeSupabase({ tables, user: { id: "user-1" } });
  (createClient as jest.Mock).mockResolvedValue(fake);
  (createAdminClient as jest.Mock).mockReturnValue({
    ...fake,
    from: (table: string) =>
      table === "money_entries" && write
        ? { upsert: (...args: unknown[]) => ({ select: () => write(...args) }) }
        : fake.from(table),
  });
  return tables;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const save = (workspaceId: string, entry: unknown = coffee) =>
  saveEntries({ workspaceId, batchId: BATCH, entries: [{ index: 7, entry: entry as EntryInput }] });

it("saves with who entered it and a key that makes a retry harmless", async () => {
  const write = jest.fn().mockResolvedValue({ data: [{ id: ENTRY }], error: null });
  setup(write);
  expect(await save(HOME)).toEqual({ ok: true, ids: [ENTRY] });
  expect(write).toHaveBeenCalledWith(
    [expect.objectContaining({ workspace_id: HOME, entered_by_member_id: ME, batch_id: BATCH, batch_index: 7, amount_cents: 450, income_source: null })],
    { onConflict: "workspace_id,batch_id,batch_index", ignoreDuplicates: true }
  );
});

it.each([["a household the caller is not in", OTHER_HOME], ["a work workspace", WORK]])("refuses %s", async (_, workspaceId) => {
  const write = jest.fn();
  const tables = setup(write);
  expect(await save(workspaceId)).toMatchObject({ ok: false });
  expect(await addCard({ workspaceId, name: "Blue" })).toMatchObject({ ok: false });
  expect(await deleteEntry({ workspaceId, entryId: FOREIGN })).toMatchObject({ ok: false });
  expect(await setFinishedThrough({ workspaceId, month: "2026-10" })).toMatchObject({ ok: false });
  expect(write).not.toHaveBeenCalled();
  expect(tables.money_cards).toEqual([]);
  expect(tables.money_progress).toEqual([]);
  expect(tables.money_entries).toHaveLength(2);
});

it("cannot reach another household's entry through its own", async () => {
  const tables = setup();
  expect(await updateEntry({ workspaceId: HOME, entryId: FOREIGN, entry: coffee })).toMatchObject({ ok: false });
  await deleteEntry({ workspaceId: HOME, entryId: FOREIGN });
  expect(tables.money_entries).toContainEqual({ id: FOREIGN, workspace_id: OTHER_HOME, description: "Theirs" });
});

it("explains a card or person from another household", async () => {
  setup(jest.fn().mockResolvedValue({ data: null, error: { code: "23503", message: "fk" } }));
  expect(await save(HOME)).toMatchObject({ ok: false, error: expect.stringContaining("no longer in this household") });
});

it.each([
  ["no amount", { ...coffee, amountCents: 0 }],
  ["an impossible date", { ...coffee, date: "2026-02-30" }],
  ["a claim on a salary", { kind: "income", date: "2026-11-03", amountCents: 5, description: "Pay", memberId: null, incomeSource: "salary", claim: "office" }],
])("refuses %s", async (_, entry) => {
  const write = jest.fn();
  setup(write);
  expect(await save(HOME, entry)).toMatchObject({ ok: false });
  expect(write).not.toHaveBeenCalled();
});

it("refuses a card number as a nickname", async () => {
  const tables = setup();
  expect(await addCard({ workspaceId: HOME, name: "Visa 4111 1111 1111 1111" })).toMatchObject({ ok: false });
  expect(tables.money_cards).toEqual([]);
});

it("stores the finished month as its first day, and only for a month that has ended", async () => {
  setup();
  const upsert = jest.fn().mockResolvedValue({ error: null });
  const admin = (createAdminClient as jest.Mock)();
  (createAdminClient as jest.Mock).mockReturnValue({ ...admin, from: (table: string) => (table === "money_progress" ? { upsert } : admin.from(table)) });
  for (const month of ["2099-01", "2026-13", localToday().slice(0, 7)]) {
    expect(await setFinishedThrough({ workspaceId: HOME, month })).toMatchObject({ ok: false });
  }
  expect(upsert).not.toHaveBeenCalled();
  expect(await setFinishedThrough({ workspaceId: HOME, month: "2026-10" })).toEqual({ ok: true });
  expect(upsert).toHaveBeenCalledWith({ workspace_id: HOME, finished_through: "2026-10-01" }, { onConflict: "workspace_id" });
});
