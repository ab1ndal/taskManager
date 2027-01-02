import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { adminClient, WORKSPACE_NAME } from "./fixtures";

async function householdId() {
  const { data, error } = await adminClient().from("workspaces").select("id").eq("name", WORKSPACE_NAME).single();
  if (error) throw error;
  return data.id as string;
}
async function clear() {
  const admin = adminClient();
  const id = await householdId();
  for (const table of ["money_entries", "money_cards"]) {
    const { error } = await admin.from(table).delete().eq("workspace_id", id);
    if (error) throw error;
  }
}
test.beforeEach(clear);
test.afterEach(clear);

const sheet = (page: Page, name: "New expense" | "New money in" = "New expense") => page.getByRole("group", { name });
/** Day, Tab, amount, Tab, description, Enter: the keys a person would press in Excel. */
async function enter(page: Page, day: string, what: string, amount: string, name?: "New money in") {
  await sheet(page, name).getByLabel("Day").click();
  for (const text of [day, amount, what]) {
    await page.keyboard.type(text);
    await page.keyboard.press(text === what ? "Enter" : "Tab");
  }
}
async function saved() {
  const { data, error } = await adminClient().from("money_entries").select("description, amount_cents, category, card_id, entered_by_member_id")
    .eq("workspace_id", await householdId()).order("created_at");
  if (error) throw error;
  return data;
}

