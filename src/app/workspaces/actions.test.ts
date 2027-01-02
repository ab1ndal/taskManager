jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));
jest.mock("@/lib/supabase/admin", () => ({ createAdminClient: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createFakeSupabase, type Row, type Tables } from "@/test/supabase-fake";
import { acceptInvite, cancelInvite, createWorkspace, inviteMember, leaveWorkspace } from "./actions";

const WS1 = "a0000000-0000-4000-8000-000000000001";
const INVITE = "b0000000-0000-4000-8000-000000000001";
const ALICE = {
  id: "user-1",
  email: "Alice@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  user_metadata: { name: "Alice" },
};
const STRANGER = { ...ALICE, id: "user-9", email: "mallory@example.com", user_metadata: {} };

const member = (id: string, userId: string): Row => ({ id, workspace_id: WS1, auth_user_id: userId, display_name: id });

function setup({ user = ALICE as object | null, members = [member("m-1", "user-1"), member("m-2", "user-2")] } = {}) {
  const tables: Tables = {
    workspaces: [{ id: WS1, name: "Home", kind: "household" }],
    workspace_members: members,
    workspace_invites: [{ id: INVITE, workspace_id: WS1, email: "cara@example.com" }],
  };
  const fake = createFakeSupabase({ tables, user: user as { id: string } | null });
  const rpc = jest.fn();
  (createClient as jest.Mock).mockResolvedValue(fake);
  (createAdminClient as jest.Mock).mockReturnValue({ ...fake, rpc });
  return { tables, rpc };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("createWorkspace", () => {
  it("creates the workspace for the signed-in user", async () => {
    const { rpc } = setup();
    rpc.mockResolvedValue({ data: WS1, error: null });
    expect(await createWorkspace("  My Home ", "household")).toEqual({ ok: true, id: WS1, name: "My Home" });
    expect(rpc).toHaveBeenCalledWith("create_workspace", {
      p_user_id: "user-1", p_name: "My Home", p_kind: "household", p_display_name: "Alice",
    });
  });

  it("refuses an empty name and a signed-out caller", async () => {
    const first = setup();
    expect(await createWorkspace("  ", "work")).toMatchObject({ ok: false });
    expect(first.rpc).not.toHaveBeenCalled();
    const second = setup({ user: null });
    expect(await createWorkspace("Home", "household")).toMatchObject({ ok: false });
    expect(second.rpc).not.toHaveBeenCalled();
  });
});

describe("inviteMember", () => {
  it("refuses someone who is not in the workspace", async () => {
    const { tables } = setup({ user: STRANGER });
    expect(await inviteMember({ workspaceId: WS1, email: "mallory@example.com" })).toMatchObject({ ok: false });
    expect(tables.workspace_invites).toHaveLength(1);
  });

  it("refuses the caller's own address in any letter case, and a bad address", async () => {
    const { tables } = setup();
    expect(await inviteMember({ workspaceId: WS1, email: "ALICE@example.com" })).toMatchObject({ ok: false });
    expect(await inviteMember({ workspaceId: WS1, email: "nope" })).toMatchObject({ ok: false });
    expect(tables.workspace_invites).toHaveLength(1);
  });
});

describe("cancelInvite", () => {
  it("lets a member cancel and refuses a stranger", async () => {
    const stranger = setup({ user: STRANGER });
    expect(await cancelInvite({ inviteId: INVITE })).toMatchObject({ ok: false });
    expect(stranger.tables.workspace_invites).toHaveLength(1);
    const alice = setup();
    expect(await cancelInvite({ inviteId: INVITE })).toEqual({ ok: true });
    expect(alice.tables.workspace_invites).toHaveLength(0);
  });
});

describe("acceptInvite", () => {
  it("uses the address from the session", async () => {
    const { rpc } = setup({ user: STRANGER });
    rpc.mockResolvedValue({ data: WS1, error: null });
    expect(await acceptInvite({ inviteId: INVITE })).toEqual({ ok: true, workspaceId: WS1 });
    expect(rpc).toHaveBeenCalledWith("accept_workspace_invite", {
      p_invite_id: INVITE, p_user_id: "user-9", p_email: "mallory@example.com", p_display_name: "mallory",
    });
  });

  it("refuses an unconfirmed address before touching the database", async () => {
    const { rpc } = setup({ user: { ...STRANGER, email_confirmed_at: null } });
    expect(await acceptInvite({ inviteId: INVITE })).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("explains an invite that is gone", async () => {
    const { rpc } = setup();
    rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "invite_not_found" } });
    expect(await acceptInvite({ inviteId: INVITE })).toMatchObject({
      ok: false, error: "This invite is no longer available. Ask for a new one.",
    });
  });
});

describe("leaveWorkspace", () => {
  it("removes only the caller's own membership", async () => {
    const { tables } = setup();
    expect(await leaveWorkspace(WS1)).toEqual({ ok: true });
    expect(tables.workspace_members).toEqual([expect.objectContaining({ auth_user_id: "user-2" })]);
  });

  it("keeps the last member in", async () => {
    const { tables } = setup({ members: [member("m-1", "user-1")] });
    expect(await leaveWorkspace(WS1)).toMatchObject({ ok: false });
    expect(tables.workspace_members).toHaveLength(1);
  });
});
