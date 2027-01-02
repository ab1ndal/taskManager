import { test, expect, type Page } from "@playwright/test";
import { cleanupUiWrites } from "./fixtures";

/**
 * Layout facts that only exist once a real engine has done layout: overflow, landmark count,
 * element overlap, and whether a control is actually reachable at the viewport it ships on.
 */

// `/profile` redirects to `/settings`, so naming it here exercised the settings page by accident.
// Both settings tabs are named explicitly, and `/board` — the widest page in the app, and the one
// that scrolls horizontally by design inside its own container — is on the list in its own right.
const PAGES = [
  "/tasks",
  "/workspaces",
  "/board",
  "/groceries?view=buy",
  "/groceries?view=stock",
  "/money",
  "/money?view=overview",
  "/settings?tab=profile",
  "/settings?tab=board",
];

async function hasHorizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth - doc.clientWidth > 1;
  });
}

for (const path of PAGES) {
  test(`${path} does not scroll horizontally`, async ({ page }) => {
    await page.goto(path);
    if (path.startsWith("/groceries")) await expect(page.getByRole("textbox", { name: "Add an item" })).toBeVisible();
    // Streaming can briefly keep a hidden page beside the loading fallback in the DOM.
    // Count the exposed landmark rather than that hidden transport markup.
    await expect(page.getByRole("main")).toBeVisible();
    expect(await hasHorizontalOverflow(page)).toBe(false);
  });

  test(`${path} has exactly one main landmark`, async ({ page }) => {
    await page.goto(path);
    if (path.startsWith("/groceries")) await expect(page.getByRole("textbox", { name: "Add an item" })).toBeVisible();
    await expect(page.locator("main")).toHaveCount(1);
  });
}

/**
 * Scans what is on screen right now. Taking a root lets the same rule run inside an open dialog:
 * the original scan only ever saw /tasks with every modal closed, which is why fourteen undersized
 * controls lived in the modals and on the login and workspace screens without failing anything.
 */
async function undersizedControls(page: Page) {
  return page.evaluate(() => {
    const MIN = 44;
    const out: string[] = [];
    const els = document.querySelectorAll<HTMLElement>(
      "button, a[href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])"
    );
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue; // not rendered
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      // Inline links inside a paragraph are text, not touch targets, and are exempt by WCAG 2.5.8.
      if (el.tagName === "A" && el.closest("p")) continue;
      // A checkbox is a 12px box, but tapping its label toggles it — so the label is the real
      // target and its height is the one that has to clear 44px.
      const label = el.closest("label");
      if (label && label.getBoundingClientRect().height >= MIN - 0.5) continue;
      if (r.height < MIN - 0.5) {
        out.push(`${el.tagName}[${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 30)}] h=${Math.round(r.height)}`);
      }
    }
    return out;
  });
}

test("every interactive control meets the 44px touch minimum", async ({ page }) => {
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { name: /Hello,/ })).toBeVisible();

  const undersized = await undersizedControls(page);

  expect(undersized, `controls below 44px tall: ${undersized.join(", ")}`).toEqual([]);
});

test("controls inside the new task dialog meet the 44px touch minimum", async ({ page }) => {
  await page.goto("/tasks");
  await page.getByRole("button", { name: "New task" }).first().click();
  await expect(page.locator("dialog[open]")).toBeVisible();

  const undersized = await undersizedControls(page);

  expect(undersized, `controls below 44px tall: ${undersized.join(", ")}`).toEqual([]);
});

test("controls on the workspaces screen meet the 44px touch minimum", async ({ page }) => {
  await page.goto("/workspaces");
  await expect(page.getByRole("heading", { name: "Your Workspaces" })).toBeVisible();

  const undersized = await undersizedControls(page);

  expect(undersized, `controls below 44px tall: ${undersized.join(", ")}`).toEqual([]);
});

// The sweep used to run against /tasks and two task dialogs only, so the grocery screens — a
// spec-binding 44px constraint like every other screen — were never covered. The add row's
// selector is the control most at risk: WebKit ignores min-height on a menulist select, which is
// why its height is set explicitly rather than by a min.
test("controls on the grocery pantry meet the 44px touch minimum", async ({ page }) => {
  await page.goto("/groceries?view=stock");
  await expect(page.getByRole("textbox", { name: "Add an item" })).toBeVisible();

  const undersized = await undersizedControls(page);

  expect(undersized, `controls below 44px tall: ${undersized.join(", ")}`).toEqual([]);
});

