"use client";

import { useEffect, useState, useTransition, useRef } from "react";
import { Circle, X } from "lucide-react";
import { ICON_SECONDARY, ICON_STROKE } from "@/components/icon";
import { createTaskWithSubtasks } from "./actions";
import { createTaskWithSubtasksSchema } from "./schemas";
import { toast } from "../../components/toaster";
import { Dialog } from "@/components/dialog";
import { DictationTextarea } from "@/components/dictation-textarea";
import { useDictation } from "@/lib/use-dictation";
import type { RawTask } from "./bucket-tasks";
import { TaskFields, type Workspace } from "./task-fields";
import type { RecurrenceValue } from "./recurrence-time";

type SubtaskRow = { title: string; dueAt: string; description: string };

export function NewTaskModal({
  open,
  onClose,
  workspaces,
  currentMemberIds,
  onTaskCreated,
  onTaskError,
  initialWorkspaceId,
  boardColumnId,
  nextSortKey,
}: {
  open: boolean;
  onClose: () => void;
  workspaces: Workspace[];
  currentMemberIds: string[];
  onTaskCreated?: (task: RawTask) => void;
  onTaskError?: (taskId: string) => void;
  /** Preselects the workspace. The board opens this from a column, which belongs to one. */
  initialWorkspaceId?: string;
  /**
   * The board column to create the task in. Sent only while the workspace picker still shows
   * `initialWorkspaceId`: a column belongs to one workspace, so switching workspace mid-form makes
   * it meaningless and the server would fall back to the leftmost column anyway.
   */
  boardColumnId?: string;
  /**
   * Sort key for the optimistic row, so it lands where the real one will. assign_task_member
   * (migration 009) always appends at max(member_sort_key) + 1000 for the assignee, so the caller
   * passes that same computed value. Falls back to 0 for a caller with no list to measure against
   * (the board does not wire optimistic add at all today).
   */
  nextSortKey?: number;
}) {
  const firstWorkspace = workspaces.find((w) => w.id === initialWorkspaceId) ?? workspaces[0];
  const getInitialMembers = (wsId: string) =>
    workspaces.find((w) => w.id === wsId)?.members
      .filter((m) => currentMemberIds.includes(m.id))
      .map((m) => m.id) ?? [];

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [workspaceId, setWorkspaceId] = useState(firstWorkspace?.id ?? "");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(
    getInitialMembers(firstWorkspace?.id ?? "")
  );
  const [subtaskRows, setSubtaskRows] = useState<SubtaskRow[]>([]);
  const [recurrence, setRecurrence] = useState<RecurrenceValue | null>(null);
  const [, startTransition] = useTransition();
  const [formError, setFormError] = useState("");
  const lastSubtaskRef = useRef<HTMLInputElement>(null);
  // One recognizer for the whole form: the task details field and every subtask's details field
  // share it, and claiming it from one field releases whichever held it.
  const dictation = useDictation();
  const { stop: stopDictation } = dictation;

  // /tasks keeps this component mounted while it is closed, so without this a session left running
  // by Cancel or Escape holds the microphone open with no visible control to stop it.
  useEffect(() => {
    if (!open) stopDictation();
  }, [open, stopDictation]);

  function handleWorkspaceChange(id: string) {
    setWorkspaceId(id);
    setSelectedMemberIds(getInitialMembers(id));
  }

  function toggleMember(id: string) {
    setSelectedMemberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function addSubtaskRow() {
    setSubtaskRows((prev) => [...prev, { title: "", dueAt: "", description: "" }]);
    setTimeout(() => lastSubtaskRef.current?.focus(), 0);
  }

  function updateSubtask(index: number, field: keyof SubtaskRow, value: string) {
    setSubtaskRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  }

  function removeSubtask(index: number) {
    setSubtaskRows((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSubtaskKeyDown(e: React.KeyboardEvent, rowTitle: string) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (rowTitle.trim()) addSubtaskRow();
    }
  }

  function resetForm() {
    // The fields a session could be dictating into are about to be cleared, so end it here rather
    // than leaving the recognizer live against a form that no longer exists on screen.
    dictation.stop();
    setTitle("");
    setDescription("");
    setDueAt("");
    setWorkspaceId(firstWorkspace?.id ?? "");
    setSelectedMemberIds(getInitialMembers(firstWorkspace?.id ?? ""));
    setSubtaskRows([]);
    setRecurrence(null);
    setFormError("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // Same schema the action parses, so the optimistic task below can never be one the server is
    // about to reject.
    const parsed = createTaskWithSubtasksSchema.safeParse({
      title,
      description: description.trim() || undefined,
      dueAt: dueAt || undefined,
      workspaceId,
      memberIds: selectedMemberIds,
      subtasks: subtaskRows
        .filter((r) => r.title.trim())
        .map((r) => ({
          title: r.title,
          dueAt: r.dueAt || undefined,
          description: r.description.trim() || undefined,
        })),
      recurrence: recurrence
        ? { ...recurrence, dueOffsetHours: recurrence.dueOffsetHours ?? undefined, isActive: true }
        : undefined,
      boardColumnId: boardColumnId && workspaceId === initialWorkspaceId ? boardColumnId : undefined,
    });

    if (!parsed.success) {
      // Inline, not a toast: the toaster is a plain fixed div, not part of the dialog's own
      // top layer, so while this modal is open (native <dialog>.showModal()) a toast fired here
      // would be inert — unfocusable and unclickable — because the open dialog makes everything
      // else in the document inert, popovers included. See docs/audit findings, phase 04.
      setFormError(parsed.error.issues[0].message);
      return;
    }
    setFormError("");

    const input = parsed.data;
    const tempId = crypto.randomUUID();
    const ws = workspaces.find((w) => w.id === input.workspaceId)!;

    // Build optimistic RawTask
    const optimisticTask: RawTask = {
      id: tempId,
      title: input.title,
      due_at: input.dueAt ? `${input.dueAt}T00:00:00Z` : null,
      completed_at: null,
      workspace: { id: ws.id, name: ws.name, kind: ws.kind },
      member_sort_key: nextSortKey ?? 0,
      assignee_count: input.memberIds.length,
      member_ids: input.memberIds,
      subtasks: [],
      recurring: recurrence !== null,
      recurrence,
    };

    // Close modal, reset form, toast — none of this needs to wait on the server.
    resetForm();
    onClose();
    toast("Task created");

    startTransition(async () => {
      // `onTaskCreated` dispatches a React `useOptimistic` update in the parent. That dispatch has
      // to happen inside the same transition as the awaited call below: useOptimistic discards an
      // optimistic entry the instant its own transition settles, so firing it in a separate,
      // synchronous transition (as before) would make the temp row vanish before the server ever
      // responded, rather than staying until this transition — success or failure — concludes it.
      onTaskCreated?.(optimisticTask);
      const result = await createTaskWithSubtasks(input);

      if (!result.ok) {
        // Roll the optimistic row back out of the list — it was never persisted.
        onTaskError?.(tempId);
        toast(result.error, "error");
        return;
      }

      if (result.subtaskErrors > 0) {
        toast(`Task created, but ${result.subtaskErrors} subtask(s) could not be saved`, "warning");
      }

      // The task is kept even when its schedule fails to write (see createTaskWithSubtasks), so
      // "Task created" alone would leave the user believing a recurrence exists that never will.
      if (result.recurrenceFailed) {
        toast("Task created, but the repeat schedule could not be saved", "warning");
      }
    });
  }

  if (!open) return null;

  if (workspaces.length === 0) {
    return (
      <Dialog
        open={open}
        onClose={onClose}
        className="rounded-lg border border-(--color-border) bg-(--color-surface) shadow-xl p-6 w-full max-w-sm text-center backdrop:bg-(--color-scrim)"
      >
        <p className="text-sm text-(--color-text-secondary) mb-4">
          You must join a workspace before creating tasks.
        </p>
        <a
          href="/workspaces"
          className="text-sm font-medium text-(--color-accent) hover:underline"
        >
          Go to Workspaces
        </a>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      initialFocusSelector="input[type=text]"
      ariaLabelledBy="new-task-modal-title"
    >
      <h3 id="new-task-modal-title" className="text-base font-semibold mb-4">New task</h3>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <TaskFields
            idPrefix="new-task"
            title={title}
            onTitleChange={setTitle}
            description={description}
            onDescriptionChange={setDescription}
            dueAt={dueAt}
            onDueAtChange={setDueAt}
            workspaces={workspaces}
            workspaceId={workspaceId}
            onWorkspaceChange={handleWorkspaceChange}
            selectedMemberIds={selectedMemberIds}
            onToggleMember={toggleMember}
            // Nothing here waits on a save: submitting empties and closes the form at once, so by
            // the time it is on screen again it belongs to the next task.
            disabled={false}
            dictation={dictation}
            recurrence={recurrence}
            // A new task has no prior rule to remember, so unlike the edit modal there is nothing
            // gained by keeping `recurrence` around once the toggle turns off — clearing it here
            // is what makes `recurrenceEnabled` collapse back to the simple `recurrence !== null`
            // this modal used before Repeats existed.
            recurrenceEnabled={recurrence !== null}
            onRecurrenceChange={setRecurrence}
            onRecurrenceEnabledChange={(enabled) => {
              if (!enabled) setRecurrence(null);
            }}
          />

          {/*
            Not a <label>: this heads a repeating group of rows whose own fields carry aria-labels,
            so there is no single control for it to point at.
          */}
          <div>
            <p className="block text-xs text-(--color-text-muted) mb-2">
              Subtasks
            </p>
            <div className="flex flex-col gap-1">
              {/*
                A subtask is a two-line block at every width, not one row. Title, details, date and
                remove used to be promoted onto a single flex row at `sm` and up (via `sm:contents`),
                and three text fields plus a date picker do not fit the dialog's 448px: the date
                input holds its intrinsic ~140px, so the details textarea collapsed to roughly one
                character and could not be typed into. Details now owns a full-width line.
              */}
              {subtaskRows.map((row, i) => (
                <div
                  key={i}
                  className="flex flex-col gap-2 rounded-sm border border-(--color-border) p-2"
                >
                  <div className="flex items-center gap-2">
                    <Circle
                      size={ICON_SECONDARY}
                      strokeWidth={ICON_STROKE}
                      className="text-(--color-text-muted) shrink-0"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      placeholder="Subtask title"
                      aria-label={`Subtask ${i + 1} title`}
                      value={row.title}
                      onChange={(e) => updateSubtask(i, "title", e.target.value)}
                      onKeyDown={(e) => handleSubtaskKeyDown(e, row.title)}
                      ref={i === subtaskRows.length - 1 ? lastSubtaskRef : undefined}
                      className="min-h-11 flex-1 min-w-0 border border-(--color-border) rounded-sm px-2 py-1 text-sm bg-transparent disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => removeSubtask(i)}
                      aria-label={`Remove subtask ${i + 1}`}
                      className="shrink-0 w-11 h-11 flex items-center justify-center text-(--color-text-muted) hover:text-(--color-text-primary) disabled:opacity-50"
                    >
                      <X size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                    <DictationTextarea
                      field={`subtask-${i}`}
                      dictation={dictation}
                      // Not "Dictate subtask N details": that string contains the field's own
                      // label, so any substring-matching label query resolves to both controls.
                      dictateLabel={`Dictate details for subtask ${i + 1}`}
                      placeholder="Details…"
                      aria-label={`Subtask ${i + 1} details`}
                      value={row.description}
                      onChange={(value) => updateSubtask(i, "description", value)}
                      rows={2}
                      wrapperClassName="w-full sm:flex-1 min-w-0"
                      className="min-h-11 w-full border border-(--color-border) rounded-sm px-2 py-1 text-xs bg-transparent resize-none disabled:opacity-50"
                    />
                    <input
                      type="date"
                      aria-label={`Subtask ${i + 1} due date`}
                      value={row.dueAt}
                      onChange={(e) => updateSubtask(i, "dueAt", e.target.value)}
                      // Safari renders a date input without a picker glyph and sizes it to its own
                      // text: at `text-xs` it came out 96px, narrower than the value it holds. The
                      // explicit floor keeps it legible in every engine.
                      className="min-h-11 w-full sm:w-auto sm:shrink-0 min-w-[9rem] border border-(--color-border) rounded-sm px-2 py-1 text-xs bg-(--color-surface) disabled:opacity-50"
                    />
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={addSubtaskRow}
              className="mt-1 inline-flex items-center min-h-11 text-sm text-(--color-accent) hover:underline disabled:opacity-50"
            >
              + Add subtask
            </button>
          </div>

          {formError && (
            <p role="alert" className="rounded-sm bg-(--color-danger-surface) px-3 py-2 text-sm text-(--color-danger-text)">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-4 py-2 text-sm rounded-sm border border-(--color-border) hover:bg-(--color-accent-subtle) transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || selectedMemberIds.length === 0}
              className="min-h-11 px-4 py-2 text-sm font-medium rounded-sm bg-(--color-accent) text-(--color-text-on-accent) hover:bg-(--color-accent-hover) disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Add task
            </button>
          </div>
        </form>
    </Dialog>
  );
}
