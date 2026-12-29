import { checkRecipe, recipeDraftSchema, toRecipeDraft } from "./recipe-schema";

const row = (name: string, staple = false) => ({ name, amount: "2 cups", staple });
const item = (name: string, inStock: boolean, needed = false) => ({ name, inStock, needed });

describe("checkRecipe", () => {
  it("splits by name only, ignoring case and spaces, whatever the amount", () => {
    const { buy, have } = checkRecipe([row("onions "), row("Paneer")], [item("Onions", true), item("Milk", true)]);
    expect(have).toEqual([expect.objectContaining({ name: "onions ", ticked: false })]);
    expect(buy).toEqual([expect.objectContaining({ name: "Paneer", ticked: true })]);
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
