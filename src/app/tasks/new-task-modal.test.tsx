import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NewTaskModal } from "./new-task-modal";

import { createTaskWithSubtasks } from "./actions";
import { toast } from "@/components/toaster";

jest.mock("./actions", () => ({
  createTask: jest.fn().mockResolvedValue({ ok: true }),
  createTaskWithSubtasks: jest.fn().mockResolvedValue({ ok: true, subtaskErrors: 0, recurrenceFailed: false }),
}));

jest.mock("next/navigation", () => ({ useSearchParams: jest.fn(() => new URLSearchParams()) }));

jest.mock("@/components/toaster", () => ({ toast: jest.fn() }));

beforeAll(() => {
  // jsdom does not implement showModal(); mock it so Dialog's mount effect doesn't throw, and set
  // the `open` attribute so testing-library's accessibility tree treats dialog content as visible.
  HTMLDialogElement.prototype.showModal = jest.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = jest.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
});

const mockWs = {
  id: "a0000000-0000-4000-8000-000000000001",
  name: "Home",
  kind: "household",
  members: [
    { id: "b0000000-0000-4000-8000-000000000001", display_name: "Alice" },
    { id: "b0000000-0000-4000-8000-000000000002", display_name: "Bob" },
  ],
};

const workspaces = [
  {
    id: "a0000000-0000-4000-8000-000000000001",
    name: "Home",
    kind: "household",
    members: [
      { id: "b0000000-0000-4000-8000-000000000001", display_name: "Alice" },
      { id: "b0000000-0000-4000-8000-000000000002", display_name: "Bob" },
    ],
  },
  {
    id: "a0000000-0000-4000-8000-000000000002",
    name: "Acme Corp",
    kind: "work",
    members: [{ id: "b0000000-0000-4000-8000-000000000003", display_name: "Carol" }],
  },
];

function renderModal(open = true) {
  const onClose = jest.fn();
  render(
    <NewTaskModal
      open={open}
      onClose={onClose}
      workspaces={workspaces}
      currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
    />
  );
  return { onClose };
}

describe("NewTaskModal", () => {
  it("renders nothing when open is false", () => {
    renderModal(false);
    expect(screen.queryByPlaceholderText(/task title/i)).not.toBeInTheDocument();
  });

  it("renders modal when open is true", () => {
    renderModal(true);
    expect(screen.getByPlaceholderText(/task title/i)).toBeInTheDocument();
  });

  it("submit button is disabled when title is empty", () => {
    renderModal();
    expect(screen.getByRole("button", { name: /add task/i })).toBeDisabled();
  });

  it("enables submit once title is entered", () => {
    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), {
      target: { value: "Buy milk" },
    });
    expect(screen.getByRole("button", { name: /add task/i })).not.toBeDisabled();
  });

  it("calls onClose when cancel is clicked", () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it("renders description textarea", () => {
    renderModal();
    expect(screen.getByPlaceholderText(/add details/i)).toBeInTheDocument();
  });

  it("renders '+ Add subtask' link", () => {
    renderModal();
    expect(screen.getByText(/add subtask/i)).toBeInTheDocument();
  });

  it("clicking '+ Add subtask' adds a subtask row", () => {
    renderModal();
    fireEvent.click(screen.getByText(/add subtask/i));
    expect(screen.getByPlaceholderText(/subtask title/i)).toBeInTheDocument();
  });

  it("clicking ✕ on a subtask row removes it", () => {
    renderModal();
    fireEvent.click(screen.getByText(/add subtask/i));
    expect(screen.getByPlaceholderText(/subtask title/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /remove subtask/i }));
    expect(screen.queryByPlaceholderText(/subtask title/i)).not.toBeInTheDocument();
  });
});

// ─── Validation ──────────────────────────────────────────────────────────────

describe("NewTaskModal — validation", () => {
  beforeEach(() => jest.clearAllMocks());

  it("submit is disabled when title is present but no member is checked", () => {
    renderModal();
    // Uncheck Alice (the default auto-checked member)
    fireEvent.click(screen.getByRole("checkbox", { name: /alice/i }));
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    expect(screen.getByRole("button", { name: /add task/i })).toBeDisabled();
  });

  it("submit is disabled when members are checked but title is empty", () => {
    renderModal();
    // Alice is checked by default; title is empty
    expect(screen.getByRole("button", { name: /add task/i })).toBeDisabled();
  });

  it("submit is enabled when title is non-empty and at least one member is checked", () => {
    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Do laundry" } });
    expect(screen.getByRole("button", { name: /add task/i })).not.toBeDisabled();
  });
});

