import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

jest.mock("./actions", () => ({ addGroceryItem: jest.fn(async () => ({ ok: true, itemId: "g9" })) }));
jest.mock("./recipe-actions", () => ({
  parseRecipe: jest.fn(),
  saveRecipe: jest.fn(async () => ({ ok: true, recipeId: "r1" })),
  deleteRecipe: jest.fn(async () => ({ ok: true })),
}));
jest.mock("./shrink-photo", () => ({ shrinkPhoto: jest.fn(async (file: Blob) => file) }));
jest.mock("@/components/toaster", () => ({ toast: jest.fn() }));

import { toast } from "@/components/toaster";
import { addGroceryItem } from "./actions";
import { deleteRecipe, parseRecipe, saveRecipe } from "./recipe-actions";
import { RecipesView } from "./recipes-view";
import type { GroceryItem } from "./types";

const grocery = (name: string, inStock: boolean, needed = false): GroceryItem => ({
  id: name, name, category: "pantry", inStock, needed, quantity: null, expiresOn: null,
  expiryIsEstimate: false, timesAdded: 1, lotId: null, lotVersion: null,
});
const recipe = {
  id: "r1", name: "Palak Paneer", servings: "4", note: "less cream", steps: "Blanch\nFry",
  ingredients: [
    { name: "Paneer", amount: "400 g", staple: false },
    { name: "Cream", amount: "1/4 cup", staple: false },
    { name: "Milk", amount: null, staple: false },
    { name: "Salt", amount: null, staple: true },
    { name: "Onions", amount: "2", staple: false },
  ],
};
const show = (recipes: (typeof recipe)[] | null = [recipe]) => render(
  <RecipesView workspaceId="w" recipes={recipes} items={[grocery("Onions", true), grocery("Milk", false, true)]} />,
);

// jsdom does not implement showModal().
HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };

beforeEach(() => jest.clearAllMocks());

it("tells what to buy and adds only the ticked names to the shopping list", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /palak paneer.*2 to buy/i }));
  expect(screen.getByRole("checkbox", { name: /paneer/i })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: /milk/i })).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: /salt/i })).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: /onions/i })).not.toBeChecked();

  fireEvent.click(screen.getByRole("checkbox", { name: /cream/i }));
  fireEvent.click(screen.getByRole("checkbox", { name: /onions/i }));
  fireEvent.click(screen.getByRole("button", { name: "Add 2 to shopping list" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("Added 2 items to your shopping list"));
  expect(jest.mocked(addGroceryItem).mock.calls.map(([input]) => input)).toEqual([
    { workspaceId: "w", name: "Paneer", target: "list" },
    { workspaceId: "w", name: "Onions", target: "list" },
  ]);
});

it("adds the pantry's own name, so a plural does not become a second item", async () => {
  render(<RecipesView workspaceId="w" recipes={[recipe]} items={[grocery("Onion", true)]} />);
  fireEvent.click(screen.getByRole("button", { name: /palak paneer/i }));
  for (const name of [/paneer/i, /cream/i, /milk/i, /onions/i]) fireEvent.click(screen.getByRole("checkbox", { name }));
  fireEvent.click(screen.getByRole("button", { name: "Add 1 to shopping list" }));
  await waitFor(() => expect(addGroceryItem).toHaveBeenCalledWith({ workspaceId: "w", name: "Onion", target: "list" }));
  expect(addGroceryItem).toHaveBeenCalledTimes(1);
});

it("names what could not be added and stays open", async () => {
  jest.mocked(addGroceryItem).mockResolvedValueOnce({ ok: false, error: "no" });
  show();
  fireEvent.click(screen.getByRole("button", { name: /palak paneer/i }));
  fireEvent.click(screen.getByRole("button", { name: "Add 2 to shopping list" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't add Paneer");
});

it("reads screenshots, lets them be corrected, and saves only on confirm", async () => {
  jest.mocked(parseRecipe).mockResolvedValue({ ok: true, draft: recipe });
  show([]);
  fireEvent.click(screen.getByRole("button", { name: "Add recipe" }));
  expect(screen.getByRole("button", { name: "Read recipe" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Recipe screenshots"), { target: { files: [new File(["x"], "a.png"), new File(["y"], "b.png")] } });
  fireEvent.change(screen.getByLabelText(/note/i), { target: { value: "less cream" } });
  fireEvent.click(screen.getByRole("button", { name: "Read recipe" }));

  await screen.findByRole("heading", { name: "Check the recipe" });
  const sent = jest.mocked(parseRecipe).mock.calls[0][0];
  expect(sent.getAll("image")).toHaveLength(2);
  expect(sent.get("note")).toBe("less cream");
  expect(saveRecipe).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Remove Salt" }));
  fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("Recipe saved"));
  const saved = jest.mocked(saveRecipe).mock.calls[0][0];
  expect(saved.recipeId).toBeNull();
  expect(saved.draft.ingredients.map((row) => row.name)).toEqual(["Paneer", "Cream", "Milk", "Onions"]);
});

it("ignores a reading that arrives after Cancel", async () => {
  let reply!: (value: Awaited<ReturnType<typeof parseRecipe>>) => void;
  jest.mocked(parseRecipe).mockReturnValue(new Promise((resolve) => { reply = resolve; }));
  show([]);
  fireEvent.click(screen.getByRole("button", { name: "Add recipe" }));
  fireEvent.change(screen.getByLabelText("Recipe screenshots"), { target: { files: [new File(["x"], "a.png")] } });
  fireEvent.click(screen.getByRole("button", { name: "Read recipe" }));
  await waitFor(() => expect(parseRecipe).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  reply({ ok: true, draft: recipe });
  await Promise.resolve();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("deletes only after confirmation", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /palak paneer/i }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(deleteRecipe).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Palak Paneer" }));
  await waitFor(() => expect(deleteRecipe).toHaveBeenCalledWith({ workspaceId: "w", recipeId: "r1" }));
});

it("says when recipes could not be loaded instead of showing none", () => {
  show(null);
  expect(screen.getByRole("alert")).toHaveTextContent(/load your recipes/);
});
