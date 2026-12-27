import { createClient, getUser } from "@/lib/supabase/server";
import { BoardClient } from "./board-client";
import type { BoardColumn, BoardTask } from "./group-columns";
import type { Tab20Slug } from "./colors";
import { DONE_WINDOW_DAYS } from "./group-columns";

type SearchParams = Promise<{ workspace?: string }>;

type ModalWorkspace = {
  id: string;
  name: string;
  kind: string;
  members: { id: string; display_name: string }[];
};

// The Supabase client is untyped, so the shapes the selects below ask for are written out.
type MemberRow = {
  id: string;
  workspace_id: string;
  auth_user_id: string;
  display_name: string;
  workspaces: Omit<ModalWorkspace, "members">;
};

type AssignmentRow = {
  member_sort_key: number;
  tasks: {
    id: string;
    title: string;
    due_at: string | null;
    completed_at: string | null;
    workspace_id: string;
    board_column_id: string;
    task_assignments: { member_id: string }[];
  };
};

export default async function BoardPage({ searchParams }: { searchParams: SearchParams }) {
  const { workspace: workspaceFilter } = await searchParams;

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await getUser();

  if (userError) {
    console.error("board: reading the session failed", { error: userError.message });
  }

  // Completed work older than the done window is fetched on demand by loadOlderDone, so the initial
  // query stays bounded however long the history is.
  //
  // The rule's rationale is that an impure call "can produce unstable results that update
  // unpredictably when the component happens to re-render." This is an async Server Component: it
  // runs once per request and never re-renders, so that hazard cannot occur here — reading the
  // clock per request is the intended behaviour, not a bug the rule is right to catch.
  // eslint-disable-next-line react-hooks/purity -- see comment above; no re-render exists to make this unstable.
  const doneCutoff = new Date(Date.now() - DONE_WINDOW_DAYS * 86_400_000).toISOString();

  // All three run on the user-scoped client, so RLS decides what comes back, and none depends on
  // another, so the page costs one round trip. The workspace filter is applied to the results rather
  // than sent, because `?workspace=` is unvalidated input until it matches a membership.
  const [membersResult, columnsResult, assignmentsResult] = user
    ? await Promise.all([
        // Every member of every workspace, not just the caller or the filtered scope: the modals
        // offer an assignee list and a workspace picker.
        supabase
          .from("workspace_members")
          .select("id, workspace_id, auth_user_id, display_name, workspaces!inner(id, name, kind)"),
        supabase
          .from("board_columns")
          .select("id, workspace_id, name, color, position, is_done")
          .order("position", { ascending: true }),
        supabase
          .from("task_assignments")
          .select(
            `member_sort_key,
             workspace_members!inner(auth_user_id),
             tasks!inner(id, title, due_at, completed_at, workspace_id, board_column_id, task_assignments(member_id))`
          )
          .eq("workspace_members.auth_user_id", user.id)
          .is("tasks.parent_task_id", null)
          .or(`completed_at.is.null,completed_at.gte.${doneCutoff}`, { referencedTable: "tasks" }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];

  // Unread, any of these rendered as an empty board.
  if (membersResult.error) throw new Error("Could not load workspaces", { cause: membersResult.error });
  if (columnsResult.error) throw new Error("Could not load board columns", { cause: columnsResult.error });
  if (assignmentsResult.error) throw new Error("Could not load board tasks", { cause: assignmentsResult.error });

  const allMembers = membersResult.data as unknown as MemberRow[];
  const assignments = assignmentsResult.data as unknown as AssignmentRow[];

  const myMembers = allMembers.filter((m) => m.auth_user_id === user?.id);
  const allMyWorkspaceIds = myMembers.map((m) => m.workspace_id);
  const workspaceIds = workspaceFilter
    ? allMyWorkspaceIds.filter((id) => id === workspaceFilter)
    : allMyWorkspaceIds;

  if (workspaceIds.length === 0) {
    return (
      <main className="p-6">
        <h1 className="mb-2 text-xl font-semibold tracking-tight">Board</h1>
        <p className="text-sm text-(--color-text-secondary)">
          Join or create a workspace to use the board.
        </p>
      </main>
    );
  }

  const memberIdByWorkspaceId = Object.fromEntries(myMembers.map((m) => [m.workspace_id, m.id]));
  const myMemberIds = myMembers.map((m) => m.id);

  // The shape both task modals expect: a workspace with the members a task can be assigned to.
  const workspaceById = new Map<string, ModalWorkspace>();
  allMembers.forEach((m) => {
    const workspace = workspaceById.get(m.workspace_id) ?? { ...m.workspaces, members: [] };
    workspace.members.push({ id: m.id, display_name: m.display_name });
    workspaceById.set(m.workspace_id, workspace);
  });

  const columns: BoardColumn[] = (columnsResult.data ?? [])
    .filter((c) => workspaceIds.includes(c.workspace_id as string))
    .map((c) => ({
      id: c.id as string,
      workspaceId: c.workspace_id as string,
      name: c.name as string,
      color: c.color as Tab20Slug,
      position: c.position as number,
      isDone: c.is_done as boolean,
    }));

  const tasks: BoardTask[] = assignments
    .filter(({ tasks: t }) => workspaceIds.includes(t.workspace_id))
    .map(({ member_sort_key, tasks: t }) => ({
      id: t.id,
      title: t.title,
      dueAt: t.due_at,
      completedAt: t.completed_at,
      workspaceId: t.workspace_id,
      workspaceName: workspaceById.get(t.workspace_id)?.name ?? "",
      workspaceKind: workspaceById.get(t.workspace_id)?.kind ?? "",
      boardColumnId: t.board_column_id,
      memberSortKey: member_sort_key,
      assigneeCount: t.task_assignments.length,
    }));

  return (
    <main>
      <h1 className="px-4 pt-6 text-xl font-semibold tracking-tight">Board</h1>
      <BoardClient
        columns={columns}
        tasks={tasks}
        memberIdByWorkspaceId={memberIdByWorkspaceId}
        workspaceIds={workspaceIds}
        showWorkspace={workspaceIds.length > 1}
        workspaces={[...workspaceById.values()]}
        currentMemberIds={myMemberIds}
      />
    </main>
  );
}
