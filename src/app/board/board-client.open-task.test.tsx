/**
 * Opening cards against the real edit modal. board-client.test.tsx stubs the modal out, which is
 * exactly what hid the bug here: the fault was in what the modal keeps when its task changes.
 */
jest.mock("./move-actions", () => ({
  moveTaskToColumn: jest.fn(),
  loadOlderDone: jest.fn(),
  loadTaskForEdit: jest.fn(),
}));
jest.mock("@/app/tasks/actions", () => ({
  updateTask: jest.fn().mockResolvedValue({ ok: true }),
  getTaskUpdates: jest.fn().mockResolvedValue({ ok: true, updates: [] }),
  addTaskUpdate: jest.fn(),
  addSubtask: jest.fn(),
  updateSubtask: jest.fn(),
  completeTask: jest.fn(),
  reopenTask: jest.fn(),
  deleteTask: jest.fn(),
  createTaskWithSubtasks: jest.fn(),
}));
jest.mock("@/app/tasks/recurring-actions", () => ({ setTaskRecurrence: jest.fn() }));
jest.mock("@/components/toaster", () => ({ toast: jest.fn() }));

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { RawTask } from "@/app/tasks/bucket-tasks";
import { updateTask } from "@/app/tasks/actions";
import { toast } from "@/components/toaster";
import { BoardClient } from "./board-client";
import type { BoardColumn, BoardTask } from "./group-columns";
import { loadOlderDone, loadTaskForEdit, moveTaskToColumn } from "./move-actions";

const WS = "a0000000-0000-4000-8000-000000000001";
const ALI = "b0000000-0000-4000-8000-000000000001";
const SAM = "b0000000-0000-4000-8000-000000000002";
const COL = "e0000000-0000-4000-8000-00000000000a";
const COL_DONE = "e0000000-0000-4000-8000-00000000000c";
const A = "c0000000-0000-4000-8000-000000000001";
const B = "c0000000-0000-4000-8000-000000000002";

const columns: BoardColumn[] = [
  { id: COL, workspaceId: WS, name: "Not Started", color: "tab20-grey", position: 1000, isDone: false },
  { id: COL_DONE, workspaceId: WS, name: "Completed", color: "tab20-green", position: 2000, isDone: true },
];

function card(id: string, title: string): BoardTask {
  return {
    id, title, dueAt: null, completedAt: null, workspaceId: WS, workspaceName: "Household",
    workspaceKind: "household", boardColumnId: COL, memberSortKey: 1000, assigneeCount: 1,
  };
}

function fullTask(id: string, title: string, memberId: string): RawTask {
  return {
    id, title, description: `${title} details`, due_at: null, completed_at: null,
    workspace: { id: WS, name: "Household", kind: "household" },
    member_sort_key: 1000, assignee_count: 1, member_ids: [memberId], subtasks: [], recurrence: null,
  };
}

const taskA = fullTask(A, "Call the plumber", ALI);
const taskB = fullTask(B, "Buy paint", SAM);

type Reply = Awaited<ReturnType<typeof loadTaskForEdit>>;
/** One entry per press, in order, so a test decides when each card's full row arrives. */
let replies: ((reply: Reply) => void)[];

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  replies = [];
  jest.mocked(loadTaskForEdit).mockImplementation(
    () => new Promise((resolve) => replies.push(resolve))
  );
  render(
    <BoardClient
      columns={columns}
      tasks={[card(A, "Call the plumber"), card(B, "Buy paint")]}
      memberIdByWorkspaceId={{ [WS]: ALI }}
      workspaceIds={[WS]}
      showWorkspace={false}
      workspaces={[
        {
          id: WS, name: "Household", kind: "household",
          members: [{ id: ALI, display_name: "Ali" }, { id: SAM, display_name: "Sam" }],
        },
      ]}
      currentMemberIds={[ALI]}
    />
  );
});

const press = (title: string) => fireEvent.click(screen.getByRole("heading", { name: title }));
const arrive = (index: number, task: RawTask) => act(async () => replies[index]({ ok: true, task }));

it("saves the second card's own values when it was pressed before the first had loaded", async () => {
  press("Call the plumber");
  press("Buy paint");
  await arrive(0, taskA);
  await arrive(1, taskB);

  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(updateTask).toHaveBeenCalled());
  expect(updateTask).toHaveBeenCalledWith(
    expect.objectContaining({
      taskId: B, title: "Buy paint", description: "Buy paint details", memberIds: [SAM],
    })
  );
});

it("opens only the card pressed last, whichever order the two arrive in", async () => {
  press("Call the plumber");
  press("Buy paint");

  await arrive(0, taskA);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await arrive(1, taskB);
  expect(screen.getByLabelText("Title")).toHaveValue("Buy paint");
});

it("keeps the second card's modal when the first card's slower load arrives after it", async () => {
  press("Call the plumber");
  press("Buy paint");
  await arrive(1, taskB);
  await arrive(0, taskA);

  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(updateTask).toHaveBeenCalled());
  expect(updateTask).toHaveBeenCalledWith(expect.objectContaining({ taskId: B, title: "Buy paint" }));
});

it("does not open a card over a dialog the user moved on to while it loaded", async () => {
  press("Call the plumber");
  fireEvent.click(screen.getByRole("button", { name: "Add a task to Not Started" }));
  await arrive(0, taskA);

  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.getByRole("dialog", { name: "New task" })).toBeInTheDocument();
});

it("leaves the next card's Move dialog open when an earlier, dismissed move finishes", async () => {
  let finish: (result: { ok: true }) => void = () => {};
  jest.mocked(moveTaskToColumn).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const openMove = (title: string) => {
    fireEvent.click(screen.getByRole("button", { name: `More actions for "${title}"` }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to column…" }));
  };

  openMove("Call the plumber");
  fireEvent.change(screen.getByLabelText("Move to column"), { target: { value: COL_DONE } });
  fireEvent.click(screen.getByRole("button", { name: "Move task" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  openMove("Buy paint");
  await act(async () => finish({ ok: true }));

  expect(within(screen.getByRole("dialog", { name: "Move task" })).getByText("Buy paint")).toBeInTheDocument();
});

describe("when the connection drops", () => {
  it("stops waiting for a card and says so", async () => {
    jest.mocked(loadTaskForEdit).mockRejectedValue(new Error("Failed to fetch"));

    press("Call the plumber");

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), "error"));
    expect(screen.getByRole("heading", { name: "Call the plumber" }).closest(".opacity-60")).toBeNull();
  });

  it("lets Show older be tried again", async () => {
    jest.mocked(loadOlderDone).mockRejectedValue(new Error("Failed to fetch"));

    fireEvent.click(screen.getByRole("button", { name: "Show older" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), "error"));
    expect(screen.getByRole("button", { name: "Show older" })).toHaveAttribute("aria-disabled", "false");
  });
});
