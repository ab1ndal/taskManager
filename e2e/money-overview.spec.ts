import { test, expect, type Page } from "@playwright/test";
import { adminClient, WORKSPACE_NAME } from "./fixtures";

// Eight finished months and one that is half entered. Each expected figure is worked out by hand here.

async function householdId() {
  const { data, error } = await adminClient().from("workspaces").select("id").eq("name", WORKSPACE_NAME).single();
  if (error) throw error;
  return data.id as string;
}
async function clear() {
  const id = await householdId();
  for (const table of ["money_entries", "money_progress"]) {
    const { error } = await adminClient().from(table).delete().eq("workspace_id", id);
    if (error) throw error;
  }
}
test.beforeEach(clear);
test.afterEach(clear);

/** The app's own clock: months are counted in its time zone. */
function monthsAgo(count: number) {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit" }).format(new Date()).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 - count, 1)).toISOString().slice(0, 7);
}
const label = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

async function seed() {
  const workspace_id = await householdId();
  const common = { workspace_id, batch_id: crypto.randomUUID(), is_unplanned: false, is_major: false, claim: null, category: null, income_source: null };
  const spent = (ago: number, category: string, dollars: number, more = {}) =>
    ({ ...common, kind: "expense", entry_date: `${monthsAgo(ago)}-01`, category, amount_cents: dollars * 100, description: category, ...more });
  const received = (ago: number, dollars: number, more = {}) =>
    ({ ...common, kind: "income", entry_date: `${monthsAgo(ago)}-01`, income_source: "salary", amount_cents: dollars * 100, description: "salary", ...more });

  const rows = [
    // Oldest first: groceries of 100 to 800, rent of 1,000 and a salary of 3,000 in each finished month.
    ...[8, 7, 6, 5, 4, 3, 2, 1].flatMap((ago, i) => [received(ago, 3000), spent(ago, "rent", 1000), spent(ago, "groceries", (i + 1) * 100)]),
    ...[3, 2, 1].map((ago) => spent(ago, "shopping", 60, { is_unplanned: true })),
    spent(4, "travel", 2500, { is_major: true }),
    spent(2, "office", 90, { claim: "office" }),
    received(1, 40, { income_source: "reimbursement", claim: "office" }),
    spent(0, "groceries", 7),
  ].map((row, batch_index) => ({ ...row, batch_index }));
  const { error } = await adminClient().from("money_entries").insert(rows);
  if (error) throw error;
}

const section = (page: Page, name: string | RegExp) => page.getByRole("region", { name });

test("the overview adds up, and compares only finished months", async ({ page }) => {
  await seed();
  await page.goto("/money");
  await page.getByRole("link", { name: "Overview" }).click();

  // In: 8 x 3,000 + 40 = 24,040. Out: 8,000 + 3,600 + 180 + 2,500 + 90 + 7 = 14,377.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`$9,663 saved since ${label(monthsAgo(8))}`);
  const office = section(page, "Office owes you $50");
  await expect(office).toContainText("Office costs, all time$90");
  await expect(office).toContainText("Repaid, all time$40");

  await expect(section(page, "Where to save")).toContainText("Say which month you have finished entering");
  await expect(section(page, /against usual/)).toHaveCount(0);

  const finished = page.getByLabel("Finished entering through");
  await expect(finished.locator("option", { hasText: label(monthsAgo(0)) })).toHaveCount(0);
  await expect(async () => {
    await finished.selectOption(monthsAgo(1));
    await expect(section(page, /against usual/)).toBeVisible({ timeout: 3000 });
  }).toPass();

  // Usual groceries: the middle of 200 to 700. Usual shopping: 0, 0, 0, 0, 60, 60.
  const usual = section(page, `${label(monthsAgo(1))} against usual`);
  await expect(usual.getByRole("listitem")).toHaveText([
    "Rent$1,000Same as usual", "Groceries$800$350 more than usual", "Shopping$60$60 more than usual",
  ]);
  // Unplanned: the middle of 0, 0, 0, 60, 60, 60 is 30.
  await expect(section(page, "Where to save").getByRole("listitem")).toContainText([
    "Groceries: $350 more than usual", "Shopping: $60 more than usual", "Unplanned: $30 in a usual month",
  ]);

  const byMonth = section(page, "Month by month");
  // In 3,040. Out 1,000 + 800 + 60.
  await expect(byMonth).toContainText(`${label(monthsAgo(1))}: $1,180 kept`);
  const slider = byMonth.getByRole("slider", { name: "Month" });
  await slider.press("ArrowLeft");
  await expect(byMonth).toContainText(`${label(monthsAgo(2))}: $1,150 kept`);

  // The fifth of nine months, tapped where it is drawn. Its trip is named but not counted.
  const box = (await slider.boundingBox())!;
  await slider.click({ position: { x: (box.width * 4.5) / 9, y: box.height / 2 } });
  await expect(byMonth).toContainText(`${label(monthsAgo(4))}: $1,500 kept`);
  await expect(byMonth).toContainText("From savings, not in the chart$2,500");

  // Passing over other months on the way to the link does not change the one picked.
  if (!test.info().project.use.isMobile) {
    await slider.hover({ position: { x: box.width - 2, y: box.height / 2 } });
    await expect(byMonth).toContainText(`${label(monthsAgo(0))}: $7 over`);
    await byMonth.getByRole("heading").hover();
    await expect(byMonth.getByRole("link", { name: `Open ${label(monthsAgo(4))}` })).toBeVisible();
  }

  await byMonth.getByText("Show the numbers").click();
  const short = (month: string) => label(month).replace(/^(\w{3})\w*/, "$1");
  await expect(byMonth.getByRole("row", { name: new RegExp(`^${short(monthsAgo(4))}`) })).toHaveText(`${short(monthsAgo(4))}$3,000$1,500$1,500$2,500`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await page.reload();
  await expect(usual).toBeVisible();
  await page.getByRole("link", { name: `Open ${label(monthsAgo(1))}` }).click();
  await expect(page).toHaveURL(new RegExp(`month=${monthsAgo(1)}`));
  await expect(page.getByRole("link", { name: "Month", exact: true })).toHaveAttribute("aria-current", "page");
});

test("an empty household is told what to do first", async ({ page }) => {
  await page.goto("/money?view=overview");
  await expect(page.getByRole("heading", { name: "Nothing to add up yet" })).toBeVisible();
});
