import { act, render, screen } from "@testing-library/react";
import { TabPill } from "./tab-pill";
import { TasksPageClient } from "./tasks-page-client";

const refresh = jest.fn();
const router = { refresh };
let mockSearch = "";
jest.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
jest.mock("./actions", () => ({ reorderTask: jest.fn() }));
jest.mock("./new-task-modal", () => ({ NewTaskModal: () => null }));
jest.mock("./edit-task-modal", () => ({ EditTaskModal: () => null }));

const page = (initialTasks: never[] = []) => (
  <TasksPageClient workspaces={[]} currentMemberIds={[]} memberIdByWorkspaceId={{}} initialTasks={initialTasks} />
);

/** What Next does after pushState: useSearchParams reports the new URL. */
function openTab(rerender: (ui: React.ReactElement) => void, search: string, tasks: never[]) {
  mockSearch = search;
  rerender(page(tasks));
}

beforeEach(() => {
  mockSearch = "";
  refresh.mockClear();
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("marks the open tab for screen readers, on pills the server renders too", () => {
  mockSearch = "tab=board";
  render(
    <>
      <TabPill href="/settings?tab=board" label="Board" matchKey="tab" matchValue="board" />
      <TabPill href="/settings?tab=profile" label="Profile" matchKey="tab" matchValue="profile" />
    </>
  );
  expect(screen.getByRole("link", { name: "Board" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Profile" })).not.toHaveAttribute("aria-current");
});

it("re-reads the list on a switch only once it is older than 20 seconds", () => {
  const tasks: never[] = [];
  const { rerender } = render(page(tasks));
  act(() => jest.advanceTimersByTime(19_000));
  openTab(rerender, "view=shared", tasks);
  expect(refresh).not.toHaveBeenCalled();

  act(() => jest.advanceTimersByTime(2_000));
  rerender(page(tasks));
  expect(refresh).not.toHaveBeenCalled();
  openTab(rerender, "", tasks);
  expect(refresh).toHaveBeenCalledTimes(1);

  // A new list from the server starts the clock again.
  const fresh: never[] = [];
  rerender(page(fresh));
  openTab(rerender, "view=shared", fresh);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("does not re-read while offline, when Next would answer with a full page load", () => {
  jest.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const tasks: never[] = [];
  const { rerender } = render(page(tasks));
  act(() => jest.advanceTimersByTime(60_000));
  openTab(rerender, "view=shared", tasks);
  expect(refresh).not.toHaveBeenCalled();
});
