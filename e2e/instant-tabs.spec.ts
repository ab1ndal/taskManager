import { test, expect, type Page, type Route } from "@playwright/test";
import { adminClient, cleanupUiWrites, WORKSPACE_NAME } from "./fixtures";

// Tabs that only filter data already in the browser switch without asking the server. These specs
// hold every server render back while they switch, so a tab that waited for one would time out.

const NEEDED = "E2E tabs paneer";
const STOCKED = "E2E tabs rice";

async function household() {
  const { data, error } = await adminClient()
    .from("workspaces").select("id").eq("name", WORKSPACE_NAME).single();
  if (error) throw error;
  return data.id as string;
}

test.beforeEach(async () => {
  const admin = adminClient();
  const workspace_id = await household();
  const { data, error } = await admin
    .from("grocery_items")
    .insert([
      { workspace_id, name: NEEDED, needed: true },
      { workspace_id, name: STOCKED, needed: false },
    ])
    .select("id, name");
  if (error) throw error;
  const { error: lotError } = await admin
    .from("grocery_lots")
    .insert({ item_id: data.find((item) => item.name === STOCKED)!.id, quantity: 2 });
  if (lotError) throw lotError;
});

test.afterEach(async () => {
  await cleanupUiWrites();
});

/** Holds page renders (RSC fetches) until released, and counts them. Link prefetches pass through. */
async function holdServerRenders(page: Page) {
  const held: Route[] = [];
  let holding = true;
  await page.route("**/*", (route) => {
    const headers = route.request().headers();
    if (!holding || headers["rsc"] !== "1" || headers["next-router-prefetch"]) return route.fallback();
    held.push(route);
  });
  return {
    count: () => held.length,
    async release() {
      holding = false;
      await Promise.all(held.map((route) => route.continue().catch(() => {})));
    },
  };
}

/** The tab strip on a phone, the sidebar on a desktop. */
const tab = (page: Page, name: string | RegExp) =>
  page.getByRole("link", { name, exact: true }).filter({ visible: true });

const row = (page: Page, name: string) =>
  page.locator("li").filter({ has: page.getByRole("button", { name: /actions/i }) }).filter({ hasText: name });

/** A full page load would discard this window property along with the document. */
async function markDocument(page: Page) {
  await page.evaluate(() => { (window as unknown as { marked: boolean }).marked = true; });
  return () => page.evaluate(() => (window as unknown as { marked?: boolean }).marked === true);
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

test("task tabs switch, go back and go forward without the server", async ({ page }) => {
  await open(page, "/tasks");
  const mine = page.getByText("Today: take the bins out");
  const shared = page.getByText("Shared: plan the weekend shop");
  await expect(mine).toBeVisible();
  const server = await holdServerRenders(page);

  await tab(page, "Shared").click();
  await expect(mine).toBeHidden({ timeout: 1_000 });
  await expect(shared).toBeVisible();
  await expect(page).toHaveURL(/\/tasks\?view=shared$/);
  await expect(tab(page, "Shared")).toHaveAttribute("aria-current", "page");
  await expect(tab(page, "My tasks")).not.toHaveAttribute("aria-current");

  await tab(page, WORKSPACE_NAME).click();
  await expect(mine).toBeVisible({ timeout: 1_000 });
  await expect(page).toHaveURL(/\/tasks\?workspace=household$/);

  await page.goBack();
  await expect(mine).toBeHidden({ timeout: 1_000 });
  await expect(page).toHaveURL(/\/tasks\?view=shared$/);
  await page.goBack();
  await expect(mine).toBeVisible({ timeout: 1_000 });
  await expect(page).toHaveURL(/\/tasks$/);
  await page.goForward();
  await expect(mine).toBeHidden({ timeout: 1_000 });
  await expect(tab(page, "Shared")).toHaveAttribute("aria-current", "page");
  expect(server.count()).toBe(0);

  // Tapping the tab already open still reloads its data, as it always has.
  await tab(page, "Shared").click();
  await expect.poll(server.count).toBe(1);
  await server.release();
  await expect(page).toHaveURL(/\/tasks\?view=shared$/);
  await expect(mine).toBeHidden();
});

test("grocery tabs switch and go back without the server, keeping what was typed", async ({ page }) => {
  await open(page, "/groceries?view=stock");
  const search = page.getByRole("searchbox", { name: "Search pantry" });
  await search.fill("E2E tabs");
  await expect(row(page, STOCKED)).toBeVisible();
  await holdServerRenders(page);

  await tab(page, "Shopping list").click();
  await expect(row(page, NEEDED)).toBeVisible({ timeout: 1_000 });
  await expect(row(page, STOCKED)).toBeHidden();
  await expect(search).toBeHidden();

  await page.goBack();
  await expect(row(page, STOCKED)).toBeVisible({ timeout: 1_000 });
  await expect(search).toHaveValue("E2E tabs");
  await page.goForward();
  await expect(row(page, NEEDED)).toBeVisible({ timeout: 1_000 });
  await tab(page, "Pantry").click();
  await expect(search).toHaveValue("E2E tabs", { timeout: 1_000 });
});

test("a switched-to tab survives a reload and works as a deep link", async ({ page, context }) => {
  await open(page, "/groceries");
  await expect(page).toHaveURL(/\/groceries\?view=buy$/);
  await tab(page, "Pantry").click();
  await expect(page).toHaveURL(/\/groceries\?view=stock&workspace=/);
  await page.reload();
  await expect(row(page, STOCKED)).toBeVisible();
  await expect(tab(page, "Pantry")).toHaveAttribute("aria-current", "page");
  // Reloading keeps the history entry, so Back still leads to the other tab.
  await page.goBack();
  await expect(row(page, NEEDED)).toBeVisible();

  const other = await context.newPage();
  await other.goto("/tasks?view=shared");
  await expect(other.getByText("Shared: plan the weekend shop")).toBeVisible();
  await expect(other.getByText("Today: take the bins out")).toBeHidden();
});

test("a tab opened in the browser's own new tab leaves this one alone", async ({ page, context, isMobile, browserName }) => {
  test.skip(isMobile, "a phone has no modifier keys or middle button");
  await open(page, "/tasks");
  const cmdClick = { modifiers: ["ControlOrMeta" as const] };
  const middleClick = { button: "middle" as const };
  // Playwright's WebKit follows a middle-clicked link in the same tab, plain links included.
  for (const how of browserName === "webkit" ? [cmdClick] : [cmdClick, middleClick]) {
    const opened = context.waitForEvent("page");
    await tab(page, "Shared").click(how);
    const other = await opened;
    await expect(other).toHaveURL(/\/tasks\?view=shared$/);
    await other.close();
    await expect(page).toHaveURL(/\/tasks$/);
  }
});

test("the page's own links still work after switching a tab", async ({ page }) => {
  await open(page, "/tasks");
  const mine = page.getByText("Today: take the bins out");
  await tab(page, "Shared").click();
  await expect(mine).toBeHidden();

  // The nav's Tasks link means every task, whatever tab was open.
  await tab(page, "Tasks").click();
  await expect(mine).toBeVisible();
  await expect(page).toHaveURL(/\/tasks$/);

  await tab(page, "Shared").click();
  await tab(page, "Board").click();
  await expect(page).toHaveURL(/\/board/);
  await page.goBack();
  await expect(page).toHaveURL(/\/tasks\?view=shared$/);
  await expect(page.getByText("Shared: plan the weekend shop")).toBeVisible();
  await expect(mine).toBeHidden();

  await tab(page, "Groceries").click();
  await tab(page, "Pantry").click();
  await expect(row(page, STOCKED)).toBeVisible();
  await tab(page, "Groceries").click();
  await expect(row(page, NEEDED)).toBeVisible();
  await expect(page).toHaveURL(/\/groceries\?view=buy$/);
});

test("switching does not wait for a write that is still being saved", async ({ page }) => {
  await open(page, "/groceries?view=stock");
  let save = () => {};
  const saving = new Promise<void>((resolve) => { save = resolve; });
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST") await saving;
    await route.fallback();
  });
  const sent = page.waitForRequest((request) => request.method() === "POST");
  await row(page, STOCKED).getByRole("button", { name: "Need", exact: true }).click();
  await sent;

  await tab(page, "Shopping list").click();
  await expect(row(page, NEEDED)).toBeVisible({ timeout: 1_000 });
  await expect(tab(page, "Shopping list")).toHaveAttribute("aria-current", "page");
  // Once it is saved the list catches up by itself, on the tab now open.
  save();
  await expect(row(page, STOCKED)).toBeVisible();
  await expect(page).toHaveURL(/view=buy/);
});

