import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DictateSheet } from "./dictate-sheet";

jest.mock("./actions", () => ({ addGroceryItem: jest.fn(async () => ({ ok: true, itemId: "g9" })) }));
jest.mock("./dictate-actions", () => ({ parseGroceryDictation: jest.fn(), parseGroceryReceipt: jest.fn() }));
jest.mock("./shrink-photo", () => ({ shrinkPhoto: jest.fn(async (file: Blob) => file) }));
jest.mock("@/components/toaster", () => ({ toast: jest.fn() }));
jest.mock("./transcribe-actions", () => ({ transcribeGroceryAudio: jest.fn() }));

/**
 * The recorder itself is covered by use-audio-recorder.test.ts; here it is a controllable stand-in
 * so the sheet's own wiring (what it does with a finished clip) is what gets tested. Unsupported by
 * default, which is also what jsdom — with no MediaRecorder — would report.
 */
const recorder = {
  isSupported: false,
  status: "idle" as "idle" | "starting" | "recording",
  error: null as string | null,
  start: jest.fn(async () => {}),
  stop: jest.fn(),
  cancel: jest.fn(),
  onRecorded: (() => {}) as (audio: Blob) => Promise<void> | void,
};
jest.mock("@/lib/use-audio-recorder", () => ({
  useAudioRecorder: ({ onRecorded }: { onRecorded: (audio: Blob) => Promise<void> | void }) => {
    recorder.onRecorded = onRecorded;
    return recorder;
  },
}));

import { addGroceryItem } from "./actions";
import { parseGroceryDictation, parseGroceryReceipt } from "./dictate-actions";
import { transcribeGroceryAudio } from "./transcribe-actions";
import { toast } from "@/components/toaster";

beforeEach(() => {
  jest.clearAllMocks();
  recorder.isSupported = false;
  recorder.status = "idle";
  recorder.error = null;
});

const WORKSPACE = "11111111-1111-4111-8111-111111111111";

function open() {
  fireEvent.click(screen.getByRole("button", { name: /dictate items/i }));
}

it("is collapsed until the entry point is opened", () => {
  render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
  expect(screen.queryByLabelText(/dictated grocery list/i)).not.toBeInTheDocument();
  open();
  expect(screen.getByLabelText(/dictated grocery list/i)).toBeInTheDocument();
});

it("does not parse an empty transcript", () => {
  render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
  open();
  fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));
  expect(parseGroceryDictation).not.toHaveBeenCalled();
});

it("shows editable review rows after a successful parse", async () => {
  jest.mocked(parseGroceryDictation).mockResolvedValue({
    ok: true,
    items: [
      { name: "Milk", quantity: null, category: "dairy", confidence: 0.95, lowConfidence: false, sourceText: "milk", expiresOn: null },
    ],
  });

  render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
  open();
  fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk" } });
  fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));

  await waitFor(() => expect(screen.getByLabelText(/item name/i)).toHaveValue("Milk"));
  expect(screen.queryByLabelText(/^category$/i)).not.toBeInTheDocument();
});

it("flags a low-confidence row with its raw transcript fragment", async () => {
  jest.mocked(parseGroceryDictation).mockResolvedValue({
    ok: true,
    items: [
      {
        name: "olive oil", quantity: null, category: "pantry", confidence: 0.3,
        lowConfidence: true, sourceText: "we're low on olive oil", expiresOn: null,
      },
    ],
  });

  render(<DictateSheet workspaceId={WORKSPACE} target="stock" />);
  open();
  fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "we're low on olive oil" } });
  fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));

  await waitFor(() => expect(screen.getByText(/we're low on olive oil/i)).toBeInTheDocument());
  // Still editable, never blocked, per the confirmed low-confidence behaviour.
  expect(screen.getByLabelText(/item name/i)).not.toBeDisabled();
});

it("deletes a row before committing", async () => {
  jest.mocked(parseGroceryDictation).mockResolvedValue({
    ok: true,
    items: [
      { name: "Milk", quantity: null, category: "dairy", confidence: 0.95, lowConfidence: false, sourceText: "milk", expiresOn: null },
      { name: "Eggs", quantity: 12, category: "dairy", confidence: 0.9, lowConfidence: false, sourceText: "dozen eggs", expiresOn: null },
    ],
  });

  render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
  open();
  fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk, dozen eggs" } });
  fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));

  await waitFor(() => expect(screen.getAllByLabelText(/item name/i)).toHaveLength(2));
  fireEvent.click(screen.getByRole("button", { name: /remove milk/i }));

  expect(screen.getAllByLabelText(/item name/i)).toHaveLength(1);
  expect(screen.getByRole("button", { name: /add 1 item$/i })).toBeInTheDocument();
});

