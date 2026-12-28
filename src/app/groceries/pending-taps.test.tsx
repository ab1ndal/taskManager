import { act, fireEvent, render, screen } from "@testing-library/react";

const refresh = jest.fn();
const router = { refresh };
jest.mock("next/navigation", () => ({ useRouter: () => router }));
jest.mock("./actions", () => ({
  extendLot: jest.fn(),
  editItem: jest.fn(),
  editLot: jest.fn(),
  finishItem: jest.fn(),
  markBought: jest.fn(),
}));
jest.mock("@/components/toaster", () => ({ toast: jest.fn() }));
// jsdom does not implement showModal(); `open` makes testing-library treat the content as visible.
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};

import { toast } from "@/components/toaster";
import { GENERIC_ERROR, type ActionResult } from "@/app/tasks/action-result";
import { editItem, editLot, extendLot, finishItem, markBought } from "./actions";
import { PantryRow, ShoppingRow } from "./item-row";
import { TAP_QUIET_MS, usePendingItems } from "./pending-taps";
import type { GroceryItem } from "./types";

/** The two lists of GroceriesClient without its search, filters and add row. */
function Lists({ items: serverItems, tab = "stock" }: { items: GroceryItem[]; tab?: "stock" | "buy" }) {
  const items = usePendingItems(serverItems);
  return (
    <ul>
      {tab === "stock"
        ? items.filter((i) => i.inStock).map((i) => <PantryRow key={i.id} item={i} today="2026-09-06" />)
        : items.filter((i) => i.needed).map((i) => <ShoppingRow key={i.id} item={i} onPurchase={jest.fn()} />)}
    </ul>
  );
}

// The store outlives a test's React tree, as it outlives a row, so every test taps its own item.
let nextId = 0;
const newItem = (over: Partial<GroceryItem> = {}): GroceryItem => {
  const suffix = String(++nextId).padStart(12, "0");
  const id = `00000000-0000-4000-8000-${suffix}`;
  return {
    id, name: "Milk", category: "dairy", inStock: true, needed: false, quantity: 5, expiresOn: null,
    expiryIsEstimate: false, timesAdded: 1, lotId: `00000000-0000-4000-9000-${suffix}`, lotVersion: 1, ...over,
  };
};

const request = jest.fn();
/** The taps each save sent, in order. */
const sentTaps = () => request.mock.calls.map(([, options]) => JSON.parse(options.body).taps);
const reply = (result: ActionResult) => ({ json: async () => result });
/** Holds every save open until the test answers it, like a slow network. */
function holdSaves() {
  const saves: ((result: ActionResult) => void)[] = [];
  request.mockImplementation(() => new Promise((resolve) => { saves.push((result) => resolve(reply(result))); }));
  return saves;
}
const ok: ActionResult = { ok: true };

const plus = () => fireEvent.click(screen.getByRole("button", { name: "One more Milk" }));
const minus = () => fireEvent.click(screen.getByRole("button", { name: "One fewer Milk" }));
const need = () => fireEvent.click(screen.getByRole("button", { name: "Need" }));
const times = (n: number, tap: () => void) => { for (let i = 0; i < n; i++) tap(); };
const count = () => document.querySelector(".tabular-nums")?.textContent;
const quiet = (ms = TAP_QUIET_MS) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const settle = (work: () => void) => act(async () => { work(); });

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers();
  sessionStorage.clear();
  for (const action of [extendLot, editItem, editLot, finishItem, markBought]) {
    jest.mocked(action as jest.Mock).mockResolvedValue({ ok: true, itemId: "x" });
  }
  request.mockResolvedValue(reply(ok));
  global.fetch = request;
});
afterEach(() => jest.useRealTimers());