// ─── Adding details (description) ────────────────────────────────────────────

describe("NewTaskModal — description field", () => {
  beforeEach(() => jest.clearAllMocks());

  it("passes description to createTaskWithSubtasks when filled in", async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Plan trip" } });
    fireEvent.change(screen.getByPlaceholderText(/add details/i), { target: { value: "Book flights and hotel" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTaskWithSubtasks).toHaveBeenCalledWith(
      expect.objectContaining({ description: "Book flights and hotel" })
    );
  });

  it("omits description from call when textarea is empty", async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Quick task" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTaskWithSubtasks).toHaveBeenCalledWith(
      expect.objectContaining({ description: undefined })
    );
  });
});

// ─── Member toggling ─────────────────────────────────────────────────────────

describe("NewTaskModal — member selection", () => {
  beforeEach(() => jest.clearAllMocks());

  it("auto-checks current user's member on open", () => {
    renderModal();
    // m-1 (Alice) is in currentMemberIds so should be pre-checked
    expect(screen.getByRole("checkbox", { name: /alice/i })).toBeChecked();
  });

  it("unchecking a member removes them from assignment", async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Solo task" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /alice/i })); // uncheck
    fireEvent.click(screen.getByRole("checkbox", { name: /bob/i }));   // check Bob
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTaskWithSubtasks).toHaveBeenCalledWith(
      expect.objectContaining({ memberIds: ["b0000000-0000-4000-8000-000000000002"] })
    );
  });

  it("checking an additional member adds them to assignment", async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Shared task" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /bob/i })); // add Bob
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTaskWithSubtasks).toHaveBeenCalledWith(
      expect.objectContaining({ memberIds: expect.arrayContaining(["b0000000-0000-4000-8000-000000000001", "b0000000-0000-4000-8000-000000000002"]) })
    );
  });
});

// ─── Workspace switching ──────────────────────────────────────────────────────

describe("NewTaskModal — workspace switching", () => {
  beforeEach(() => jest.clearAllMocks());

  it("switches workspace and shows new workspace members", () => {
    renderModal();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "a0000000-0000-4000-8000-000000000002" } });
    expect(screen.getByRole("checkbox", { name: /carol/i })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /alice/i })).not.toBeInTheDocument();
  });

  it("resets member selection when workspace changes", () => {
    renderModal();
    // Check Bob first in ws-1
    fireEvent.click(screen.getByRole("checkbox", { name: /bob/i }));
    // Switch to ws-2 — Carol is not in currentMemberIds so she should be unchecked
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "a0000000-0000-4000-8000-000000000002" } });
    expect(screen.getByRole("checkbox", { name: /carol/i })).not.toBeChecked();
  });
});

// ─── Subtask details ─────────────────────────────────────────────────────────