it("commits every surviving row through addGroceryItem, respecting the entry point's target", async () => {
  jest.mocked(parseGroceryDictation).mockResolvedValue({
    ok: true,
    items: [
      { name: "Milk", quantity: null, category: "dairy", confidence: 0.95, lowConfidence: false, sourceText: "milk", expiresOn: null },
    ],
  });

  render(<DictateSheet workspaceId={WORKSPACE} target="stock" />);
  open();
  fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk" } });
  fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));
  await waitFor(() => expect(screen.getByLabelText(/item name/i)).toBeInTheDocument());

  fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));

  await waitFor(() =>
    expect(addGroceryItem).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Milk", category: "dairy", quantity: null, target: "stock" }),
    ),
  );
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("Added 1 item")));
  await waitFor(() => expect(screen.queryByLabelText(/item name/i)).not.toBeInTheDocument());
});

it("keeps a failed row on screen with its error instead of losing it", async () => {
  jest.mocked(parseGroceryDictation).mockResolvedValue({
    ok: true,
    items: [
      { name: "Milk", quantity: null, category: "dairy", confidence: 0.95, lowConfidence: false, sourceText: "milk", expiresOn: null },
    ],
  });
  jest.mocked(addGroceryItem).mockResolvedValue({ ok: false, error: "You already have an item with that name" });

  render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
  open();
  fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk" } });
  fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));
  await waitFor(() => expect(screen.getByLabelText(/item name/i)).toBeInTheDocument());

  fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));

  await waitFor(() => expect(screen.getByText(/you already have an item/i)).toBeInTheDocument());
});

describe("expiry", () => {
  async function parseInto(target: "stock" | "list", expiresOn: string | null) {
    jest.mocked(parseGroceryDictation).mockResolvedValue({
      ok: true,
      items: [
        {
          name: "Milk", quantity: null, category: "dairy", confidence: 0.95,
          lowConfidence: false, sourceText: "milk expiring friday", expiresOn,
        },
      ],
    });
    render(<DictateSheet workspaceId={WORKSPACE} target={target} />);
    open();
    fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk expiring friday" } });
    fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));
    await waitFor(() => expect(screen.getByLabelText(/item name/i)).toBeInTheDocument());
  }

  it("prefills a spoken expiry and commits it", async () => {
    await parseInto("stock", "2026-10-02");
    expect(screen.getByLabelText(/^expires$/i)).toHaveValue("2026-10-02");

    fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));

    await waitFor(() =>
      expect(addGroceryItem).toHaveBeenCalledWith(expect.objectContaining({ name: "Milk", expiresOn: "2026-10-02" })),
    );
  });

  it("omits expiry when none was said, so the category estimate applies as before", async () => {
    await parseInto("stock", null);
    expect(screen.getByLabelText(/^expires$/i)).toHaveValue("");

    fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));

    await waitFor(() => expect(addGroceryItem).toHaveBeenCalled());
    expect(jest.mocked(addGroceryItem).mock.calls[0][0]).not.toHaveProperty("expiresOn");
  });

  it("falls back to the estimate when the user clears a spoken expiry", async () => {
    await parseInto("stock", "2026-10-02");
    fireEvent.change(screen.getByLabelText(/^expires$/i), { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));

    await waitFor(() => expect(addGroceryItem).toHaveBeenCalled());
    expect(jest.mocked(addGroceryItem).mock.calls[0][0]).not.toHaveProperty("expiresOn");
  });

  it("neither shows nor sends an expiry for the shopping list", async () => {
    await parseInto("list", "2026-10-02");
    expect(screen.queryByLabelText(/^expires$/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));

    await waitFor(() => expect(addGroceryItem).toHaveBeenCalled());
    expect(jest.mocked(addGroceryItem).mock.calls[0][0]).not.toHaveProperty("expiresOn");
  });
});