// The parsed-review row is not exercised here: it only appears after a real LLM call, and this
// suite must stay deterministic without one. The entry point and its open textarea are the part
// that renders unconditionally, so that is what gets the 44px/no-horizontal-scroll check. The same
// goes for recording: the Record button is measured, but no clip is ever sent to OpenAI.
test("controls in the grocery dictate entry point meet the 44px touch minimum", async ({ page }) => {
  await page.goto("/groceries?view=stock");
  await page.getByRole("button", { name: "Dictate items" }).click();
  await expect(page.getByRole("textbox", { name: "Dictated grocery list" })).toBeVisible();
  // Every Playwright browser has MediaRecorder, so the Record button must be here to be measured.
  await expect(page.getByRole("button", { name: "Record" })).toBeVisible();

  const undersized = await undersizedControls(page);

  expect(undersized, `controls below 44px tall: ${undersized.join(", ")}`).toEqual([]);
  expect(await hasHorizontalOverflow(page)).toBe(false);
});

test("controls inside the grocery edit dialog meet the 44px touch minimum", async ({ page }) => {
  // The dialog only exists over a real row, so this seeds one. The `E2E ` prefix is what the
  // scoped teardown collects (tasks/lessons.md L14): the dev project is shared with everyday
  // local work, so nothing here may delete by anything broader.
  const name = "E2E Layout scan item";
  await page.goto("/groceries?view=stock");
  const input = page.getByRole("textbox", { name: "Add an item" });
  await input.fill(name);
  // Enter does nothing until the page has hydrated, which is when Add becomes enabled.
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeEnabled();
  await input.press("Enter");
  // Pantry adds ask for the amount first; measure that dialog too while it is open.
  await expect(page.getByRole("dialog")).toBeVisible();
  const addDialogUndersized = await undersizedControls(page);
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  const row = page
    .locator("li")
    .filter({ has: page.getByRole("button", { name: `Actions for ${name}` }) });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /actions/i }).click();
  await page.getByRole("menuitem", { name: "Edit item" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  const undersized = await undersizedControls(page);

  await cleanupUiWrites();

  expect(addDialogUndersized, `add dialog controls below 44px tall: ${addDialogUndersized.join(", ")}`).toEqual([]);
  expect(undersized, `controls below 44px tall: ${undersized.join(", ")}`).toEqual([]);
});

test("settings is reachable from the nav on a phone", async ({ page }) => {
  // Settings has no entry in NavLinks and its only other link is the user's name, which is hidden
  // below the sm breakpoint — so on a phone there was no route to it, push settings included.
  await page.goto("/tasks");

  await page.getByRole("link", { name: "Settings" }).click();

  await expect(page).toHaveURL(/\/settings/);
});

test("a long task title is fully readable, not clipped to an ellipsis", async ({ page }) => {
  await page.goto("/tasks");
  const title = page.getByText(/Renew the household contents insurance/);
  await expect(title).toBeVisible();

  const clipped = await title.evaluate((el) => {
    // line-clamp truncation shows as scrollHeight exceeding the clamped clientHeight.
    return el.scrollHeight - el.clientHeight > 2;
  });
  expect(clipped, "task title is truncated at this viewport").toBe(false);
});

test("nothing on the task row overlaps the title", async ({ page }) => {
  await page.goto("/tasks");
  const row = page.getByText("Overdue: pay the water bill");
  await expect(row).toBeVisible();

  const overlaps = await page.evaluate(() => {
    const titles = [...document.querySelectorAll<HTMLElement>("p.line-clamp-2")];
    const bad: string[] = [];
    for (const t of titles) {
      const tr = t.getBoundingClientRect();
      const row = t.closest(".group");
      if (!row) continue;
      for (const btn of row.querySelectorAll<HTMLElement>("button")) {
        const br = btn.getBoundingClientRect();
        const intersects =
          tr.left < br.right - 1 && tr.right > br.left + 1 && tr.top < br.bottom - 1 && tr.bottom > br.top + 1;
        if (intersects) bad.push(`${t.textContent?.slice(0, 20)} / ${btn.getAttribute("aria-label")}`);
      }
    }
    return bad;
  });

  expect(overlaps, `overlapping row elements: ${overlaps.join("; ")}`).toEqual([]);
});

test("icons beside wrapping text keep their size", async ({ page }) => {
  const squashed = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("svg.lucide")].flatMap((icon) => {
        const { width, height } = icon.getBoundingClientRect();
        return Math.abs(width - height) > 0.5
          ? [`${icon.getAttribute("class")} ${width.toFixed(1)}x${height}`]
          : [];
      })
    );

  await page.goto("/settings?tab=board");
  await expect(page.getByText(/These columns are shared/).first()).toBeVisible();
  expect(await squashed()).toEqual([]);

  await page.goto("/board");
  await page.getByRole("button", { name: 'More actions for "Today: take the bins out"' }).click();
  await expect(page.getByRole("menuitem", { name: "Move to column…" })).toBeVisible();
  expect(await squashed()).toEqual([]);
});
