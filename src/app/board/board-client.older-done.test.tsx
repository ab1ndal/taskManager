/** Cards loaded by "Show older": they live outside the server's own list, but must act like any other. */
jest.mock("./move-actions", () => ({
  moveTaskToColumn: jest.fn(),
  loadOlderDone: jest.fn(),
  loadTaskForEdit: jest.fn(),
}));
jest.mock("@/app/tasks/edit-task-modal", () => ({ EditTaskModal: () => null }));
jest.mock("@/app/tasks/new-task-modal", () => ({ NewTaskModal: () => null }));
jest.mock("@/components/toaster", () => ({ toast: jest.fn() }));
jest.mock("@/app/tasks/actions", () => ({
  completeTask: jest.fn(),
  reopenTask: jest.fn(),
  deleteTask: jest.fn(),
}));

/** The library's sensors ignore synthetic events, so the drop is delivered by hand. */
let drop: (result: Partial<DropResult>) => Promise<void>;
jest.mock("@hello-pangea/dnd", () => {
  const actual = jest.requireActual("@hello-pangea/dnd");
  return {
    ...actual,
    DragDropContext: (props: DragDropContextProps) => {
      drop = async (result) => props.onDragEnd(result as DropResult, {} as ResponderProvided);
      return <actual.DragDropContext {...props} />;
    },
  };
});

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { DragDropContextProps, DropResult, ResponderProvided } from "@hello-pangea/dnd";

import { deleteTask } from "@/app/tasks/actions";
import { toast } from "@/components/toaster";
import { BoardClient } from "./board-client";
import type { BoardColumn, BoardTask } from "./group-columns";
import { loadOlderDone, moveTaskToColumn } from "./move-actions";

const WS = "a0000000-0000-4000-8000-000000000001";
const ME = "b0000000-0000-4000-8000-000000000001";
const COL_TODO = "e0000000-0000-4000-8000-00000000000a";
const COL_DONE = "e0000000-0000-4000-8000-00000000000c";
const OLD = "c0000000-0000-4000-8000-00000000000a";
const OLDEST = "c0000000-0000-4000-8000-00000000000b";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const columns: BoardColumn[] = [
  { id: COL_TODO, workspaceId: WS, name: "Not Started", color: "tab20-grey", position: 1000, isDone: false },
  { id: COL_DONE, workspaceId: WS, name: "Completed", color: "tab20-green", position: 2000, isDone: true },
];

const reopened: BoardTask = {
  id: OLD, title: "Old job", dueAt: null, completedAt: null, workspaceId: WS, workspaceName: "Household",
  workspaceKind: "household", boardColumnId: COL_TODO, memberSortKey: 500, assigneeCount: 1,
};

const board = (tasks: BoardTask[]) => (
  <BoardClient
    columns={columns}
    tasks={tasks}
    memberIdByWorkspaceId={{ [WS]: ME }}
    workspaceIds={[WS]}
    showWorkspace={false}
    workspaces={[{ id: WS, name: "Household", kind: "household", members: [{ id: ME, display_name: "Ali" }] }]}
    currentMemberIds={[ME]}
  />
);

const titlesIn = (column: string) =>
  within(screen.getByRole("region", { name: new RegExp(`^${column}, `) }))
    .queryAllByRole("heading", { level: 3 })
    .map((heading) => heading.textContent);

/** Renders an empty board and expands Done to two month-old cards. */
async function renderExpanded() {
  const row = { dueAt: null, workspaceId: WS, boardColumnId: COL_DONE, memberSortKey: 500 };
  jest.mocked(loadOlderDone).mockResolvedValue({
    ok: true,
    hasMore: false,
    tasks: [
      { ...row, id: OLD, title: "Old job", completedAt: daysAgo(30) },
      { ...row, id: OLDEST, title: "Oldest job", completedAt: daysAgo(40) },
    ],
  });
  const view = render(board([]));
  fireEvent.click(screen.getByRole("button", { name: "Show older" }));
  await screen.findByRole("heading", { name: "Old job" });
  return view;
}

const dragOldJobOut = {
  draggableId: OLD,
  source: { droppableId: "completed", index: 0 },
  destination: { droppableId: "not started", index: 0 },
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = jest.fn();
});

beforeEach(() => jest.clearAllMocks());

it("shows a reopened card only in the column it moved to once the board refreshes", async () => {
  const { rerender } = await renderExpanded();

  rerender(board([reopened]));

  expect(titlesIn("Not Started")).toEqual(["Old job"]);
  expect(titlesIn("Completed")).toEqual(["Oldest job"]);
});

it("does not bring the finished copy back when a reopened card later leaves the board", async () => {
  const { rerender } = await renderExpanded();

  rerender(board([reopened]));
  rerender(board([]));

  expect(titlesIn("Completed")).toEqual(["Oldest job"]);
});

it("moves the card as soon as it is dropped, before the server answers", async () => {
  jest.mocked(moveTaskToColumn).mockReturnValue(new Promise(() => {}));
  await renderExpanded();

  await act(async () => void drop(dragOldJobOut));

  expect(titlesIn("Not Started")).toEqual(["Old job"]);
  expect(titlesIn("Completed")).toEqual(["Oldest job"]);
});

it("puts the card back where it was when the server refuses the drop", async () => {
  jest.mocked(moveTaskToColumn).mockResolvedValue({ ok: false, error: "Nope" });
  await renderExpanded();

  await act(() => drop(dragOldJobOut));

  expect(moveTaskToColumn).toHaveBeenCalled();
  expect(titlesIn("Not Started")).toEqual([]);
  expect(titlesIn("Completed")).toEqual(["Old job", "Oldest job"]);
});

it("puts the card back when the drop never reaches the server", async () => {
  jest.mocked(moveTaskToColumn).mockRejectedValue(new Error("Failed to fetch"));
  await renderExpanded();

  await act(() => drop(dragOldJobOut));

  expect(titlesIn("Completed")).toEqual(["Old job", "Oldest job"]);
  expect(toast).toHaveBeenCalledWith(expect.any(String), "error");
});

it("removes the card once it has been deleted", async () => {
  jest.mocked(deleteTask).mockResolvedValue({ ok: true });
  await renderExpanded();

  fireEvent.click(screen.getByRole("button", { name: 'More actions for "Old job"' }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  // `hidden: true` because jsdom has no showModal; same as board-card.test.tsx.
  fireEvent.click(screen.getByRole("button", { name: 'Confirm delete "Old job"', hidden: true }));

  await waitFor(() => expect(deleteTask).toHaveBeenCalledWith(OLD));
  await waitFor(() => expect(titlesIn("Completed")).toEqual(["Oldest job"]));
});