describe("recording", () => {
  const clip = new Blob(["audio"], { type: "audio/mp4" });

  beforeEach(() => {
    recorder.isSupported = true;
  });

  it("offers no Record button where the browser cannot record", () => {
    recorder.isSupported = false;
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    expect(screen.queryByRole("button", { name: /record/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/dictated grocery list/i)).toHaveAttribute(
      "placeholder",
      expect.stringMatching(/keyboard mic/i),
    );
  });

  it("starts the recorder from the Record button", () => {
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    fireEvent.click(screen.getByRole("button", { name: /^record$/i }));
    expect(recorder.start).toHaveBeenCalled();
  });

  it("shows Stop while recording and blocks Parse", () => {
    recorder.status = "recording";
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk" } });

    fireEvent.click(screen.getByRole("button", { name: /^stop$/i }));
    expect(recorder.stop).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^parse$/i })).toBeDisabled();
  });

  it("sends the finished clip with the workspace and appends the transcript to what was typed", async () => {
    jest.mocked(transcribeGroceryAudio).mockResolvedValue({ ok: true, text: "paneer and atta" });
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk, " } });

    await act(() => recorder.onRecorded(clip));

    const sent = jest.mocked(transcribeGroceryAudio).mock.calls[0][0];
    expect(sent.get("workspaceId")).toBe(WORKSPACE);
    expect(sent.get("audio")).toBeInstanceOf(Blob);
    expect(screen.getByLabelText(/dictated grocery list/i)).toHaveValue("milk, paneer and atta");
    expect(parseGroceryDictation).not.toHaveBeenCalled();
  });

  it("shows Transcribing and blocks Parse until the transcript arrives", async () => {
    let reply: (value: { ok: true; text: string }) => void = () => {};
    jest.mocked(transcribeGroceryAudio).mockReturnValue(new Promise((resolve) => (reply = resolve)));
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();

    let pending: Promise<void> | void;
    act(() => {
      pending = recorder.onRecorded(clip);
    });

    expect(screen.getByRole("button", { name: /transcribing/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^parse$/i })).toBeDisabled();

    await act(async () => {
      reply({ ok: true, text: "milk" });
      await pending;
    });
    expect(screen.getByRole("button", { name: /^record$/i })).toBeEnabled();
  });

  it("shows a transcription failure under the field and keeps what was typed", async () => {
    jest.mocked(transcribeGroceryAudio).mockResolvedValue({ ok: false, error: "Something went wrong" });
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk" } });

    await act(() => recorder.onRecorded(clip));

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    expect(screen.getByLabelText(/dictated grocery list/i)).toHaveValue("milk");
  });

  it("shows the recorder's own error, such as a denied microphone", () => {
    recorder.error = "Microphone access was denied";
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone access was denied");
  });

  it("cancels the recording and drops a transcript that returns after Cancel", async () => {
    let reply: (value: { ok: true; text: string }) => void = () => {};
    jest.mocked(transcribeGroceryAudio).mockReturnValue(new Promise((resolve) => (reply = resolve)));
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();

    let pending: Promise<void> | void;
    act(() => {
      pending = recorder.onRecorded(clip);
    });
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(recorder.cancel).toHaveBeenCalled();

    await act(async () => {
      reply({ ok: true, text: "stale words" });
      await pending;
    });
    open();
    expect(screen.getByLabelText(/dictated grocery list/i)).toHaveValue("");
  });
});