describe("stepping the count", () => {
  it("shows every tap at once and saves a burst as one change", async () => {
    const item = newItem();
    render(<Lists items={[item]} />);

    times(4, plus);
    minus();
    expect(count()).toBe("8");
    expect(request).not.toHaveBeenCalled();

    await quiet();
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0];
    expect(url).toBe("/api/grocery-taps");
    // keepalive is what lets the save outlive a reload.
    expect(options).toMatchObject({ method: "POST", keepalive: true });
    expect(JSON.parse(options.body)).toEqual({ itemId: item.id, taps: [{ delta: 3 }] });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the taps cancel out", async () => {
    render(<Lists items={[newItem()]} />);
    plus();
    minus();
    await quiet();
    expect(count()).toBe("5");
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the new count until refreshed props contain it", async () => {
    const item = newItem();
    const { rerender } = render(<Lists items={[item]} />);
    plus();
    await quiet();
    expect(count()).toBe("6");

    // Read before the save, delivered after it: a tab navigation can do this.
    rerender(<Lists items={[{ ...item }]} />);
    expect(count()).toBe("6");

    // The partner added two as well, so the server's own number wins.
    rerender(<Lists items={[{ ...item, quantity: 8, lotVersion: 3 }]} />);
    expect(count()).toBe("8");
  });

  it("does not count a tap twice when props refresh in the middle of a burst", async () => {
    const item = newItem();
    const saves = holdSaves();
    const { rerender } = render(<Lists items={[item]} />);
    times(2, plus);
    await quiet();
    plus();

    // The first save is already in these props; the third tap is not.
    rerender(<Lists items={[{ ...item, quantity: 7, lotVersion: 2 }]} />);
    expect(count()).toBe("8");

    await settle(() => saves[0](ok));
    expect(count()).toBe("8");
    await quiet();
    expect(sentTaps()).toEqual([[{ delta: 2 }], [{ delta: 1 }]]);
    await settle(() => saves[1](ok));
    expect(count()).toBe("8");

    rerender(<Lists items={[{ ...item, quantity: 8, lotVersion: 3 }]} />);
    expect(count()).toBe("8");
  });

  it("sends one change at a time, combining what arrives while a save is running", async () => {
    const saves = holdSaves();
    render(<Lists items={[newItem()]} />);
    plus();
    await quiet();
    times(3, plus);
    await quiet();
    expect(request).toHaveBeenCalledTimes(1);

    await settle(() => saves[0](ok));
    expect(request).toHaveBeenCalledTimes(2);
    expect(sentTaps()[1]).toEqual([{ delta: 3 }]);
    await settle(() => saves[1](ok));
  });

  it("splits a change the database would reject as too large", async () => {
    render(<Lists items={[newItem({ quantity: 500 })]} />);
    times(120, plus);
    expect(count()).toBe("620");
    await quiet();
    expect(sentTaps()).toEqual([[{ delta: 99 }, { delta: 21 }]]);
  });

  it("stops at 999, as the database does", async () => {
    render(<Lists items={[newItem({ quantity: 998 })]} />);
    times(4, plus);
    expect(count()).toBe("999");
    await quiet();
    expect(sentTaps()).toEqual([[{ delta: 1 }]]);
  });
});

describe("reaching zero", () => {
  it("holds the row at zero with Need lit, then moves it to the shopping list when sent", async () => {
    const item = newItem({ quantity: 2 });
    holdSaves();
    const { rerender } = render(<Lists items={[item]} />);
    times(2, minus);
    expect(count()).toBe("0");
    expect(screen.getByRole("button", { name: "Need" })).toHaveAttribute("aria-pressed", "true");

    // Still tapping: the row must not leave from under the finger.
    await quiet(TAP_QUIET_MS - 50);
    minus();
    await quiet(TAP_QUIET_MS - 50);
    expect(count()).toBe("0");

    await quiet(50);
    expect(sentTaps()).toEqual([[{ delta: -2 }]]);
    expect(screen.queryByText("Milk")).not.toBeInTheDocument();
    rerender(<Lists items={[item]} tab="buy" />);
    expect(screen.getByRole("button", { name: "Bought Milk" })).toBeInTheDocument();
  });

  it("takes back the last step when plus follows, and Need returns to what it was", async () => {
    render(<Lists items={[newItem({ quantity: 1 })]} />);
    minus();
    plus();
    expect(count()).toBe("1");
    expect(screen.getByRole("button", { name: "Need" })).toHaveAttribute("aria-pressed", "false");
    await quiet();
    expect(request).not.toHaveBeenCalled();
  });

  it("does not bring the row back between saving and the refreshed props", async () => {
    const item = newItem({ quantity: 1 });
    const { rerender } = render(<Lists items={[item]} />);
    minus();
    await quiet();
    expect(screen.queryByText("Milk")).not.toBeInTheDocument();
    const gone = { inStock: false, needed: true, quantity: null, lotId: null, lotVersion: null };
    rerender(<Lists items={[{ ...item, ...gone }]} />);
    expect(screen.queryByText("Milk")).not.toBeInTheDocument();
  });
});

