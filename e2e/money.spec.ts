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

const dialog = (page: Page) => page.getByRole("dialog").first();
async function type(page: Page, line: string) {
  await dialog(page).getByLabel("Day, what, amount").fill(line);
  await page.keyboard.press("Enter");
}

test("a card's statement goes in line by line, survives closing, and is saved once", async ({ page }) => {
  await page.goto("/money?month=2026-11");
  await page.getByRole("button", { name: "Add expenses" }).click();
  await dialog(page).getByRole("combobox", { name: /^Card/ }).selectOption("add");
  await dialog(page).getByLabel("Card nickname, never its number").fill("Blue card");
  await dialog(page).getByRole("button", { name: "Add card" }).click();
  await expect(dialog(page).getByRole("combobox", { name: /^Card/ }).locator("option:checked")).toHaveText(/Blue card|New card/);

  await type(page, "12 corner bakery 6.07 + cafe 5.51");
  await type(page, "team lunch 20");
  await type(page, "no amount here");
  await expect(dialog(page).getByText("Add the amount at the end.")).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: /^Save/ })).toBeDisabled();

  await dialog(page).getByRole("button", { name: "Close" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Add expenses" }).click();
  await dialog(page).getByRole("button", { name: "Fix" }).click();
  await dialog(page).getByLabel("Day, what, amount").fill("14 tyre repair 30");
  await page.keyboard.press("Enter");

  for (const name of ["corner bakery", "cafe"]) await dialog(page).getByLabel(`Category of ${name}`).selectOption("restaurants");
  await dialog(page).getByLabel("Category of team lunch").selectOption("office");
  await dialog(page).getByLabel("Category of tyre repair").selectOption("car");
  await dialog(page).getByRole("button", { name: "Unplanned" }).first().click();
  await dialog(page).getByLabel("Statement total, optional").fill("70");
  await expect(dialog(page).getByRole("status")).toHaveText("$8.42 still missing.");
  await dialog(page).getByRole("button", { name: "Save 4" }).click();

  const spent = page.getByRole("region", { name: "Spent", exact: true });
  await expect(spent.getByRole("button", { name: /team lunch Office/ })).toBeVisible();
  await expect(spent.getByRole("button", { name: /tyre repair Unplanned/ })).toBeVisible();
  const { data } = await adminClient().from("money_entries").select("amount_cents, card_id, entered_by_member_id").eq("workspace_id", await householdId());
  expect(data).toHaveLength(4);
  expect(data!.every((e) => e.card_id && e.entered_by_member_id)).toBe(true);

  // The same line again: pointed out, category remembered.
  await page.getByRole("button", { name: "Add expenses" }).click();
  await type(page, "12 corner bakery 6.07");
  await expect(dialog(page).getByText(/Same day and amount as/)).toBeVisible();
  await expect(dialog(page).getByLabel("Category of corner bakery")).toHaveValue("restaurants");
});

test("money in is added, corrected, and deleted", async ({ page, isMobile }) => {
  await page.goto("/money?month=2026-11");
  if (isMobile) await page.getByRole("button", { name: "Money in", exact: true }).click();
  await page.getByRole("button", { name: "Add money in" }).click();
  await type(page, "15 salary 2100");
  await dialog(page).getByRole("button", { name: "Save 1" }).click();
  await page.getByRole("button", { name: /^salary Salary, Test Runner, Nov 15/ }).click();
  await expect(dialog(page).getByText(/Added by Test Runner on/)).toBeVisible();
  await dialog(page).getByLabel("Amount").fill("2000+50");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  const row = page.getByRole("button", { name: /^salary .*\$2,050\.00/ });
  await expect(row).toBeVisible();
  await row.click();
  await dialog(page).getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Confirm deleting salary" }).click();
  await expect(page.getByText("No money in yet.")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`the month and the entry sheet are readable and fit in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const id = await householdId();
    const base = { workspace_id: id, kind: "expense", batch_id: crypto.randomUUID(), category: "office" };
    const { error } = await adminClient().from("money_entries").insert([
      { ...base, entry_date: "2026-11-03", amount_cents: 123456, description: "A very long description of a client parking garage downtown", claim: "office", is_unplanned: false, batch_index: 0 },
      { ...base, entry_date: "2026-11-04", amount_cents: 20475, description: "Phone screen", category: "shopping", claim: null, is_unplanned: true, batch_index: 1 },
    ]);
    if (error) throw error;
    await page.goto("/money?month=2026-11");
    await expect(page.getByText("Phone screen")).toBeVisible();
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
    await page.getByRole("button", { name: "Add expenses" }).click();
    await type(page, "12 corner bakery 6.07+5.51");
    await type(page, "shoes returned -20");
    const short = await dialog(page).locator("button, input, select").evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 120)));
    expect(short).toEqual([]);
    await check();
    await page.screenshot({ path: `test-results/money-${test.info().project.name}-${scheme}-add.png` });
  });
}
