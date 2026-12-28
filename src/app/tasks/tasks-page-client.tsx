"use client";

import { useEffect, useOptimistic, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd";
import { Briefcase, House, LayoutGrid, ListTodo, Plus, Users } from "lucide-react";
import { ICON_SECONDARY, ICON_STROKE } from "@/components/icon";
import { NewTaskModal } from "./new-task-modal";
import { TabPill } from "./tab-pill";
import { instantTabProps, switchTab } from "./switch-tab";
import { TaskCard, EmptyState } from "@/components/task-card";
import { CompletedSection } from "./completed-section";
import { bucketTasks, type RawTask } from "./bucket-tasks";
import { EditTaskModal } from "./edit-task-modal";
import { reorderTask } from "./actions";
import { computeNeighborKeys } from "./reorder-helpers";
import { toast } from "@/components/toaster";

type WorkspaceMember = { id: string; display_name: string };
type Workspace = { id: string; name: string; kind: string; members: WorkspaceMember[] };

/** A tab switch re-reads the list behind it once it is this old, the grocery page's poll interval. */
const STALE_AFTER_MS = 20_000;

/**
 * Extracted from the component so it's testable by calling it directly with a fabricated
 * DropResult, rather than simulating real @hello-pangea/dnd pointer/keyboard sensor events —
 * the library's own tests take the same approach; its sensors aren't designed to be triggered
 * by synthetic DOM events.
 */
export function buildDragEndHandler({
  bucketsByKey,
  memberIdByWorkspaceId,
  setLocalTasks,
  onReorderError,
}: {
  // Keyed by droppableId ("Overdue" | "Today" | "Upcoming"). These must be the *rendered* arrays —
  // already filtered and already sorted by member_sort_key — because destination.index is an index
  // into the rendered list, not into the unsorted/unfiltered localTasks array.
  bucketsByKey: Record<string, RawTask[]>;
  memberIdByWorkspaceId: Record<string, string>;
  setLocalTasks: (updater: (prev: RawTask[]) => RawTask[]) => void;
  onReorderError: (message: string) => void;
}) {
  return async function onDragEnd(result: DropResult) {
    const { source, destination, draggableId } = result;
    if (!destination) return;
    if (source.droppableId !== destination.droppableId) return;
    if (source.index === destination.index) return;

    const bucket = bucketsByKey[source.droppableId];
    if (!bucket) return;
    const dragged = bucket.find((t) => t.id === draggableId);
    if (!dragged) return;

    const withoutDragged = bucket.filter((t) => t.id !== draggableId);
    const reordered = [
      ...withoutDragged.slice(0, destination.index),
      dragged,
      ...withoutDragged.slice(destination.index),
    ];
    const { prevKey, nextKey } = computeNeighborKeys(reordered, destination.index);

    const memberId = memberIdByWorkspaceId[dragged.workspace.id];
    if (!memberId) {
      onReorderError("Could not determine member for this task's workspace");
      return;
    }

    // Optimistic move: give the dragged task a synthetic sort key placed between its new
    // neighbors so bucketTasks()'s existing member_sort_key sort reflects the drop immediately,
    // before the server confirms. This is the single state update for the optimistic phase —
    // bucketTasks() re-sorts by member_sort_key on every render, so reassigning just this one
    // task's key is sufficient to move it; no manual array-splice-into-place is needed.
    //
    // Must stay in sync with reorderTask's key-assignment logic in actions.ts — the two compute
    // the same value, one optimistically on the client and one authoritatively on the server.
    const optimisticKey =
      prevKey !== null && nextKey !== null
        ? (prevKey + nextKey) / 2
        : prevKey !== null
          ? prevKey + 1000
          : nextKey !== null
            ? nextKey - 1000
            : dragged.member_sort_key;
    setLocalTasks((prev) =>
      prev.map((t) => (t.id === draggableId ? { ...t, member_sort_key: optimisticKey } : t))
    );

    const res = await reorderTask({ taskId: draggableId, memberId, prevKey, nextKey });

    if (!res.ok) {
      // Roll back only the dragged task's key. Replacing the whole array with a pre-drag snapshot
      // would erase any task optimistically created during the await.
      setLocalTasks((prev) =>
        prev.map((t) =>
          t.id === draggableId ? { ...t, member_sort_key: dragged.member_sort_key } : t
        )
      );
      onReorderError(res.error ?? "Failed to reorder task");
    }
  };
}

/** The one optimistic update this page renders ahead of the server: a temp row for a task being
 *  added. (Checking a task complete/reopen is optimistic too, but flipped locally in TaskCard —
 *  see its own useOptimistic — since that is purely the checkbox's own visual state.) */
type OptimisticTaskAction = { type: "add"; task: RawTask };

function applyOptimisticTaskAction(state: RawTask[], action: OptimisticTaskAction): RawTask[] {
  switch (action.type) {
    case "add":
      return [...state, action.task];
  }
}

function SidebarLink({
  href,
  icon,
  label,
  active,
  instant,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  instant?: boolean;
}) {
  return (
    <Link
      href={href}
      {...(instant && instantTabProps(href))}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2 min-h-11 px-2 rounded-sm text-sm font-medium ${
        active
          ? "bg-(--color-accent-subtle) text-(--color-accent-text)"
          : "text-(--color-text-secondary) hover:bg-(--color-accent-subtle)/50"
      }`}
    >
      {icon}
      {label}
    </Link>
  );
}

export function TasksPageClient({
  workspaces,
  currentMemberIds,
  memberIdByWorkspaceId,
  initialTasks,
  userName,
}: {
  workspaces: Workspace[];
  currentMemberIds: string[];
  memberIdByWorkspaceId: Record<string, string>; // drag-to-reorder, and the edit modal's workspace move
  initialTasks: RawTask[];
  userName?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspaceFilter = searchParams.get("workspace");
  const viewFilter = searchParams.get("view");
  const [modalOpen, setModalOpen] = useState(false);
  const [localTasks, setLocalTasks] = useState<RawTask[]>(initialTasks);
  const [editingTask, setEditingTask] = useState<RawTask | null>(null);

  // `optimisticTasks` overlays a temp row for a task being added on top of `localTasks`. React
  // drops the dispatched entry the moment the transition that dispatched it settles — success or
  // failure — unless `localTasks` itself was updated to match by then, which is exactly the
  // rollback/reconcile behaviour the add needs: a failure reverts on its own, and a success is
  // reconciled by the revalidation-driven `localTasks` update below landing before (or as) the
  // transition ends.
  const [optimisticTasks, dispatchOptimisticTask] = useOptimistic(
    localTasks,
    applyOptimisticTaskAction
  );

  // Server data is the source of truth: once a revalidation delivers a new list, the optimistic
  // overlay is dropped. Adjusting during render rather than in an effect avoids the extra pass that
  // renders stale rows first (react-hooks/set-state-in-effect).
  const [syncedFrom, setSyncedFrom] = useState(initialTasks);
  if (syncedFrom !== initialTasks) {
    setSyncedFrom(initialTasks);
    setLocalTasks(initialTasks);
  }

  // Switching used to reload the page, which is how a partner's change showed up without leaving it.
  // Offline, a refresh would replace the app with the browser's error page (see ResumeRefresh).
  const receivedAt = useRef(0);
  useEffect(() => {
    receivedAt.current = Date.now();
  }, [initialTasks]);
  useEffect(() => {
    if (navigator.onLine && Date.now() - receivedAt.current > STALE_AFTER_MS) router.refresh();
  }, [workspaceFilter, viewFilter, router]);

  const hasWorkspace = workspaces.length > 0;

  function handleTaskCreated(task: RawTask) {
    dispatchOptimisticTask({ type: "add", task });
  }

  function handleReorderError(message: string) {
    toast(message, "error");
  }

  // A task only exists in `optimisticTasks` and not yet in `localTasks` while its add is still in
  // flight — the same distinction `optimisticTaskIds` used to track by hand.
  function isOptimistic(taskId: string): boolean {
    return !localTasks.some((t) => t.id === taskId);
  }

  // assign_task_member (migration 009) appends a new assignment at max(member_sort_key) + 1000, so
  // the optimistic row's key is computed the same way here — off `optimisticTasks` rather than
  // `localTasks`, so a second add started before the first one's revalidation lands still appends
  // after it instead of colliding on the same key.
  const nextSortKey =
    optimisticTasks.length > 0
      ? Math.max(...optimisticTasks.map((t) => t.member_sort_key)) + 1000
      : 0;

  const filtered = optimisticTasks.filter((t) => {
    if (workspaceFilter && t.workspace.kind !== workspaceFilter) return false;
    if (viewFilter === "shared" && t.assignee_count <= 1) return false;
    return true;
  });

  const { overdue, today, upcoming, completed } = bucketTasks(filtered);
  const hasAnyTasks = overdue.length + today.length + upcoming.length + completed.length > 0;
  // `hasAnyTasks` is computed from the *filtered* list, so an empty "Shared" tab used to render the
  // same "No tasks yet. Add one to get started." as a genuinely empty account. Distinguish them.
  const isFiltered = Boolean(workspaceFilter || viewFilter);
  const emptyVariant = !hasAnyTasks && isFiltered && optimisticTasks.length > 0 ? "no-matches" : "no-tasks";

  return (
    <>
      {/* Tab strip — small screens only */}
      <div className="flex md:hidden items-center gap-2 overflow-x-auto px-4 py-2 border-b border-(--color-border) bg-(--color-surface)">
        <button
          onClick={() => setModalOpen(true)}
          disabled={!hasWorkspace}
          className="shrink-0 whitespace-nowrap flex items-center gap-1 min-h-11 px-3 rounded-full text-sm font-medium bg-(--color-accent) text-(--color-text-on-accent) hover:bg-(--color-accent-hover) transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Plus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />
          New task
        </button>
        <TabPill href="/tasks" label="My tasks" instant />
        <TabPill href="/tasks?view=shared" label="Shared" matchKey="view" matchValue="shared" instant />
        {workspaces.map((ws) => (
          <TabPill
            key={ws.id}
            href={`/tasks?workspace=${ws.kind}`}
            label={ws.name}
            matchKey="workspace"
            matchValue={ws.kind}
            instant
          />
        ))}
      </div>

      {/* Shared modal */}
      <NewTaskModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        workspaces={workspaces}
        currentMemberIds={currentMemberIds}
        onTaskCreated={handleTaskCreated}
        nextSortKey={nextSortKey}
      />

      {editingTask && (
        <EditTaskModal
          open={!!editingTask}
          task={editingTask}
          workspaces={workspaces}
          memberIdByWorkspaceId={memberIdByWorkspaceId}
          onClose={() => setEditingTask(null)}
        />
      )}

      {/*
        Height is the viewport minus the nav, not a full dvh. `min-h-dvh` sat below a 52px nav
        inside a padded wrapper, so the page always overflowed by at least the nav height plus the
        padding — even with no tasks — and the sidebar's last item fell below the fold.
      */}
      <div className="flex min-h-[calc(100dvh-var(--nav-height)-env(safe-area-inset-top)-env(safe-area-inset-bottom))]">
        {/* Sidebar — medium screens and up */}
        <aside className="hidden md:flex w-[200px] flex-col bg-(--color-surface) border-r border-(--color-border) p-3 flex-shrink-0">
          <button
            onClick={() => setModalOpen(true)}
            disabled={!hasWorkspace}
            className="mb-4 w-full flex items-center justify-center gap-1.5 min-h-11 bg-(--color-accent) hover:bg-(--color-accent-hover) text-(--color-text-on-accent) text-sm font-medium rounded-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />
            New task
          </button>

          <p className="text-2xs font-semibold uppercase tracking-widest text-(--color-text-muted) px-2 mb-1">
            Views
          </p>
          <SidebarLink
            href="/tasks"
            active={!workspaceFilter && !viewFilter}
            instant
            icon={<ListTodo size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />}
            label="My tasks"
          />
          <SidebarLink
            href="/tasks?view=shared"
            active={viewFilter === "shared"}
            instant
            icon={<Users size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />}
            label="Shared"
          />

          <p className="text-2xs font-semibold uppercase tracking-widest text-(--color-text-muted) px-2 mb-1 mt-4">
            Spaces
          </p>
          {workspaces.map((ws) => (
            <SidebarLink
              key={ws.id}
              href={`/tasks?workspace=${ws.kind}`}
              active={workspaceFilter === ws.kind}
              instant
              icon={
                ws.kind === "household" ? (
                  <House size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />
                ) : (
                  <Briefcase size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />
                )
              }
              label={ws.name}
            />
          ))}
          <SidebarLink
            href="/workspaces"
            icon={<LayoutGrid size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />}
            label="Workspaces"
          />
        </aside>

        <main className="flex-1 p-6 overflow-auto">
          {workspaces.length === 0 && (
            <div className="mb-6 rounded-sm border border-(--color-accent-text) bg-(--color-accent-subtle) px-4 py-3">
              <p className="text-sm text-(--color-accent-text)">
                You&apos;re not in any workspace yet.{" "}
                <a
                  href="/workspaces"
                  className="font-semibold underline hover:opacity-80 transition-opacity duration-150"
                >
                  Browse workspaces
                </a>
              </p>
            </div>
          )}

          {userName && (
            <>
              <h2 className="text-xl font-semibold tracking-tight mb-1">Hello, {userName}</h2>
              <p className="text-sm text-(--color-text-secondary) mb-6">Here are your tasks.</p>
            </>
          )}

          {!hasAnyTasks ? (
            <EmptyState
              variant={emptyVariant}
              onClearFilter={emptyVariant === "no-matches" ? () => switchTab("/tasks") : undefined}
            />
          ) : (
            <>
              <DragDropContext
                onDragEnd={buildDragEndHandler({
                  bucketsByKey: { Overdue: overdue, Today: today, Upcoming: upcoming },
                  memberIdByWorkspaceId,
                  setLocalTasks,
                  onReorderError: handleReorderError,
                })}
              >
                {(
                  [
                    { key: "Overdue", tasks: overdue },
                    { key: "Today", tasks: today },
                    { key: "Upcoming", tasks: upcoming },
                  ] as const
                ).map(({ key, tasks: sectionTasks }) => {
                  if (!sectionTasks.length) return null;
                  return (
                    <div key={key} className="mb-6">
                      <p className="text-2xs font-semibold uppercase tracking-widest text-(--color-text-muted) mb-2">
                        {key}
                      </p>
                      {/* type={key} makes dnd treat each bucket as its own drag universe, so a
                          foreign bucket never renders as a valid drop target mid-drag. */}
                      <Droppable droppableId={key} type={key}>
                        {(provided) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.droppableProps}
                            className="flex flex-col gap-1.5"
                          >
                            {sectionTasks.map((task, index) => (
                              <Draggable
                                key={task.id}
                                draggableId={task.id}
                                index={index}
                                isDragDisabled={isOptimistic(task.id)}
                                // The drag handle is a real <button> (needed for its own
                                // aria-label/44px hit target), and the library refuses to start a
                                // drag from any native interactive element (button/input/etc)
                                // unless this is set — otherwise Space silently no-ops instead of
                                // lifting, since tryGetLock's isEventInInteractiveElement check
                                // rejects the lock before it ever reaches our onDragEnd.
                                disableInteractiveElementBlocking
                              >
                                {(dragProvided) => (
                                  <div
                                    ref={dragProvided.innerRef}
                                    {...dragProvided.draggableProps}
                                    className={isOptimistic(task.id) ? "opacity-40" : undefined}
                                  >
                                    <TaskCard
                                      taskId={task.id}
                                      title={task.title}
                                      deadline={task.deadlineLabel}
                                      deadlineVariant={task.deadlineVariant}
                                      workspace={task.workspace.name}
                                      shared={task.shared}
                                      recurring={task.recurring}
                                      subtasks={task.subtasks}
                                      onEdit={() => setEditingTask(task)}
                                      dragHandleProps={dragProvided.dragHandleProps ?? undefined}
                                    />
                                  </div>
                                )}
                              </Draggable>
                            ))}
                            {provided.placeholder}
                          </div>
                        )}
                      </Droppable>
                    </div>
                  );
                })}
              </DragDropContext>
              <CompletedSection
                tasks={completed.map((t) => ({
                  taskId: t.id,
                  title: t.title,
                  deadline: t.deadlineLabel,
                  deadlineVariant: t.deadlineVariant,
                  workspace: t.workspace.name,
                  shared: t.shared,
                  completed: true as const,
                }))}
              />
            </>
          )}
        </main>
      </div>
    </>
  );
}