describe("Need", () => {
  it("flips at once and saves only where it ended up", async () => {
    const item = newItem();
    render(<Lists items={[item]} />);
    times(3, need);
    expect(screen.getByRole("button", { name: "Need" })).toHaveAttribute("aria-pressed", "true");
    await quiet();
    expect(sentTaps()).toEqual([[{ needed: true }]]);
  });

  it("shows the item on the shopping list before anything is saved", () => {
    const item = newItem();
    const { rerender } = render(<Lists items={[item]} />);
    need();
    rerender(<Lists items={[item]} tab="buy" />);
    expect(screen.getByRole("button", { name: "Bought Milk" })).toBeInTheDocument();
  });

  it("saves mixed taps in the order they were made", async () => {
    render(<Lists items={[newItem()]} />);
    plus();
    need();
    plus();
    await quiet();
    expect(sentTaps()).toEqual([[{ delta: 1 }, { needed: true }, { delta: 1 }]]);
  });

  it("does not flash back when another item's refresh read the row just before the save", async () => {
    const item = newItem();
    const needed = () => screen.getByRole("button", { name: "Need" }).getAttribute("aria-pressed");
    const { rerender } = render(<Lists items={[item]} />);
    need();
    await quiet();
    rerender(<Lists items={[{ ...item }]} />);
    expect(needed()).toBe("true");
    // Props read after the save can only differ because the partner changed it back.
    rerender(<Lists items={[{ ...item }]} />);
    expect(needed()).toBe("false");
  });
});

