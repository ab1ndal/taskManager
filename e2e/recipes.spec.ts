import { test, expect } from "@playwright/test";
import { adminClient, cleanupUiWrites, WORKSPACE_NAME } from "./fixtures";

test.afterEach(async () => {
  await cleanupUiWrites();
});

// The recipe is seeded rather than read from a screenshot, so the suite never pays for a model call.
test("a recipe says what to buy and puts it on the shopping list", async ({ page }) => {
  const admin = adminClient();
  const { data: workspace, error } = await admin.from("workspaces").select("id").eq("name", WORKSPACE_NAME).single();
  if (error) throw error;
  const { error: seedError } = await admin.from("recipes").insert({
    workspace_id: workspace.id,
    name: "E2E Palak Paneer",
    ingredients: [
      { name: "E2E Paneer", amount: "400 g", staple: false },
      { name: "E2E Salt", amount: null, staple: true },
    ],
  });
  if (seedError) throw seedError;

  await page.goto("/groceries?view=buy");
  await page.getByRole("link", { name: "Recipes" }).click();
  await page.getByRole("button", { name: /E2E Palak Paneer.*1 to buy/ }).click();
  await page.getByRole("button", { name: "Add 1 to shopping list" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: /E2E Palak Paneer.*Nothing to buy/ })).toBeVisible();

  await page.getByRole("link", { name: "Shopping list" }).click();
  await expect(page.getByRole("button", { name: "Bought E2E Paneer" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Bought E2E Salt" })).toBeHidden();
});