describe("cancel", () => {
  it("drops a parse that returns after Cancel instead of reopening on its rows", async () => {
    let reply: (value: Awaited<ReturnType<typeof parseGroceryDictation>>) => void = () => {};
    jest.mocked(parseGroceryDictation).mockReturnValue(new Promise((resolve) => (reply = resolve)));
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk" } });
    fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));

    await act(async () => {
      reply({
        ok: true,
        items: [
          { name: "Milk", quantity: null, category: "dairy", confidence: 0.95, lowConfidence: false, sourceText: "milk", expiresOn: null },
        ],
      });
    });
    open();
    expect(screen.queryByLabelText(/item name/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/dictated grocery list/i)).toHaveValue("");
  });

  it("cannot be pressed while rows are being added, since those writes cannot be undone", async () => {
    jest.mocked(parseGroceryDictation).mockResolvedValue({
      ok: true,
      items: [
        { name: "Milk", quantity: null, category: "dairy", confidence: 0.95, lowConfidence: false, sourceText: "milk", expiresOn: null },
      ],
    });
    jest.mocked(addGroceryItem).mockReturnValue(new Promise(() => {}));
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: "milk" } });
    fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));
    await waitFor(() => expect(screen.getByLabelText(/item name/i)).toHaveValue("Milk"));

    fireEvent.click(screen.getByRole("button", { name: /^add/i }));
    await waitFor(() => expect(addGroceryItem).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /cancel/i })).toBeDisabled();
  });
});

describe("one phase at a time", () => {
  type ParseReply = Awaited<ReturnType<typeof parseGroceryDictation>>;
  const milk = {
    ok: true,
    items: [
      { name: "Milk", quantity: null, category: "dairy", confidence: 0.95, lowConfidence: false, sourceText: "milk", expiresOn: null },
    ],
  } satisfies ParseReply;
  let replies: ((value: ParseReply) => void)[];

  beforeEach(() => {
    recorder.isSupported = true;
    replies = [];
    jest.mocked(parseGroceryDictation).mockImplementation(() => new Promise((resolve) => replies.push(resolve)));
  });

  function typeAndParse(text: string) {
    fireEvent.change(screen.getByLabelText(/dictated grocery list/i), { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: /^parse$/i }));
  }

  it("cannot start recording during a parse, whose review screen has no Stop button", async () => {
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    typeAndParse("milk");

    fireEvent.click(screen.getByRole("button", { name: /^record$/i }));
    expect(recorder.start).not.toHaveBeenCalled();

    await act(async () => replies[0]({ ok: false, error: "Something went wrong" }));
    fireEvent.click(screen.getByRole("button", { name: /^record$/i }));
    expect(recorder.start).toHaveBeenCalled();
  });

  it("can parse again straight after Cancel, without waiting for the abandoned request", async () => {
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    typeAndParse("milk");
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));

    open();
    typeAndParse("eggs");
    expect(parseGroceryDictation).toHaveBeenCalledTimes(2);

    // The abandoned reply lands while the new parse is running, and must not be taken for its answer.
    await act(async () => replies[0](milk));
    expect(screen.queryByLabelText(/item name/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /parsing/i })).toBeDisabled();

    await act(async () => replies[1]({ ...milk, items: [{ ...milk.items[0], name: "Eggs" }] }));
    expect(screen.getByLabelText(/item name/i)).toHaveValue("Eggs");
  });

  it("holds the rows still while they are being added, since that is what was sent", async () => {
    let added: (value: Awaited<ReturnType<typeof addGroceryItem>>) => void = () => {};
    jest.mocked(addGroceryItem).mockReturnValue(new Promise((resolve) => (added = resolve)));
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    open();
    typeAndParse("milk");
    await act(async () => replies[0](milk));

    fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));
    fireEvent.click(screen.getByRole("button", { name: /remove milk/i }));

    // Removing the only row used to fall back to the compose screen, Record button and all, while
    // the insert was still in flight; its success then cancelled whatever had been recorded.
    expect(screen.queryByLabelText(/dictated grocery list/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/item name/i)).toBeDisabled();

    await act(async () => added({ ok: true, itemId: "g9" }));
    expect(screen.getByRole("button", { name: /dictate items/i })).toBeInTheDocument();
  });
});

