import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getUser } from "@/lib/supabase/server";
import { WorkspacesClient } from "./workspaces-client";

type WorkspaceRow = {
  id: string;
  name: string;
  kind: string;
  member_count: number;
};

export default async function WorkspacesPage() {
  const supabase = await createClient();

  const {
    data: { user },
    error: userError,
  } = await getUser();

  if (userError) {
    console.error("workspaces: reading the session failed", { error: userError.message });
  }

  const [{ data: allWorkspaces }, { data: memberRows }, { data: userMembers }] = await Promise.all([
    // The directory is deliberately visible to every signed-in user — that is what
    // workspaces_select (migration 007) allows, and it is how someone finds a workspace to join.
    supabase.from("workspaces").select("id, name, kind").order("name"),
    // Member counts are the one thing RLS cannot provide here: workspace_members_select only exposes
    // rows in workspaces you already belong to, so the count would read 0 for exactly the workspaces
    // a user is trying to discover. This query is scoped to a single non-identifying column and is
    // the only remaining service-role read on this page.
    createAdminClient().from("workspace_members").select("workspace_id"),
    user
      ? supabase.from("workspace_members").select("workspace_id").eq("auth_user_id", user.id)
      : { data: [] },
  ]);

  const memberCounts = new Map<string, number>();
  (memberRows ?? []).forEach((m) => {
    const id = m.workspace_id as string;
    memberCounts.set(id, (memberCounts.get(id) ?? 0) + 1);
  });

  const workspaces: WorkspaceRow[] = (allWorkspaces ?? []).map((ws) => ({
    id: ws.id,
    name: ws.name,
    kind: ws.kind,
    member_count: memberCounts.get(ws.id) ?? 0,
  }));

  const joinedIds = new Set((userMembers ?? []).map((m) => m.workspace_id));

  return (
    <main className="max-w-lg p-6">
      <WorkspacesClient workspaces={workspaces} joinedIds={joinedIds} />
    </main>
  );
}
