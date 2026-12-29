import { checkRecipe, recipeDraftSchema, toRecipeDraft } from "./recipe-schema";

const row = (name: string, staple = false) => ({ name, amount: "2 cups", staple });
const item = (name: string, inStock: boolean, needed = false) => ({ name, inStock, needed });

describe("checkRecipe", () => {
  it("splits by name only, ignoring case and spaces, whatever the amount", () => {
    const { buy, have } = checkRecipe([row("onions "), row("Paneer")], [item("Onions", true), item("Milk", true)]);
    expect(have).toEqual([expect.objectContaining({ name: "onions ", ticked: false })]);
    expect(buy).toEqual([expect.objectContaining({ name: "Paneer", ticked: true })]);
  });

  it.each([["Onions", "Onion"], ["Onion", "Onions"], ["Tomatoes", "tomato"], ["Green chilies", "Green Chili"], ["Berries", "Berry"],
    ["Bay leaves", "Bay leaf"], ["Radishes", "Radish"], ["Cookies", "Cookie"]])(
    "matches %s with %s and lists the pantry's name",
    (ingredient, known) => {
      const { buy, have } = checkRecipe([row(ingredient)], [item(known, true)]);
      expect(buy).toEqual([]);
      expect(have).toEqual([expect.objectContaining({ name: ingredient, listName: known })]);
    },
  );

  it("keeps different products apart", () => {
    const { have } = checkRecipe([row("Green onions"), row("Coconut milk")], [item("Onion", true), item("Milk", true)]);
    expect(have).toEqual([]);
  });

  it("reads a pantry holding both forms as one product, whatever their order", () => {
    const both = [item("Onions", false, true), item("Onion", true)];
    for (const items of [both, [...both].reverse()]) {
      expect(checkRecipe([row("Onions")], items).have).toEqual([
        expect.objectContaining({ listName: "Onion", onList: true, ticked: false }),
      ]);
    }
  });

  it("prefers the exact name when neither form is in stock", () => {
    expect(checkRecipe([row("Onions")], [item("Onion", false), item("Onions", false)]).buy)
      .toEqual([expect.objectContaining({ listName: "Onions" })]);
  });

  it("treats a known item that ran out as something to buy", () => {
    expect(checkRecipe([row("Milk")], [item("Milk", false)]).buy).toEqual([expect.objectContaining({ ticked: true })]);
  });

  it("does not tick staples or what is already on the list", () => {
    const { buy } = checkRecipe([row("Salt", true), row("Milk")], [item("Milk", false, true)]);
    expect(buy).toEqual([
      expect.objectContaining({ name: "Salt", ticked: false, onList: false }),
      expect.objectContaining({ name: "Milk", ticked: false, onList: true }),
    ]);
  });
});

it("turns an untidy model reply into a draft that can be saved", () => {
  const draft = toRecipeDraft({
    name: " Dal ", servings: " ", steps: ["Boil", " ", "Temper"],
    ingredients: [{ name: "x".repeat(150), amount: "", staple: false }, { name: " ", amount: "1", staple: false }, { name: "ghee", amount: "1 tbsp", staple: true }],
  }, "less salt");
  expect(draft).toEqual({
    name: "Dal", servings: null, note: "less salt", steps: "Boil\nTemper",
    ingredients: [
      { name: `X${"x".repeat(99)}`, amount: null, staple: false },
      { name: "Ghee", amount: "1 tbsp", staple: true },
    ],
  });
  expect(recipeDraftSchema.safeParse(draft).success).toBe(true);
});
