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
/** The saved entry: its cells on a wide screen, one row to tap on a phone. */
const row = (page: Page, name: string, amount: string) => page.getByRole("button", { name: new RegExp(`^Edit ${name}, ${amount.replace(".", "\\.")},`) });
async function expectSaved(page: Page, name: string, amount: string) {
  if (isPhone()) await expect(row(page, name, amount)).toBeVisible();
  else await expect(page.getByLabel(`Amount of ${name}`, { exact: true })).toHaveValue(amount);
}
const isPhone = () => test.info().project.use.isMobile === true;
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
  await expectSaved(page, "corner bakery", "11.58");
  await expect(sheet(page).getByLabel("Day")).toBeFocused();

  await expect(isPhone() ? row(page, "corner bakery", "11.58") : page.getByLabel("Card of corner bakery")).toContainText("Blue card");

  await enter(page, "13", "Saffron", "20");
  const ask = page.getByRole("region", { name: "What is Saffron?" });
  await expect(ask).toBeVisible();
  await page.reload();
  await ask.getByRole("button", { name: "Restaurants" }).click();
  await expectSaved(page, "Saffron", "20.00");

  await enter(page, "14", "saffron", "31");
  await expectSaved(page, "saffron", "31.00");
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
  await expectSaved(page, "Rent", "2,400.00");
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
  await expectSaved(page, "pizza", "18.00");
  expect(await saved()).toHaveLength(1);
});

test("money in goes through the same panel, and is corrected and deleted from its row", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  const moneyIn = page.getByRole("button", { name: "Money in", exact: true });
  await expect(async () => {
    await moneyIn.click();
    await expect(moneyIn).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
  }).toPass();
  await enter(page, "15", "salary", "2100", "New money in");
  await row(page, "salary", "2,100.00").click();
  await expect(page.getByText(/Added by/)).toHaveCount(0);
  const dialog = page.getByRole("dialog").first();
  await dialog.getByLabel("Amount").fill("2000+50");
  await dialog.getByRole("button", { name: "Save" }).click();
  await row(page, "salary", "2,050.00").click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Confirm deleting salary" }).click();
  await expect(page.getByText(/No money in yet/)).toBeVisible();
});

test("an expense is corrected, in its cell on a wide screen", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  await enter(page, "3", "pizza", "18");
  await expectSaved(page, "pizza", "18.00");
  if (isPhone()) {
    await row(page, "pizza", "18.00").click();
    await page.getByRole("dialog").first().getByLabel("Amount").fill("20.50");
    await page.getByRole("dialog").first().getByRole("button", { name: "Save" }).click();
  } else {
    await page.getByLabel("Amount of pizza").fill("20.50");
    await page.getByLabel("Amount of pizza").press("Enter");
  }
  await expect.poll(async () => (await saved())[0].amount_cents).toBe(2050);
});

test("a date comes from the calendar or the arrow keys, and stays for the next row", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  const day = sheet(page).getByLabel("Day");
  await expect(async () => {
    await page.getByLabel("Pick the date").fill("2026-11-17");
    await expect(day).toHaveValue("17", { timeout: 1000 });
  }).toPass();
  await day.press("ArrowUp");
  await expect(day).toHaveValue("18");
  await page.getByLabel("Pick the date").fill("2026-10-30");
  await expect(day).toHaveValue("10/30");
  await sheet(page).getByLabel("Amount").fill("9");
  await sheet(page).getByLabel("Description").fill("pizza");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Added pizza, Oct 30, $9.00.")).toBeVisible();
  await expect(day).toHaveValue("10/30");
});

test("a pair with the same day and amount is pointed out until dismissed, and both are kept", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  await enter(page, "3", "pizza", "18");
  await expectSaved(page, "pizza", "18.00");
  await enter(page, "3", "pizza slice", "18");
  await enter(page, "4", "pizza dinner", "9");
  const warning = page.getByText(/pizza slice, Nov 3, \$18\.00 has the same day and amount as pizza/);
  await expectSaved(page, "pizza dinner", "9.00");
  await expect(warning).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(warning).toBeHidden();
  expect(await saved()).toHaveLength(3);
});

test("another month opens from its tab", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  await page.getByRole("link", { name: "August 2026" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /in August$/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "August 2026" })).toBeInViewport({ ratio: 1 });
});

async function check(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.evaluate(readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"));
  const problems = await page.evaluate(async () => {
    const { axe } = window as unknown as { axe: { run: (o: object) => Promise<{ violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] }> } };
    const result = await axe.run({ runOnly: ["wcag2a", "wcag2aa"] });
    return result.violations.flatMap((v) => v.nodes.map((n) => [v.id, n.html.slice(0, 160), n.failureSummary.slice(0, 200)]));
  });
  expect(problems).toEqual([]);
}

for (const scheme of ["light", "dark"] as const) {
  test(`the month and the entry sheet are readable and fit in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const id = await householdId();
    const base = { workspace_id: id, kind: "expense", batch_id: crypto.randomUUID(), category: "office" };
    const card = await adminClient().from("money_cards").insert({ workspace_id: id, name: "Blue card" }).select("id").single();
    if (card.error) throw card.error;
    const { error } = await adminClient().from("money_entries").insert([
      { ...base, entry_date: "2026-11-03", amount_cents: 12345, description: "A very long description of a client parking garage downtown", claim: "office", is_unplanned: false, batch_index: 0 },
      { ...base, kind: "income", category: null, income_source: "salary", entry_date: "2026-11-02", amount_cents: 420000, description: "Salary", claim: null, is_unplanned: false, batch_index: 2 },
      ...([
        ["01", 120000, "Rent", "rent"], ["02", 8447, "Trader Joe's", "groceries"], ["05", 6240, "Saffron", "restaurants"], ["09", 4500, "Train pass", "transit"],
        ["11", 7893, "Mendocino Farms", "restaurants"], ["14", 1700, "HBO", "subscriptions"], ["17", 5210, "Gas", "car"], ["20", 11230, "Costco", "groceries"],
      ] as const).map(([day, cents, description, category], i) => ({
        ...base, entry_date: `2026-11-${day}`, amount_cents: cents, description, category, card_id: card.data.id, claim: null, is_unplanned: false, batch_index: 10 + i,
      })),
      { ...base, entry_date: "2026-11-04", amount_cents: 20475, description: "Phone screen", category: "shopping", card_id: card.data.id, claim: null, is_unplanned: true, batch_index: 1 },
    ]);
    if (error) throw error;
    await page.goto("/money?month=2026-11");
    await expectSaved(page, "Phone screen", "204.75");
    await expect(page.getByText("Spent $1,980.40, 47% of the $4,200.00 that came in.")).toBeVisible();
    await check(page);
    await page.screenshot({ path: `test-results/money-${test.info().project.name}-${scheme}-month.png`, fullPage: true });
    await enter(page, "12", "Lotus", "20");
    await expect(page.getByRole("region", { name: "What is Lotus?" })).toBeVisible();
    const short = await page.locator("main").locator("button, input, select").evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 120)));
    expect(short).toEqual([]);
    await check(page);
    await page.screenshot({ path: `test-results/money-${test.info().project.name}-${scheme}-add.png` });
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`every month's colours are readable in ${scheme}, also on a tablet`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    if (!isPhone()) await page.setViewportSize({ width: 768, height: 900 });
    for (let month = 1; month <= 12; month++) {
      await page.goto(`/money?month=2026-${String(month).padStart(2, "0")}`);
      await expect(page.getByText(/^Nothing spent in/)).toBeVisible();
      await check(page);
    }
  });
}