describe("scan receipt", () => {
  const onions = {
    name: "Onions", quantity: 2, category: "produce" as const, confidence: 0.9, lowConfidence: false,
    sourceText: "RED ONION", expiresOn: null, existingName: "Onions", onList: true,
  };
  const choosePhoto = () =>
    fireEvent.change(screen.getByLabelText("Receipt photo"), {
      target: { files: [new File(["x"], "r.jpg", { type: "image/jpeg" })] },
    });

  it("is offered for the pantry only", () => {
    render(<DictateSheet workspaceId={WORKSPACE} target="list" />);
    expect(screen.queryByRole("button", { name: /scan receipt/i })).not.toBeInTheDocument();
  });

  it("shows the match and adds it only once confirmed", async () => {
    jest.mocked(parseGroceryReceipt).mockResolvedValue({ ok: true, items: [onions] });
    render(<DictateSheet workspaceId={WORKSPACE} target="stock" />);
    choosePhoto();
    await screen.findByText(/adds to your Onions · comes off your shopping list/);
    expect(addGroceryItem).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));
    await waitFor(() => expect(addGroceryItem).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Onions", quantity: 2, target: "stock" }),
    ));
  });

  it("says so when an added item could not be taken off the shopping list", async () => {
    jest.mocked(parseGroceryReceipt).mockResolvedValue({ ok: true, items: [onions] });
    jest.mocked(addGroceryItem).mockResolvedValueOnce({ ok: true, itemId: "g9", stillOnList: true });
    render(<DictateSheet workspaceId={WORKSPACE} target="stock" />);
    choosePhoto();
    fireEvent.click(await screen.findByRole("button", { name: /add 1 item/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("still on your shopping list"), "error"));
  });

  it("treats a renamed match as a new item", async () => {
    jest.mocked(parseGroceryReceipt).mockResolvedValue({ ok: true, items: [onions] });
    render(<DictateSheet workspaceId={WORKSPACE} target="stock" />);
    choosePhoto();
    fireEvent.change(await screen.findByLabelText(/item name/i), { target: { value: "Shallots" } });
    expect(screen.getByText(/new item/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /add 1 item/i }));
    await waitFor(() => expect(addGroceryItem).toHaveBeenCalledWith(expect.objectContaining({ name: "Shallots" })));
  });

  it("says why a scan failed and lets it be retried", async () => {
    jest.mocked(parseGroceryReceipt).mockResolvedValue({ ok: false, error: "Nope" });
    render(<DictateSheet workspaceId={WORKSPACE} target="stock" />);
    choosePhoto();
    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
    expect(screen.getByRole("button", { name: /scan receipt/i })).toBeInTheDocument();
  });

  it("ignores a reply that arrives after Cancel", async () => {
    let reply: (value: { ok: true; items: (typeof onions)[] }) => void = () => {};
    jest.mocked(parseGroceryReceipt).mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    render(<DictateSheet workspaceId={WORKSPACE} target="stock" />);
    choosePhoto();
    await waitFor(() => expect(parseGroceryReceipt).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    await act(async () => reply({ ok: true, items: [onions] }));
    expect(screen.queryByText("Review receipt")).not.toBeInTheDocument();
  });
});
