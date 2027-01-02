import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { WorkspaceCardData } from "./workspace-card";
import { WorkspacesClient, type ReceivedInvite } from "./workspaces-client";

export default async function WorkspacesPage() {
  const supabase = await createClient();

  // Not the cached session: only the auth server says whether the address is confirmed.
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) {
    console.error("workspaces: reading the session failed", { error: userError.message });
  }

  // RLS limits both to workspaces the user belongs to (migrations 007 and 038).
  const [{ data: workspaceRows, error: workspacesError }, { data: memberRows, error: membersError }] =
    await Promise.all([
      supabase.from("workspaces").select("id, name, kind").order("name"),
      supabase.from("workspace_members").select("id, workspace_id, display_name").order("display_name"),
    ]);
  const loadError = workspacesError ?? membersError;
  if (loadError) throw new Error(`load workspaces: ${loadError.message}`, { cause: loadError });

  const workspaceIds = (workspaceRows ?? []).map((ws) => ws.id as string);

  // Invites have no RLS policy, so both reads use the service role. The filters are the access rule:
  // invites sent from the user's own workspaces, and invites to the address they have confirmed.
  const admin = createAdminClient();
  const address = user?.email_confirmed_at ? user.email?.toLowerCase() : undefined;
  const [sent, received] = await Promise.all([
    workspaceIds.length
      ? admin.from("workspace_invites").select("id, workspace_id, email").in("workspace_id", workspaceIds).order("email")
      : { data: [], error: null },
    address
      ? admin.from("workspace_invites").select("id, workspace_id, workspaces(name)").eq("email", address)
      : { data: [], error: null },
  ]);
  const inviteError = sent.error ?? received.error;
  if (inviteError) throw new Error(`load invites: ${inviteError.message}`, { cause: inviteError });

  const workspaces: WorkspaceCardData[] = (workspaceRows ?? []).map((ws) => ({
    id: ws.id,
    name: ws.name,
    kind: ws.kind,
    members: (memberRows ?? [])
      .filter((m) => m.workspace_id === ws.id)
      .map((m) => ({ id: m.id as string, name: m.display_name as string })),
    invites: (sent.data ?? [])
      .filter((i) => i.workspace_id === ws.id)
      .map((i) => ({ id: i.id as string, email: i.email as string })),
  }));

  const receivedInvites: ReceivedInvite[] = (received.data ?? [])
    .filter((i) => !workspaceIds.includes(i.workspace_id as string))
    .map((i) => ({
      id: i.id as string,
      workspaceName: (i.workspaces as unknown as { name: string }).name,
    }));

  return (
    <main className="max-w-lg p-6">
      <WorkspacesClient workspaces={workspaces} receivedInvites={receivedInvites} />
    </main>
  );
}