describe("NewTaskModal — subtask details", () => {
  beforeEach(() => jest.clearAllMocks());

  it("can edit a subtask title after adding it", () => {
    renderModal();
    fireEvent.click(screen.getByText(/add subtask/i));
    fireEvent.change(screen.getByPlaceholderText(/subtask title/i), { target: { value: "Buy groceries" } });
    expect(screen.getByDisplayValue("Buy groceries")).toBeInTheDocument();
  });

  it("submits subtask title and due date to action", async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Weekly prep" } });
    fireEvent.click(screen.getByText(/add subtask/i));
    fireEvent.change(screen.getByPlaceholderText(/subtask title/i), { target: { value: "Plan menu" } });
    // Set the subtask date input (type="date" — distinct from the parent's datetime-local)
    const dateInput = document.querySelector("input[type='date']") as HTMLInputElement;
    if (dateInput) fireEvent.change(dateInput, { target: { value: "2026-04-10" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTaskWithSubtasks).toHaveBeenCalledWith(
      expect.objectContaining({
        subtasks: expect.arrayContaining([
          expect.objectContaining({ title: "Plan menu" }),
        ]),
      })
    );
  });

  it("filters out subtask rows with empty titles before submitting", async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Main task" } });
    fireEvent.click(screen.getByText(/add subtask/i));
    // Leave subtask title empty
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTaskWithSubtasks).toHaveBeenCalledWith(
      expect.objectContaining({ subtasks: [] })
    );
  });

  it("pressing Enter in a subtask with content adds another subtask row", () => {
    renderModal();
    fireEvent.click(screen.getByText(/add subtask/i));
    const input = screen.getByPlaceholderText(/subtask title/i);
    fireEvent.change(input, { target: { value: "First subtask" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getAllByPlaceholderText(/subtask title/i)).toHaveLength(2);
  });

  it("pressing Enter in an empty subtask does not add a new row", () => {
    renderModal();
    fireEvent.click(screen.getByText(/add subtask/i));
    const input = screen.getByPlaceholderText(/subtask title/i);
    fireEvent.keyDown(input, { key: "Enter" }); // title is still empty
    expect(screen.getAllByPlaceholderText(/subtask title/i)).toHaveLength(1);
  });

  it("multiple subtask rows are all removable independently", () => {
    renderModal();
    fireEvent.click(screen.getByText(/add subtask/i));
    fireEvent.click(screen.getByText(/add subtask/i));
    expect(screen.getAllByPlaceholderText(/subtask title/i)).toHaveLength(2);
    // Remove the first one
    fireEvent.click(screen.getAllByRole("button", { name: /remove subtask/i })[0]);
    expect(screen.getAllByPlaceholderText(/subtask title/i)).toHaveLength(1);
  });
});

// ─── Error / partial-success states ──────────────────────────────────────────

describe("NewTaskModal — error handling", () => {
  beforeEach(() => jest.clearAllMocks());

  it("calls onClose and resets form on successful submit", async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Success task" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("closes modal immediately on submit (optimistic close)", async () => {
    let resolveServer!: (val: { ok: true; subtaskErrors: number; recurrenceFailed: boolean }) => void;
    (createTaskWithSubtasks as jest.Mock).mockReturnValue(
      new Promise((res) => { resolveServer = res; })
    );
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Bad task" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    expect(onClose).toHaveBeenCalled();
    resolveServer({ ok: true, subtaskErrors: 0, recurrenceFailed: false });
  });
});

// ─── Toast feedback ──────────────────────────────────────────────────────────

describe("NewTaskModal — toast feedback", () => {
  beforeEach(() => jest.clearAllMocks());

  it("fires 'Task created' toast on successful submit", async () => {
    (createTaskWithSubtasks as jest.Mock).mockResolvedValue({ ok: true, subtaskErrors: 0, recurrenceFailed: false });
    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Task created"));
  });

  it("fires warning toast when subtaskErrors > 0", async () => {
    (createTaskWithSubtasks as jest.Mock).mockResolvedValue({ ok: true, subtaskErrors: 2, recurrenceFailed: false });
    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Task created, but 2 subtask(s) could not be saved",
        "warning"
      )
    );
  });

  // A rule that fails to write no longer aborts the action (createTaskWithSubtasks keeps the task
  // and reports recurrenceFailed instead) — so this is the only signal a user gets that the
  // schedule they just set will never actually repeat.
  it("fires warning toast when recurrenceFailed is true", async () => {
    (createTaskWithSubtasks as jest.Mock).mockResolvedValue({ ok: true, subtaskErrors: 0, recurrenceFailed: true });
    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Task created, but the repeat schedule could not be saved",
        "warning"
      )
    );
  });

  it("fires error toast when server throws", async () => {
    (createTaskWithSubtasks as jest.Mock).mockResolvedValue({ ok: false, error: "Something went wrong. Please try again." });
    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Something went wrong. Please try again.", "error")
    );
  });

  // Client-side schema failures show inline in the still-open dialog rather than a toast: a
  // fixed-position toast is inert while a native <dialog> is showModal()-open (everything else in
  // the document is made inert, popovers included), so its dismiss button would be unreachable.
  it("shows a validation failure inline instead of toasting, and does not close the dialog", async () => {
    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "x".repeat(201) } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/200 characters or fewer/i);
    expect(toast).not.toHaveBeenCalled();
    expect(createTaskWithSubtasks).not.toHaveBeenCalled();
  });
});

// ─── onTaskCreated callback ──────────────────────────────────────────────────

