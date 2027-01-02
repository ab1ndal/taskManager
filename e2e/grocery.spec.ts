import { test, expect, type Page } from "@playwright/test";
import { adminClient, cleanupUiWrites, WORKSPACE_NAME } from "./fixtures";

// Seeded names carry the E2E marker so the scoped teardown can find them: the dev project is
// shared with everyday local work (tasks/lessons.md L14).
//
// Each test seeding a row uses its own name rather than one shared `ITEM` const: the first test
// leaves its row archived and on the shopping list, and a second test reusing that name would then
// depend on what the first left behind in a database shared with everyday local work. Names still
// share the `E2E ` prefix so the teardown's `.like("name", "E2E %")` collects them all.

test.afterEach(async () => {
  await cleanupUiWrites();
});

/** Pantry adds open a dialog for the amount; Add there commits with whatever it holds. */
async function addToPantry(page: Page, name: string, quantity?: string) {
  const input = page.getByRole("textbox", { name: /add an item/i });
  await input.fill(name);
  // Enter does nothing until the page has hydrated, which is when Add becomes enabled.
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeEnabled();
  await input.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Quantity")).toHaveValue("1");
  if (quantity) await dialog.getByLabel("Quantity").fill(quantity);
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test.describe("grocery list", () => {
  test("walks a full loop: add, need, bought, finish, re-add", async ({ page }) => {
    const ITEM = "E2E Bananas loop";
    await page.goto("/groceries?view=stock");

    // Add to the pantry: Enter asks for the amount, Add commits.
    await addToPantry(page, ITEM);
    await expect(page.getByText(ITEM)).toBeVisible();

    // Low stock: one tap puts it on the list while it stays in the pantry.
    const row = page.locator("li", { hasText: ITEM });
    await row.getByRole("button", { name: /need/i }).click();
    await expect(row.getByRole("button", { name: /need/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // The tab, not a reload: Need shows before it is saved, and a fresh page load can win that race.
    await page.getByRole("link", { name: "Shopping list", exact: true }).click();
    await expect(page.getByText(ITEM)).toBeVisible();

    // Bought returns it to the pantry and takes it off the list.
    await page.getByRole("button", { name: new RegExp(`bought ${ITEM}`, "i") }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByText(ITEM)).toBeHidden();

    // Finished puts it back on the list.
    await page.goto("/groceries?view=stock");
    await page.locator("li", { hasText: ITEM }).getByRole("button", { name: /actions/i }).click();
    await page.getByRole("menuitem", { name: "Finished" }).click();
    await expect(page.getByText(ITEM)).toBeHidden();

    await page.goto("/groceries?view=buy");
    await expect(page.getByText(ITEM)).toBeVisible();

    // Typing it into the pantry means it was bought, so it comes off the list.
    await page.goto("/groceries?view=stock");
    await addToPantry(page, ITEM);
    await page.goto("/groceries?view=buy");
    await expect(page.getByRole("button", { name: new RegExp(`bought ${ITEM}`, "i") })).toBeHidden();
    await page.goto("/groceries?view=stock");
    await expect(page.getByRole("button", { name: `Actions for ${ITEM}` })).toBeVisible();
  });

  test("re-adding an archived item resurrects one row rather than duplicating it", async ({
    page,
  }) => {
    const ITEM = "E2E Bananas readd";
    await page.goto("/groceries?view=stock");
    // Scoped to an <li> that carries a row's own Actions menu, so a plain `hasText` match can
    // never be satisfied by the add row's suggestion chip — that chip is a <li> too, and it
    // repeats the item's name with no menu of its own. Without this, the final assertion below
    // was satisfied by the chip alone (rendered client-side from the input's uncommitted text)
    // before the re-add's own POST had landed, so the test returned early and the still-in-flight
    // write got cancelled by the next test's context teardown — inserting the lowercased name
    // after this test's own cleanup had already run.
    const row = (name: string) =>
      page
        .locator("li")
        .filter({ has: page.getByRole("button", { name: /actions/i }) })
        .filter({ hasText: new RegExp(name, "i") });

    await addToPantry(page, ITEM);
    await expect(row(ITEM)).toBeVisible();

    await row(ITEM).getByRole("button", { name: /actions/i }).click();
    await page.getByRole("menuitem", { name: "Finished" }).click();
    await expect(row(ITEM)).toBeHidden();

    // Off the list as well as out of the pantry is what archives it.
    await page.goto("/groceries?view=buy");
    await row(ITEM).getByRole("button", { name: /actions/i }).click();
    await page.getByRole("menuitem", { name: "Remove from list" }).click();
    await expect(row(ITEM)).toBeHidden();
    await page.goto("/groceries?view=stock");

    // Different case and trailing space: the unique index is on lower(btrim(name)).
    await addToPantry(page, `${ITEM.toLowerCase()} `);
    await expect(row(ITEM)).toHaveCount(1);
  });

  test("the sort control appears in the pantry only", async ({ page }) => {
    await page.goto("/groceries?view=stock");
    await expect(page.getByRole("group", { name: /sort/i })).toBeVisible();

    await page.goto("/groceries?view=buy");
    await expect(page.getByRole("group", { name: /sort/i })).toBeHidden();
  });

  test("/groceries redirects to a canonical view", async ({ page }) => {
    await page.goto("/groceries");
    await expect(page).toHaveURL(/\/groceries\?view=buy/);
  });
});

test("edits pantry details and retains workspace between views", async ({ page }) => {
  const name = "E2E Milk edit";
  await page.goto("/groceries?view=stock");
  await addToPantry(page, name);
  const row = page.locator("li").filter({ has: page.getByRole("button", { name: `Actions for ${name}` }) });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /actions/i }).click();
  await page.getByRole("menuitem", { name: "Edit item" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: /^Category/ }).selectOption("dairy");
  await dialog.getByLabel("Quantity").fill("3");
  await dialog.getByRole("combobox", { name: "Expiry", exact: true }).selectOption("date");
  await dialog.getByLabel("Expiry date", { exact: true }).fill("2020-01-01");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByText("3", { exact: true })).toBeVisible();
  await expect(row.getByText("expired", { exact: true }).first()).toBeVisible();
  await row.getByRole("button", { name: "Still good" }).click();
  await expect(row.getByText("expired", { exact: true })).toHaveCount(0);
  await row.getByRole("button", { name: "Need", exact: true }).click();
  await expect(row.getByRole("button", { name: "Need", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Shopping list", exact: true }).click();
  await expect(page).toHaveURL(/view=buy&workspace=/);
  const workspace = new URL(page.url()).searchParams.get("workspace");
  expect(workspace).toBeTruthy();
  await expect(page.getByText("have 3", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Pantry", exact: true }).click();
  await expect(page).toHaveURL(/view=stock&workspace=/);
  expect(new URL(page.url()).searchParams.get("workspace")).toBe(workspace);
});

test("merges repeat purchases into one row and shows expired stock once", async ({ page }) => {
  const name = "E2E Milk merge";
  await page.goto("/groceries?view=buy");
  await expect(page.getByRole("combobox", { name: "Category" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Add an item" }).fill(name);
  await page.getByRole("textbox", { name: "Add an item" }).press("Enter");
  await page.getByRole("button", { name: `Bought ${name}` }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: /another batch/ })).toHaveCount(0);
  await dialog.getByLabel("Quantity").fill("2");
  await dialog.getByRole("combobox", { name: "Expiry", exact: true }).selectOption("date");
  await dialog.getByLabel("Expiry date", { exact: true }).fill("2020-01-01");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("link", { name: "Pantry", exact: true }).click();
  const row = page.locator("li").filter({ has: page.getByRole("button", { name: `Actions for ${name}` }) });
  await expect(row.getByText("2", { exact: true })).toBeVisible();

  // A later trip with a later date adds to the count and keeps the earlier, expired date.
  await row.getByRole("button", { name: /actions/i }).click();
  await page.getByRole("menuitem", { name: "Record purchase" }).click();
  await dialog.getByLabel("Quantity").fill("3");
  await dialog.getByRole("combobox", { name: "Expiry", exact: true }).selectOption("date");
  await dialog.getByLabel("Expiry date", { exact: true }).fill("2100-01-01");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByText("5", { exact: true })).toBeVisible();
  await expect(row.getByText("expired", { exact: true })).toBeVisible();
  await expect(page.getByText(name, { exact: true })).toHaveCount(1);
  await expect(row.getByRole("button", { name: /batch/ })).toHaveCount(0);

  const tooSmall = await page.locator('button, input, select, summary').evaluateAll((els) => els
    .filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().height < 44)
    .map((el) => ({ text: el.textContent, height: el.getBoundingClientRect().height })));
  expect(tooSmall).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Gone clears the stock and puts it back on the list.
  await row.getByRole("button", { name: "Gone", exact: true }).click();
  await expect(row).toBeHidden();
  await page.getByRole("link", { name: "Shopping list", exact: true }).click();
  await expect(page.getByRole("button", { name: `Bought ${name}` })).toBeVisible();
});

test("searches the pantry by part of a name, with typo matches under Similar", async ({ page }) => {
  await page.goto("/groceries?view=stock");
  await addToPantry(page, "E2E Search paneer");
  await addToPantry(page, "E2E Search spinach");
  const search = page.getByRole("searchbox", { name: "Search pantry" });

  await search.fill("search pan");
  await expect(page.getByText("E2E Search paneer", { exact: true })).toBeVisible();
  await expect(page.getByText("E2E Search spinach", { exact: true })).toBeHidden();

  await search.fill("spinnach");
  await expect(page.getByRole("heading", { name: "Similar" })).toBeVisible();
  await expect(page.getByText("E2E Search spinach", { exact: true })).toBeVisible();
  await expect(page.getByText("E2E Search paneer", { exact: true })).toBeHidden();

  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByText("E2E Search paneer", { exact: true })).toBeVisible();
  await expect(page.getByText("E2E Search spinach", { exact: true })).toBeVisible();
});

/** The count in the database, which is what the other phone will see. Null once the stock is gone. */
async function savedQuantity(name: string): Promise<number | null> {
  const { data, error } = await adminClient()
    .from("grocery_items")
    .select("grocery_lots(quantity), workspaces!inner(name)")
    .eq("name", name)
    .eq("workspaces.name", WORKSPACE_NAME)
    .single();
  if (error) throw error;
  return (data.grocery_lots as unknown as { quantity: number } | null)?.quantity ?? null;
}

test("a rapid burst shows every tap, never steps back, and saves the right count", async ({ page }) => {
  const name = "E2E Burst eggs";
  await page.goto("/groceries?view=stock");
  await addToPantry(page, name, "5");
  const row = page.locator("li").filter({ has: page.getByRole("button", { name: `Actions for ${name}` }) });
  const count = row.locator(".tabular-nums");
  await expect(count).toHaveText("5");

  // Every value the count ever shows, so a flash of the old number between two saves is caught.
  await count.evaluate((el) => {
    const seen: string[] = [];
    (window as unknown as { __counts: string[] }).__counts = seen;
    new MutationObserver(() => seen.push(el.textContent ?? "")).observe(el, {
      characterData: true, childList: true, subtree: true,
    });
  });
  const more = row.getByRole("button", { name: `One more ${name}` });
  for (let i = 0; i < 6; i++) await more.click();
  await expect(count).toHaveText("11", { timeout: 500 });
  // Long enough for the first save to be on its way, so the next taps land on top of it.
  await page.waitForTimeout(450);
  for (let i = 0; i < 2; i++) await more.click();

  await expect.poll(() => savedQuantity(name)).toBe(13);
  await page.waitForTimeout(1_500);
  expect(await page.evaluate(() => (window as unknown as { __counts: string[] }).__counts)).toEqual(
    ["6", "7", "8", "9", "10", "11", "12", "13"],
  );

  await page.reload();
  await expect(count).toHaveText("13");
});

test("taps made just before leaving the page are saved, and zero moves the item to the list", async ({ page }) => {
  const name = "E2E Leaving butter";
  await page.goto("/groceries?view=stock");
  await addToPantry(page, name, "3");
  const row = page.locator("li").filter({ has: page.getByRole("button", { name: `Actions for ${name}` }) });
  const fewer = row.getByRole("button", { name: `One fewer ${name}` });
  await fewer.click();
  await page.getByRole("link", { name: "Shopping list", exact: true }).click();
  await expect.poll(() => savedQuantity(name)).toBe(2);

  // A tap, not a goto: the returning save updates the address once more, and a goto collides with it.
  await page.getByRole("link", { name: "Pantry", exact: true }).click();
  await expect(row.locator(".tabular-nums")).toHaveText("2");
  await fewer.click();
  await fewer.click();
  await expect(row.locator(".tabular-nums")).toHaveText("0");
  await expect(row).toBeHidden();
  await page.getByRole("link", { name: "Shopping list", exact: true }).click();
  await expect(page.getByRole("button", { name: `Bought ${name}` })).toBeVisible();
  await expect.poll(() => savedQuantity(name)).toBeNull();
});

// 0 ms: the taps are still waiting to be sent. 430 ms: their request has just left.
for (const wait of [0, 430]) {
  test(`taps made ${wait} ms before a reload are saved`, async ({ page }) => {
    const name = `E2E Reload yogurt ${wait}`;
    await page.goto("/groceries?view=stock");
    await addToPantry(page, name, "5");
    const row = page.locator("li").filter({ has: page.getByRole("button", { name: `Actions for ${name}` }) });
    for (let i = 0; i < 3; i++) await row.getByRole("button", { name: `One more ${name}` }).click();
    await page.waitForTimeout(wait);
    await page.reload();
    await expect.poll(() => savedQuantity(name)).toBe(8);
  });
}
