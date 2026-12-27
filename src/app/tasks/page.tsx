import { createClient, getUser } from "@/lib/supabase/server";
import type { RawTask } from "./bucket-tasks";
import { TasksPageClient } from "./tasks-page-client";
import { toLocalInputValue } from "./recurrence-time";

type SearchParams = Promise<{ workspace?: string; view?: string }>;

// The Supabase client is untyped, so the shapes the two selects below ask for are written out.
type MemberRow = {
  id: string;
  workspace_id: string;
  auth_user_id: string;
  display_name: string;
  workspaces: { id: string; name: string; kind: string };
};

type AssignmentRow = {
  member_sort_key: number;
  tasks: {
    id: string;
    title: string;
    description: string | null;
    due_at: string | null;
    completed_at: string | null;
    workspace_id: string;
    task_assignments: { member_id: string }[];
    // One object, not a list: task_rules.task_id is unique (migration 012).
    task_rules: {
      frequency: "daily" | "weekly" | "monthly";
      interval_count: number;
      next_run_at: string;
      default_due_offset_hours: number | null;
      is_active: boolean;
    } | null;
    subtasks: (RawTask["subtasks"][number] & { created_at: string })[];
  };
};

export default async function TasksPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { workspace: workspaceFilter, view: viewFilter } = await searchParams;

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await getUser();

  if (userError) {
    console.error("tasks: reading the session failed", { error: userError.message });
  }

  // Both queries run on the user-scoped client, so RLS decides what comes back: every member of the
  // caller's workspaces, and only tasks assigned to them. They do not depend on each other, and
  // everything a task needs is embedded, so the page costs one round trip however many tasks exist.
  // Filtering by a list of task ids instead would also outgrow the URL as completed tasks pile up.
  const [membersResult, assignmentsResult] = user
    ? await Promise.all([
        supabase
          .from("workspace_members")
          .select("id, workspace_id, auth_user_id, display_name, workspaces!inner(id, name, kind)"),
        supabase
          .from("task_assignments")
          .select(
            `member_sort_key,
             workspace_members!inner(auth_user_id),
             tasks!inner(
               id, title, description, due_at, completed_at, workspace_id,
               task_assignments(member_id),
               task_rules!task_rules_task_id_fkey(frequency, interval_count, next_run_at, default_due_offset_hours, is_active),
               subtasks:tasks!parent_task_id(id, title, completed_at, description, due_at, created_at)
             )`
          )
          .eq("workspace_members.auth_user_id", user.id)
          .is("tasks.parent_task_id", null)
          .order("member_sort_key", { ascending: true }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];

  // An unread error here rendered as "No tasks yet", which is a lie the user might act on.
  if (membersResult.error) throw new Error("Could not load workspaces", { cause: membersResult.error });
  if (assignmentsResult.error) throw new Error("Could not load tasks", { cause: assignmentsResult.error });

  const allMembers = membersResult.data as unknown as MemberRow[];
  const assignments = assignmentsResult.data as unknown as AssignmentRow[];

  const myMembers = allMembers.filter((m) => m.auth_user_id === user?.id);
  const myMemberIds = myMembers.map((m) => m.id);

  const workspaceMap: Record<
    string,
    { id: string; name: string; kind: string; members: { id: string; display_name: string }[] }
  > = {};
  allMembers.forEach((m) => {
    workspaceMap[m.workspace_id] ??= { ...m.workspaces, members: [] };
    workspaceMap[m.workspace_id].members.push({ id: m.id, display_name: m.display_name });
  });
  const myWorkspaces = Object.values(workspaceMap).filter((ws) =>
    myMembers.some((m) => m.workspace_id === ws.id)
  );

  const memberIdByWorkspaceId: Record<string, string> = {};
  myMembers.forEach((m) => { memberIdByWorkspaceId[m.workspace_id] = m.id; });

  const rawTasks: RawTask[] = assignments.map(({ member_sort_key, tasks: t }) => {
    const ws = workspaceMap[t.workspace_id] ?? { id: t.workspace_id, name: "Unknown", kind: "work" };
    const rule = t.task_rules;
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      due_at: t.due_at,
      completed_at: t.completed_at,
      workspace: { id: ws.id, name: ws.name, kind: ws.kind },
      member_sort_key,
      assignee_count: t.task_assignments.length,
      member_ids: t.task_assignments.map((a) => a.member_id),
      // Unordered, Postgres returns an updated row last, so ticking a subtask moved it.
      subtasks: [...t.subtasks]
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .map(({ id, title, completed_at, description, due_at }) => ({
          id, title, completed_at, description, due_at,
        })),
      // A paused rule still reaches the edit modal, so re-enabling it restores the schedule the
      // user set. Only `is_active` decides the badge and the toggle.
      recurrence: rule && {
        frequency: rule.frequency,
        intervalCount: rule.interval_count,
        firstRunAt: toLocalInputValue(rule.next_run_at),
        dueOffsetHours: rule.default_due_offset_hours,
      },
      recurring: rule?.is_active ?? false,
    };
  });

  const name = user?.user_metadata?.name || user?.email || "there";

  return (
    <TasksPageClient
      workspaces={myWorkspaces}
      currentMemberIds={myMemberIds}
      memberIdByWorkspaceId={memberIdByWorkspaceId}
      workspaceFilter={workspaceFilter}
      viewFilter={viewFilter}
      initialTasks={rawTasks}
      userName={name}
    />
  );
}