describe("when saving fails", () => {
  it("returns to the server's row and reports a refusal once, dropping later taps", async () => {
    const saves = holdSaves();
    render(<Lists items={[newItem()]} />);
    plus();
    await quiet();
    times(2, plus);
    await settle(() => saves[0]({ ok: false, error: "No quantity" }));
    expect(count()).toBe("5");
    expect(jest.mocked(toast).mock.calls).toEqual([["No quantity", "error"]]);
    await quiet(5_000);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("does the same when the connection drops", async () => {
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    request.mockRejectedValue(new TypeError("Load failed"));
    render(<Lists items={[newItem()]} />);
    minus();
    await quiet();
    expect(count()).toBe("5");
    expect(toast).toHaveBeenCalledWith(GENERIC_ERROR, "error");
    // A refresh with no connection would make Next leave the page.
    expect(refresh).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("returns a row that had left the pantry", async () => {
    request.mockResolvedValue(reply({ ok: false, error: "nope" }));
    render(<Lists items={[newItem({ quantity: 1 })]} />);
    minus();
    await quiet();
    expect(count()).toBe("1");
  });
});

describe("leaving before a burst is sent", () => {
  it("survives the row unmounting for another tab and coming back", async () => {
    const item = newItem();
    const { rerender } = render(<Lists items={[item]} />);
    times(2, plus);
    rerender(<Lists items={[item]} tab="buy" />);
    rerender(<Lists items={[item]} />);
    expect(count()).toBe("7");
    await quiet();
    expect(sentTaps()).toEqual([[{ delta: 2 }]]);
  });

  it("sends at once when the page is left", async () => {
    const { unmount } = render(<Lists items={[newItem()]} />);
    plus();
    unmount();
    expect(request).toHaveBeenCalledTimes(1);
    await quiet();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("sends waiting taps at once when the page is hidden, and never repeats one", async () => {
    const visibility = jest.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const saves = holdSaves();
    render(<Lists items={[newItem()]} />);
    times(2, plus);
    await quiet();
    plus();
    await settle(() => { fireEvent(document, new Event("visibilitychange")); });
    expect(sentTaps()).toEqual([[{ delta: 2 }], [{ delta: 1 }]]);

    // The app may only have been switched away from.
    await settle(() => saves.forEach((answer) => answer(ok)));
    await quiet();
    expect(request).toHaveBeenCalledTimes(2);
    expect(count()).toBe("8");
    visibility.mockRestore();
  });
});

describe("finding out what the server really holds", () => {
  it("re-reads the list once the connection is back after a reply was lost", async () => {
    const item = newItem();
    render(<Lists items={[item]} />);
    request.mockRejectedValueOnce(new Error("connection lost")).mockRejectedValueOnce(new Error("still offline"));

    plus();
    await quiet();
    await quiet(1_000);
    expect(refresh).not.toHaveBeenCalled();

    await quiet(3_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("re-reads the list after a reload that a save may still be racing", async () => {
    const item = newItem();
    const { unmount } = render(<Lists items={[item]} />);
    plus();
    jest.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    jest.restoreAllMocks();
    request.mockResolvedValue(reply(ok));
    unmount();
    await quiet(0);
    refresh.mockClear();

    render(<Lists items={[item]} />);
    await quiet(1_000);
    expect(refresh).toHaveBeenCalled();
  });

  it("does not re-read the list on an ordinary visit", async () => {
    render(<Lists items={[newItem()]} />);
    await quiet(5_000);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("actions that check the stock version", () => {
  const menu = (choice: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Actions for Milk" }));
    return settle(() => { fireEvent.click(screen.getByRole("menuitem", { name: choice })); });
  };

  it("saves waiting taps before Still good, and sends the version they leave behind", async () => {
    const saves = holdSaves();
    render(<Lists items={[newItem({ expiresOn: "2026-09-01", lotVersion: 4 })]} />);
    plus();
    await settle(() => { fireEvent.click(screen.getByRole("button", { name: "Still good" })); });
    expect(request).toHaveBeenCalledTimes(1);
    expect(extendLot).not.toHaveBeenCalled();
    await settle(() => saves[0](ok));
    expect(extendLot).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 5 }));
  });

  it("keeps the stepper off while an action that may remove the row is running", async () => {
    jest.mocked(finishItem).mockReturnValue(new Promise(() => {}));
    render(<Lists items={[newItem()]} />);
    await menu("Finished — add to list");
    plus();
    expect(count()).toBe("5");
    expect(screen.getByRole("button", { name: "Need" })).toBeDisabled();
  });

  it("does not go on with Finished when the taps before it failed", async () => {
    request.mockResolvedValue(reply({ ok: false, error: "nope" }));
    render(<Lists items={[newItem()]} />);
    plus();
    await menu("Finished — just remove");
    expect(finishItem).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("opens Edit on the tapped count and saves it against the version that tap produces", async () => {
    render(<Lists items={[newItem({ lotVersion: 4 })]} />);
    plus();
    await menu("Edit item");
    const quantity = screen.getByLabelText("Quantity");
    expect(quantity).toHaveValue(6);
    fireEvent.change(quantity, { target: { value: "9" } });
    await settle(() => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    expect(request.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(editItem).mock.invocationCallOrder[0]);
    expect(editLot).toHaveBeenCalledWith(expect.objectContaining({ quantity: 9, expectedVersion: 5 }));
  });

  // Bought does nothing for an item that is not needed yet, so overtaking the tap loses the stock.
  it("records a purchase only once the taps before it are saved, and then follows the server", async () => {
    const saves = holdSaves();
    const item = newItem();
    const { rerender } = render(<Lists items={[item]} />);
    need();
    await menu("Record purchase");
    await settle(() => { fireEvent.click(screen.getByRole("button", { name: "Save" })); });
    expect(sentTaps()).toEqual([[{ needed: true }]]);
    expect(markBought).not.toHaveBeenCalled();
    await settle(() => saves[0](ok));
    expect(markBought).toHaveBeenCalledTimes(1);

    rerender(<Lists items={[{ ...item, needed: false, quantity: 6, lotVersion: 2 }]} />);
    expect(count()).toBe("6");
    expect(screen.getByRole("button", { name: "Need" })).toHaveAttribute("aria-pressed", "false");
  });
});
