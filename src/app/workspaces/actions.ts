"use server";

import type { User } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/app/tasks/action-result";
import { assertNoError, run } from "@/app/tasks/action-run";
import { parseInput, ValidationError } from "@/app/tasks/schemas";
import { assertWorkspaceMember, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createWorkspaceSchema, inviteIdSchema, inviteMemberSchema, workspaceIdSchema } from "./schemas";

/** Raised by accept_workspace_invite (migration 038) for a used, cancelled, or someone else's invite. */
const INVITE_NOT_FOUND = "P0002";

function displayNameOf(user: User): string {
  return (
    (user.user_metadata?.name as string | undefined)?.trim() || user.email?.split("@")[0] || "Member"
  );
}

function revalidateMembership() {
  revalidatePath("/workspaces");
  revalidatePath("/tasks");
}

export async function createWorkspace(
  name: string,
  kind: "household" | "work"
): Promise<ActionResult<{ id: string; name: string }>> {
  return run("createWorkspace", async () => {
    const { user } = await requireUser();
    const input = parseInput(createWorkspaceSchema, { name, kind });

    const { data, error } = await createAdminClient().rpc("create_workspace", {
      p_user_id: user.id,
      p_name: input.name,
      p_kind: input.kind,
      p_display_name: displayNameOf(user),
    });
    assertNoError("create workspace", { error });

    revalidateMembership();
    return { id: data as string, name: input.name };
  });
}

export async function inviteMember(input: { workspaceId: string; email: string }): Promise<ActionResult> {
  return run("inviteMember", async () => {
    const { user } = await requireUser();
    const { workspaceId, email } = parseInput(inviteMemberSchema, input);
    await assertWorkspaceMember(workspaceId, user.id);
    if (email === user.email?.toLowerCase()) {
      throw new ValidationError({}, "You are already in this workspace.");
    }

    const admin = createAdminClient();
    const { data: inviter, error: inviterError } = await admin
      .from("workspace_members")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("auth_user_id", user.id)
      .single();
    assertNoError("load inviting member", { error: inviterError });

    // Inviting the same address twice leaves the first invite as it is.
    const { error } = await admin
      .from("workspace_invites")
      .upsert(
        { workspace_id: workspaceId, email, invited_by_member_id: inviter!.id },
        { onConflict: "workspace_id,email", ignoreDuplicates: true }
      );
    assertNoError("create invite", { error });

    revalidatePath("/workspaces");
    return {};
  });
}

export async function cancelInvite(input: { inviteId: string }): Promise<ActionResult> {
  return run("cancelInvite", async () => {
    const { user } = await requireUser();
    const { inviteId } = parseInput(inviteIdSchema, input);

    const admin = createAdminClient();
    const { data: invite, error: loadError } = await admin
      .from("workspace_invites")
      .select("workspace_id")
      .eq("id", inviteId)
      .maybeSingle();
    assertNoError("load invite", { error: loadError });
    // Already accepted or cancelled by someone else, which is what the caller wanted.
    if (!invite) return {};
    await assertWorkspaceMember(invite.workspace_id as string, user.id);

    assertNoError("cancel invite", await admin.from("workspace_invites").delete().eq("id", inviteId));
    revalidatePath("/workspaces");
    return {};
  });
}

export async function acceptInvite(input: { inviteId: string }): Promise<ActionResult<{ workspaceId: string }>> {
  return run("acceptInvite", async () => {
    const { user } = await requireUser();
    const { inviteId } = parseInput(inviteIdSchema, input);
    // The address is what an invite is addressed to, so an unproven one must not open anything.
    if (!user.email || !user.email_confirmed_at) {
      throw new ValidationError({}, "Confirm your email address before accepting an invite.");
    }

    const { data, error } = await createAdminClient().rpc("accept_workspace_invite", {
      p_invite_id: inviteId,
      p_user_id: user.id,
      p_email: user.email,
      p_display_name: displayNameOf(user),
    });
    if (error?.code === INVITE_NOT_FOUND) {
      throw new ValidationError({}, "This invite is no longer available. Ask for a new one.");
    }
    assertNoError("accept invite", { error });

    revalidateMembership();
    return { workspaceId: data as string };
  });
}

export async function leaveWorkspace(workspaceId: string): Promise<ActionResult> {
  return run("leaveWorkspace", async () => {
    const { supabase, user } = await requireUser();
    const input = parseInput(workspaceIdSchema, { workspaceId });
    await assertWorkspaceMember(input.workspaceId, user.id);

    // Nobody can be invited back into a workspace with no members, so its data would be unreachable.
    const { data: members, error: membersError } = await createAdminClient()
      .from("workspace_members")
      .select("auth_user_id")
      .eq("workspace_id", input.workspaceId);
    assertNoError("check other members", { error: membersError });
    if (!members?.some((m) => m.auth_user_id !== user.id)) {
      throw new ValidationError({}, "You are the only member. Invite someone else before you leave.");
    }

    // workspace_members_delete_self (migration 007) restricts this to the caller's own rows; the
    // auth_user_id filter keeps the intent explicit rather than relying on RLS alone.
    const { error } = await supabase
      .from("workspace_members")
      .delete()
      .eq("workspace_id", input.workspaceId)
      .eq("auth_user_id", user.id);
    assertNoError("leave workspace", { error });

    revalidateMembership();
    return {};
  });
}