test("rows go in like a spreadsheet, and only an unknown place asks for its category", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  // A choice made before the page is interactive is not seen, so choose again until it is.
  await expect(async () => {
    await page.getByLabel("Card", { exact: true }).selectOption("");
    await page.getByLabel("Card", { exact: true }).selectOption("add");
    await expect(page.getByLabel("Card nickname, never its number")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByLabel("Card nickname, never its number").fill("Blue card");
  await page.getByRole("button", { name: "Add card" }).click();
  await expect(page.getByLabel("Card", { exact: true }).locator("option:checked")).toHaveText("Blue card");

  await expect(page.getByLabel("Paid by")).toHaveCount(0);
  await enter(page, "12", "corner bakery", "6.07+5.51");
  await expect(page.getByLabel("Amount of corner bakery")).toHaveValue("11.58");
  await expect(page.getByLabel("Category of corner bakery")).toHaveValue("restaurants");
  await expect(sheet(page).getByLabel("Day")).toBeFocused();

  const isPhone = test.info().project.name !== "chromium";
  if (isPhone) await expect(page.getByRole("listitem").filter({ hasText: "Blue card" })).toBeVisible();
  else await expect(page.getByLabel("Card of corner bakery").locator("option:checked")).toHaveText("Blue card");

  await enter(page, "13", "Saffron", "20");
  const ask = page.getByRole("region", { name: "What is Saffron?" });
  await expect(ask).toBeVisible();
  await page.reload();
  await ask.getByRole("button", { name: "Restaurants" }).click();
  await expect(page.getByLabel("Category of Saffron")).toHaveValue("restaurants");

  await enter(page, "14", "saffron", "31");
  await expect(page.getByLabel("Amount of saffron", { exact: true })).toHaveValue("31.00");
  await expect(ask).toBeHidden();
  const rows = await saved();
  expect(rows.map((r) => [r.description, r.amount_cents, r.category])).toEqual([
    ["corner bakery", 1158, "restaurants"], ["Saffron", 2000, "restaurants"], ["saffron", 3100, "restaurants"],
  ]);
  expect(rows[2].card_id && rows[2].entered_by_member_id).toBeTruthy();
});

test("rows pasted from Excel are saved, and a line that cannot be read stays", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  await sheet(page).getByLabel("Description").evaluate((input) => {
    const data = new DataTransfer();
    data.setData("text/plain", "Date\tAmount\tWhat\n11/3/2026\t$6.07\tCorner bakery\n11/4/2026\t2,400.00\tRent");
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByLabel("Amount of Rent")).toHaveValue("2,400.00");
  await page.reload();
  await expect(page.getByText("Date Amount What")).toBeVisible();
  await page.getByRole("button", { name: "Discard Date Amount What" }).click();
  await expect(page.getByText("Date Amount What")).toBeHidden();
  expect(await saved()).toHaveLength(2);
});

test("a lost connection keeps the row and saves it once", async ({ page, context }) => {
  await page.goto("/money?month=2026-11");
  await context.setOffline(true);
  await enter(page, "5", "pizza", "18");
  await expect(page.getByText("1 not saved yet. Kept on this device.")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByLabel("Amount of pizza")).toHaveValue("18.00");
  expect(await saved()).toHaveLength(1);
});

test("a saved cell is corrected in place, and a row can be deleted", async ({ page, isMobile }) => {
  await page.goto("/money?month=2026-11");
  if (isMobile) await page.getByRole("button", { name: "Money in", exact: true }).click();
  await enter(page, "15", "salary", "2100", "New money in");
  const amount = page.getByLabel("Amount of salary");
  await expect(amount).toHaveValue("2,100.00");
  await amount.fill("2000+50");
  await amount.press("Enter");
  await expect(amount).toHaveValue("2,050.00");
  await page.reload();
  if (isMobile) await page.getByRole("button", { name: "Money in", exact: true }).click();
  await expect(amount).toHaveValue("2,050.00");
  await page.getByRole("button", { name: "More for salary" }).click();
  await expect(page.getByText(/Added by/)).toHaveCount(0);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Confirm deleting salary" }).click();
  await expect(page.getByText("No money in yet.")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`the month and the entry sheet are readable and fit in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const id = await householdId();
    const base = { workspace_id: id, kind: "expense", batch_id: crypto.randomUUID(), category: "office" };
    const card = await adminClient().from("money_cards").insert({ workspace_id: id, name: "Blue card" }).select("id").single();
    if (card.error) throw card.error;
    const { error } = await adminClient().from("money_entries").insert([
      { ...base, entry_date: "2026-11-03", amount_cents: 123456, description: "A very long description of a client parking garage downtown", claim: "office", is_unplanned: false, batch_index: 0 },
      { ...base, kind: "income", category: null, income_source: "salary", entry_date: "2026-11-02", amount_cents: 300000, description: "Salary", claim: null, is_unplanned: false, batch_index: 2 },
      { ...base, entry_date: "2026-11-04", amount_cents: 20475, description: "Phone screen", category: "shopping", card_id: card.data.id, claim: null, is_unplanned: true, batch_index: 1 },
    ]);
    if (error) throw error;
    await page.goto("/money?month=2026-11");
    await expect(page.getByLabel("Amount of Phone screen")).toBeVisible();
    await expect(page.getByText("48% of money in")).toBeVisible();
    await expect(page.getByText("$1,235, 86%")).toBeVisible();
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.evaluate(readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"));
      const problems = await page.evaluate(async () => {
        const { axe } = window as unknown as { axe: { run: (o: object) => Promise<{ violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] }> } };
        const result = await axe.run({ runOnly: ["wcag2a", "wcag2aa"] });
        return result.violations.flatMap((v) => v.nodes.map((n) => [v.id, n.html.slice(0, 160), n.failureSummary.slice(0, 200)]));
      });
      expect(problems).toEqual([]);
    };
    await check();
    await page.screenshot({ path: `test-results/money-${test.info().project.name}-${scheme}-month.png` });
    await enter(page, "12", "Saffron", "20");
    await expect(page.getByRole("region", { name: "What is Saffron?" })).toBeVisible();
    const short = await page.locator("main").locator("button, input, select").evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 120)));
    expect(short).toEqual([]);
    await check();
    await page.screenshot({ path: `test-results/money-${test.info().project.name}-${scheme}-add.png` });
  });
}
