import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// The client tree reaches server actions through AddRow and the rows, useForegroundRefresh needs a
// router, and TabPill (rendered by GroceriesClient itself) needs useSearchParams. All three are
// stubbed so these tests stay about rendering and filtering.
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
let mockSearch = "";
jest.mock("./actions", () => ({
  addGroceryItem: jest.fn(async () => ({ ok: true, itemId: "g9" })),
  setNeeded: jest.fn(async () => ({ ok: true, itemId: "g1" })),
  markBought: jest.fn(async () => ({ ok: true, itemId: "g1" })),
  finishItem: jest.fn(async () => ({ ok: true, itemId: "g1" })),
  adjustQuantity: jest.fn(async () => ({ ok: true, itemId: "g1" })),
  editItem: jest.fn(async () => ({ ok: true, itemId: "g1" })),
  forgetItem: jest.fn(async () => ({ ok: true })),
}));
// AddRow mounts DictateSheet, which imports dictate-actions.ts, which imports the "ai" package —
// an ESM-only build jest cannot transform. Mocking the boundary these tests actually cross (same
// pattern as "./actions" above) avoids pulling that dependency in at all.
jest.mock("./dictate-actions", () => ({ parseGroceryDictation: jest.fn() }));
jest.mock("./recipe-actions", () => ({}));

import { GroceriesClient } from "./groceries-client";
import type { GroceryItem } from "./types";

const items: GroceryItem[] = [
  { id: "g1", name: "Rice", category: "pantry", inStock: true, needed: false,
    quantity: null, expiresOn: null, expiryIsEstimate: false, timesAdded: 4, lotId: null, lotVersion: null },
  { id: "g2", name: "Milk", category: "dairy", inStock: false, needed: true,
    quantity: null, expiresOn: null, expiryIsEstimate: false, timesAdded: 9, lotId: null, lotVersion: null },
  { id: "g3", name: "Spinach", category: "produce", inStock: true, needed: true,
    quantity: null, expiresOn: "2026-09-07", expiryIsEstimate: true, timesAdded: 2, lotId: null, lotVersion: null },
  { id: "g4", name: "Old thing", category: "pantry", inStock: false, needed: false,
    quantity: null, expiresOn: null, expiryIsEstimate: false, timesAdded: 1, lotId: null, lotVersion: null },
];

const props = { workspaceId: "11111111-1111-4111-8111-111111111111", items, recipes: [], today: "2026-09-06" };

/** The client reads its view from the URL. */
function page(view: "stock" | "buy" | "recipes", shown = items) {
  mockSearch = `view=${view}`;
  return <GroceriesClient {...props} items={shown} />;
}

describe("GroceriesClient", () => {
  it("shows recipes in place of the grocery lists", () => {
    render(page("recipes"));
    expect(screen.getByRole("button", { name: "Add recipe" })).toBeInTheDocument();
    expect(screen.queryByText("Milk")).not.toBeInTheDocument();
  });

  it("shows in-stock items in the pantry view, archived excluded", () => {
    render(page("stock"));
    expect(screen.getByText("Rice")).toBeInTheDocument();
    expect(screen.getByText("Spinach")).toBeInTheDocument();
    expect(screen.queryByText("Milk")).not.toBeInTheDocument();
    expect(screen.queryByText("Old thing")).not.toBeInTheDocument();
  });

  it("shows needed items in the shopping view, including one we still have", () => {
    render(page("buy"));
    expect(screen.getByText("Milk")).toBeInTheDocument();
    expect(screen.getByText("Spinach")).toBeInTheDocument();
    expect(screen.queryByText("Rice")).not.toBeInTheDocument();
  });

  it("offers the sort control in the pantry only", () => {
    const { rerender } = render(page("stock"));
    expect(screen.getByRole("group", { name: /sort/i })).toBeInTheDocument();

    rerender(page("buy"));
    expect(screen.queryByRole("group", { name: /sort/i })).not.toBeInTheDocument();
  });

  it("hides the category filter until a view gets long", () => {
    render(page("stock"));
    expect(screen.queryByRole("group", { name: /filter/i })).not.toBeInTheDocument();
  });

  // Regression: the threshold used to read the already-filtered count, so picking a small category
  // in a long list hid the whole bar — "All" included — while the filter stayed active, with no way
  // back to the full list.
  it("keeps the filter bar reachable after selecting a small category", () => {
    const many: GroceryItem[] = Array.from({ length: 20 }, (_, i) => ({
      id: `m${i}`,
      name: `Item ${String(i).padStart(2, "0")}`,
      category: i < 3 ? "dairy" : "pantry",
      inStock: true,
      needed: false,
      quantity: null,
      expiresOn: null,
      expiryIsEstimate: false,
      timesAdded: 1, lotId: null, lotVersion: null,
    }));

    render(page("stock", many));
    const filter = screen.getByRole("group", { name: /filter/i });

    fireEvent.click(screen.getByRole("button", { name: /dairy/i }));

    expect(filter).toBeInTheDocument();
    const all = screen.getByRole("button", { name: "All" });
    fireEvent.click(all);
    expect(screen.getAllByText(/^Item /)).toHaveLength(20);
  });

  it("shows an empty state when a view has nothing", () => {
    render(page("buy", []));
    expect(screen.getByText(/list is empty/i)).toBeInTheDocument();
  });

  it("groups pantry items under category headers when sorted by name", () => {
    render(page("stock"));
    fireEvent.click(screen.getByRole("button", { name: "By name" }));

    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(["Fruits & vegetables", "Baking & other pantry"]);
    expect(screen.getByText("Rice")).toBeInTheDocument();
  });

  it("drops the category headers once a category filter narrows the list", () => {
    const many: GroceryItem[] = Array.from({ length: 20 }, (_, i) => ({
      ...props.items[0], id: `n${i}`, name: `Item ${String(i).padStart(2, "0")}`,
      category: i < 3 ? "dairy" : "pantry",
    }));
    render(page("stock", many));
    fireEvent.click(screen.getByRole("button", { name: "By name" }));
    fireEvent.click(screen.getByRole("button", { name: /dairy/i }));

    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
  });
});