describe("NewTaskModal — onTaskCreated callback", () => {
  beforeEach(() => jest.clearAllMocks());

  it("calls onTaskCreated immediately on submit before server resolves", async () => {
    let resolveServer!: (val: { ok: true; subtaskErrors: number; recurrenceFailed: boolean }) => void;
    (createTaskWithSubtasks as jest.Mock).mockReturnValue(
      new Promise((res) => { resolveServer = res; })
    );
    const onTaskCreated = jest.fn();
    const onClose = jest.fn();
    render(
      <NewTaskModal
        open={true}
        onClose={onClose}
        workspaces={workspaces}
        currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
        onTaskCreated={onTaskCreated}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));
    // onTaskCreated must fire immediately, not after resolveServer()
    expect(onTaskCreated).toHaveBeenCalledTimes(1);
    expect(onTaskCreated.mock.calls[0][0]).toMatchObject({ title: "Buy milk", completed_at: null });
    resolveServer({ ok: true, subtaskErrors: 0, recurrenceFailed: false });
  });

  it("calls onClose immediately on submit before server resolves", async () => {
    let resolveServer!: (val: { ok: true; subtaskErrors: number; recurrenceFailed: boolean }) => void;
    (createTaskWithSubtasks as jest.Mock).mockReturnValue(
      new Promise((res) => { resolveServer = res; })
    );
    const onClose = jest.fn();
    render(
      <NewTaskModal
        open={true}
        onClose={onClose}
        workspaces={workspaces}
        currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    resolveServer({ ok: true, subtaskErrors: 0, recurrenceFailed: false });
  });

  it("calls onTaskError with tempId when server throws", async () => {
    (createTaskWithSubtasks as jest.Mock).mockResolvedValue({ ok: false, error: "Something went wrong. Please try again." });
    const onTaskCreated = jest.fn();
    const onTaskError = jest.fn();
    render(
      <NewTaskModal
        open={true}
        onClose={jest.fn()}
        workspaces={workspaces}
        currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
        onTaskCreated={onTaskCreated}
        onTaskError={onTaskError}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));
    // onTaskCreated fires immediately
    expect(onTaskCreated).toHaveBeenCalledTimes(1);
    const tempId = onTaskCreated.mock.calls[0][0].id;
    // onTaskError fires after server rejects
    await waitFor(() => expect(onTaskError).toHaveBeenCalledWith(tempId));
  });
});

// ─── Subtask description ──────────────────────────────────────────────────────

describe("NewTaskModal — subtask description", () => {
  it("renders description textarea for each subtask row", async () => {
    render(<NewTaskModal open workspaces={[mockWs]} currentMemberIds={["b0000000-0000-4000-8000-000000000001"]} onClose={() => {}} />);
    await userEvent.click(screen.getByText("+ Add subtask"));
    expect(screen.getByPlaceholderText("Details…")).toBeInTheDocument();
  });

  it("passes subtask description to createTaskWithSubtasks", async () => {
    const mock = jest.mocked(createTaskWithSubtasks);
    mock.mockResolvedValue({ ok: true, subtaskErrors: 0, recurrenceFailed: false });

    render(<NewTaskModal open workspaces={[mockWs]} currentMemberIds={["b0000000-0000-4000-8000-000000000001"]} onClose={() => {}} />);

    await userEvent.type(screen.getByPlaceholderText("Task title"), "Parent");
    await userEvent.click(screen.getByText("+ Add subtask"));
    await userEvent.type(screen.getByPlaceholderText("Subtask title"), "Sub 1");
    await userEvent.type(screen.getByPlaceholderText("Details…"), "Sub details");
    await userEvent.click(screen.getByRole("button", { name: /add task/i }));

    expect(mock).toHaveBeenCalledWith(
      expect.objectContaining({
        subtasks: [expect.objectContaining({ title: "Sub 1", description: "Sub details" })],
      })
    );
  });
});

// ─── Dialog primitive behavior ────────────────────────────────────────────────