test("a switch re-reads an old list in the background, without disturbing a press", async ({ page }) => {
  const title = "E2E update partner task";
  await open(page, "/tasks");
  const sameDocument = await markDocument(page);
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 60_000;
  });

  const admin = adminClient();
  const workspace_id = await household();
  const { data: shared, error } = await admin
    .from("tasks").select("id, title, board_column_id, created_by_member_id")
    .eq("workspace_id", workspace_id).like("title", "Shared:%").single();
  if (error) throw error;
  const { data: members, error: memberError } = await admin
    .from("workspace_members").select("id").eq("workspace_id", workspace_id);
  if (memberError) throw memberError;
  const { data: added, error: addError } = await admin
    .from("tasks")
    .insert({ workspace_id, title, board_column_id: shared.board_column_id, created_by_member_id: shared.created_by_member_id })
    .select("id").single();
  if (addError) throw addError;
  try {
    const { error: assignError } = await admin.from("task_assignments")
      .insert(members.map((member) => ({ task_id: added.id, member_id: member.id, member_sort_key: 9000 })));
    if (assignError) throw assignError;

    const server = await holdServerRenders(page);
    await tab(page, "Shared").click();
    await expect(page.getByText("Today: take the bins out")).toBeHidden({ timeout: 1_000 });
    await expect.poll(server.count).toBe(1);

    // The new list lands while the button is held down. The press must still reach its own row.
    // A phone shows a menu where the desktop shows Edit.
    const edit = page.getByRole("button", { name: /^(Edit|More actions for) "Shared: plan/ }).filter({ visible: true });
    const box = (await edit.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await server.release();
    await expect(page.getByText(title)).toBeVisible();
    await page.mouse.up();
    await expect(page.getByRole("dialog").or(page.getByRole("menuitem", { name: "Edit" }))).toBeVisible();

    await expect(page).toHaveURL(/\/tasks\?view=shared$/);
    expect(await sameDocument()).toBe(true);
  } finally {
    await admin.from("tasks").delete().eq("id", added.id);
  }
});

test("switching works with no signal", async ({ page, context }) => {
  await open(page, "/groceries?view=buy");
  await context.setOffline(true);
  await tab(page, "Pantry").click();
  await expect(row(page, STOCKED)).toBeVisible({ timeout: 1_000 });
  await context.setOffline(false);
});

test("a switch starts at the top of the page", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone the tab strip is only on screen at the top");
  await page.setViewportSize({ width: 1000, height: 300 });
  await open(page, "/tasks");
  await page.evaluate(() => window.scrollTo(0, 120));
  await tab(page, "Shared").click();
  await expect(page.getByText("Today: take the bins out")).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