it("retains the selected workspace in both view links", () => {
  render(page("buy"));
  for (const [label, view] of [["Shopping list", "buy"], ["Pantry", "stock"]]) {
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", `/groceries?view=${view}&workspace=${props.workspaceId}`);
  }
});

it("shopping ignores a pantry category filter and shows no category controls", () => {
  const many = Array.from({ length: 20 }, (_, i): GroceryItem => ({
    ...props.items[0], id: `m${i}`, name: `Product ${i}`, category: i < 3 ? "dairy" : "pantry", needed: true,
  }));
  const { rerender } = render(page("stock", many));
  fireEvent.click(screen.getByRole("button", { name: /dairy/i }));
  rerender(page("buy", many));
  expect(screen.queryByRole("group", { name: /filter/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Category" })).not.toBeInTheDocument();
  expect(screen.getAllByText(/^Product /)).toHaveLength(20);
});

describe("pantry search", () => {
  const stocked = (id: string, name: string, extra: Partial<GroceryItem> = {}): GroceryItem => ({
    id, name, category: "pantry", inStock: true, needed: false, quantity: 1, expiresOn: null,
    expiryIsEstimate: false, timesAdded: 1, lotId: `lot-${id}`, lotVersion: 1, ...extra,
  });
  const pantry = [stocked("p1", "Paneer", { category: "dairy" }), stocked("p2", "Spinach"), stocked("p3", "Pan masala")];
  const search = () => screen.getByRole("searchbox", { name: "Search pantry" });

  it("shows only items whose name contains the text, case-insensitively", () => {
    render(page("stock", pantry));
    fireEvent.change(search(), { target: { value: "PAN" } });
    expect(screen.getByText("Paneer")).toBeInTheDocument();
    expect(screen.getByText("Pan masala")).toBeInTheDocument();
    expect(screen.queryByText("Spinach")).not.toBeInTheDocument();
    expect(screen.getByText("2 matching items")).toBeInTheDocument();
  });

  it("lists typo matches under Similar", () => {
    render(page("stock", pantry));
    fireEvent.change(search(), { target: { value: "panner" } });
    expect(screen.getByRole("heading", { name: "Similar" })).toBeInTheDocument();
    expect(screen.getByText("Paneer")).toBeInTheDocument();
    expect(screen.queryByText("Spinach")).not.toBeInTheDocument();
  });

  it("says so when nothing matches, and clearing brings everything back", () => {
    render(page("stock", pantry));
    fireEvent.change(search(), { target: { value: "xyz" } });
    expect(screen.getByText(/No items match/)).toHaveTextContent("No items match “xyz”.");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(search()).toHaveValue("");
    expect(screen.getByText("Spinach")).toBeInTheDocument();
  });

  it("drops category headers while searching", () => {
    render(page("stock", pantry));
    fireEvent.click(screen.getByRole("button", { name: "By name" }));
    fireEvent.change(search(), { target: { value: "pan" } });
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
  });

  it("is not offered on the shopping list", () => {
    render(page("buy", pantry));
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
});

// Regression: expired stock used to render in a "Check expired stock" section and again in the
// list, and once per expired batch inside that section.
it("Bought on the shopping list adds stock only while the item is still needed", async () => {
  const { markBought } = jest.requireMock("./actions") as { markBought: jest.Mock };
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const milk = { ...items[1], id: "33333333-3333-4333-8333-333333333333" };
  render(page("buy", [milk]));
  fireEvent.click(screen.getByRole("button", { name: "Bought Milk" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(markBought).toHaveBeenCalledWith(
    expect.objectContaining({ itemId: milk.id, onlyIfNeeded: true }),
  ));
});

it("shows an expired item exactly once", () => {
  const expired: GroceryItem = { id: "e1", name: "Curd", category: "dairy", inStock: true, needed: false,
    quantity: 2, expiresOn: "2026-09-01", expiryIsEstimate: false, timesAdded: 1, lotId: "lot-e1", lotVersion: 1 };
  render(page("stock", [expired]));
  expect(screen.getAllByText("Curd")).toHaveLength(1);
  expect(screen.queryByText("Check expired stock")).not.toBeInTheDocument();
});