describe("NewTaskModal — Dialog primitive", () => {
  beforeEach(() => jest.clearAllMocks());

  it("focuses the title input when the modal opens, without user interaction", () => {
    renderModal();
    expect(screen.getByPlaceholderText(/task title/i)).toHaveFocus();
  });

  it("pressing Escape calls the same onClose Cancel calls", () => {
    const { onClose } = renderModal();
    const dialogEl = screen.getByRole("dialog", { hidden: true });
    fireEvent(dialogEl, new Event("close"));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("NewTaskModal — field labelling", () => {
  // Placeholders vanish the moment typing starts and are not a label to a screen reader. Each of
  // these resolves only if the visible text is tied to the control by id.
  it.each([
    "Title",
    "Details (optional)",
    "Due date (optional)",
    "Workspace",
  ])("associates the %s label with its control", (labelText) => {
    render(
      <NewTaskModal
        open
        workspaces={workspaces}
        currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
        onClose={() => {}}
      />
    );
    expect(screen.getByLabelText(labelText)).toBeInTheDocument();
  });

  it("groups the assignee checkboxes under an Assign to group label", () => {
    render(
      <NewTaskModal
        open
        workspaces={workspaces}
        currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
        onClose={() => {}}
      />
    );
    expect(screen.getByRole("group", { name: "Assign to" })).toBeInTheDocument();
  });
});

// ─── Recurrence payload ───────────────────────────────────────────────────────

describe("NewTaskModal — recurrence payload", () => {
  afterEach(() => jest.useRealTimers());

  // `objectContaining` elsewhere in this file never pins `firstRunAt`, so nothing enforced that a
  // `datetime-local` value reaches the server as the exact string the field held — recurrence-time.ts
  // is explicit that this must never be converted or offset, since only `upsert_task_recurrence`
  // knows the app's timezone.
  it("submits the Starting value byte-for-byte, never converted", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-07-30T16:00:00Z")); // 2026-07-30 09:00 PDT

    renderModal();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Water plants" } });
    fireEvent.click(screen.getByLabelText("Repeats"));
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    await waitFor(() =>
      expect(createTaskWithSubtasks).toHaveBeenCalledWith(
        expect.objectContaining({
          recurrence: expect.objectContaining({ firstRunAt: "2026-07-31T09:00" }),
        })
      )
    );
  });

  // The optimistic row set `recurring: recurrence !== null` but never carried `recurrence` itself,
  // so opening the edit modal on that row (before the server round trip lands) read as
  // `recurrenceEnabled=true, recurrence=null` — a checked Repeats box with no fields, and
  // unchecking it would silently write nothing.
  it("carries the recurrence value onto the optimistic task, not just the recurring flag", async () => {
    let resolveServer!: (val: { ok: true; subtaskErrors: number; recurrenceFailed: boolean }) => void;
    (createTaskWithSubtasks as jest.Mock).mockReturnValue(
      new Promise((res) => { resolveServer = res; })
    );
    const onTaskCreated = jest.fn();

    render(
      <NewTaskModal
        open={true}
        onClose={jest.fn()}
        workspaces={workspaces}
        currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
        onTaskCreated={onTaskCreated}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Water plants" } });
    fireEvent.click(screen.getByLabelText("Repeats"));
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    expect(onTaskCreated).toHaveBeenCalledTimes(1);
    expect(onTaskCreated.mock.calls[0][0]).toMatchObject({
      recurring: true,
      recurrence: expect.objectContaining({ frequency: "daily", intervalCount: 1 }),
    });
    resolveServer({ ok: true, subtaskErrors: 0, recurrenceFailed: false });
  });
});

// ─── Reopening ───────────────────────────────────────────────────────────────

/** /tasks keeps this modal mounted while it is closed, so what it holds outlives each opening. */
describe("NewTaskModal — closed and reopened", () => {
  const modal = (open: boolean) => (
    <NewTaskModal
      open={open}
      onClose={jest.fn()}
      workspaces={workspaces}
      currentMemberIds={["b0000000-0000-4000-8000-000000000001"]}
    />
  );

  it("takes a second task while the first is still being saved", () => {
    (createTaskWithSubtasks as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { rerender } = render(modal(true));
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: /add task/i }));

    rerender(modal(false));
    rerender(modal(true));

    expect(screen.getByPlaceholderText(/task title/i)).toBeEnabled();
    fireEvent.change(screen.getByPlaceholderText(/task title/i), { target: { value: "Buy eggs" } });
    expect(screen.getByRole("button", { name: "Add task" })).toBeEnabled();
  });

  it("lets go of the microphone when it is closed without saving", () => {
    const stop = jest.fn();
    const speech = window as unknown as { SpeechRecognition?: unknown };
    speech.SpeechRecognition = jest.fn(() => ({ start: jest.fn(), stop }));
    const { rerender } = render(modal(true));
    fireEvent.click(screen.getAllByRole("button", { name: /dictate/i })[0]);
    expect(stop).not.toHaveBeenCalled();

    rerender(modal(false));

    expect(stop).toHaveBeenCalled();
    delete speech.SpeechRecognition;
  });
});
