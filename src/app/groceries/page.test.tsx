import GroceriesPage from "./page";

const query = { select: jest.fn(), eq: jest.fn() };
const recipesOrder = jest.fn();
const recipesQuery: Record<string, unknown> = { select: () => recipesQuery, eq: () => recipesQuery, order: recipesOrder };
const client = { auth: { getUser: async () => ({ data: { user: { id: "user" } }, error: null }) }, from: jest.fn((table: string) => (table === "recipes" ? recipesQuery : query)) };
jest.mock("@/lib/supabase/server", () => ({
  createClient: async () => client,
  getUser: async () => client.auth.getUser(),
}));
jest.mock("next/navigation", () => ({ redirect: jest.fn((url: string) => { throw new Error(url); }) }));
jest.mock("./groceries-client", () => ({ GroceriesClient: () => null }));

beforeEach(() => { jest.clearAllMocks(); query.select.mockReturnValue(query); recipesOrder.mockResolvedValue({ data: [], error: null }); });

it("preserves workspace when canonicalizing the view", async () => {
  await expect(GroceriesPage({ searchParams: Promise.resolve({ workspace: "second" }) }))
    .rejects.toThrow("/groceries?view=buy&workspace=second");
});
it("surfaces membership failures", async () => {
  query.eq.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
  await expect(GroceriesPage({ searchParams: Promise.resolve({ view: "buy" }) })).rejects.toThrow("Could not load grocery workspaces");
});
it("surfaces item failures instead of rendering an empty list", async () => {
  query.eq.mockResolvedValueOnce({ data: [{ workspaces: { id: "first", kind: "household" } }], error: null });
  query.eq.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
  await expect(GroceriesPage({ searchParams: Promise.resolve({ view: "buy" }) })).rejects.toThrow("Could not load grocery items");
});

// Regression (Important 1): `workspace ?? households[0]?.id` handed the raw query parameter to the
// item query. A malformed value threw the user to the error boundary, a foreign UUID rendered a
// working-looking page whose every add failed, and a *work* workspace rendered a grocery list —
// which docs/product.md says households own. /board already validates the same parameter.
it("ignores a workspace parameter that is not one of the user's households", async () => {
  query.eq.mockResolvedValueOnce({ data: [{ workspaces: { id: "first", kind: "household" } }], error: null });
  query.eq.mockResolvedValueOnce({ data: [], error: null });

  await GroceriesPage({ searchParams: Promise.resolve({ view: "buy", workspace: "not-a-uuid" }) });

  expect(query.eq).toHaveBeenLastCalledWith("workspace_id", "first");
});

it("ignores a work workspace the user does belong to", async () => {
  query.eq.mockResolvedValueOnce({
    data: [
      { workspaces: { id: "home", kind: "household" } },
      { workspaces: { id: "office", kind: "work" } },
    ],
    error: null,
  });
  query.eq.mockResolvedValueOnce({ data: [], error: null });

  await GroceriesPage({ searchParams: Promise.resolve({ view: "buy", workspace: "office" }) });

  expect(query.eq).toHaveBeenLastCalledWith("workspace_id", "home");
});

it("maps each item's stock row onto it, and items without one to out of stock", async () => {
  query.eq.mockResolvedValueOnce({ data: [{ workspaces: { id: "home", kind: "household" } }], error: null });
  query.eq.mockResolvedValueOnce({ data: [
    { id: "milk", name: "Milk", category: "dairy", needed: true, times_added: 2,
      grocery_lots: { id: "lot", quantity: 2, expires_on: "2026-09-12", expiry_is_estimate: true, version: 4 } },
    { id: "salt", name: "Salt", category: "pantry", needed: true, times_added: 1, grocery_lots: null },
  ], error: null });
  const page = await GroceriesPage({ searchParams: Promise.resolve({ view: "stock" }) });
  expect(page.props.children.props.items).toEqual([
    expect.objectContaining({ id: "milk", inStock: true, lotId: "lot", lotVersion: 4, quantity: 2, expiresOn: "2026-09-12", expiryIsEstimate: true }),
    expect.objectContaining({ id: "salt", inStock: false, lotId: null, lotVersion: null, quantity: null, expiresOn: null, expiryIsEstimate: false }),
  ]);
});

it("keeps the lists working when recipes cannot be loaded", async () => {
  const logged = jest.spyOn(console, "error").mockImplementation(() => {});
  query.eq.mockResolvedValueOnce({ data: [{ workspaces: { id: "home", kind: "household" } }], error: null });
  query.eq.mockResolvedValueOnce({ data: [], error: null });
  recipesOrder.mockResolvedValue({ data: null, error: { message: "no such table" } });
  const page = await GroceriesPage({ searchParams: Promise.resolve({ view: "buy" }) });
  expect(page.props.children.props.recipes).toBeNull();
  expect(logged).toHaveBeenCalled();
  logged.mockRestore();
});
