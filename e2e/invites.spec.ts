import { createClient } from "@supabase/supabase-js";
import { test, expect, type Browser } from "@playwright/test";
import { adminClient, E2E_TAG, WORKSPACE_NAME } from "./fixtures";

/** Two people outside the seeded household: one gets invited, the other never does. */
const GUEST = { email: `${E2E_TAG}-guest@example.com`, name: "Invited Guest" };
const STRANGER = { email: `${E2E_TAG}-stranger@example.com`, name: "Uninvited Stranger" };
const PASSWORD = "e2e-phase65-pw";

async function removePeople() {
  const admin = adminClient();
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  for (const user of data.users.filter((u) => u.email === GUEST.email || u.email === STRANGER.email)) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) throw deleteError;
  }
  const { error: inviteError } = await admin.from("workspace_invites").delete().eq("email", GUEST.email);
  if (inviteError) throw inviteError;
  // The member row outlives its user, and a household cannot hold the same name twice.
  const { error: memberError } = await admin
    .from("workspace_members").delete().eq("workspace_id", await householdId()).eq("display_name", GUEST.name);
  if (memberError) throw memberError;
}

async function householdId(): Promise<string> {
  const { data, error } = await adminClient().from("workspaces").select("id").eq("name", WORKSPACE_NAME).single();
  if (error) throw error;
  return data.id as string;
}

async function signedInPage(browser: Browser, email: string) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/tasks", { timeout: 20_000 });
  return page;
}

test.beforeEach(async () => {
  await removePeople();
  for (const person of [GUEST, STRANGER]) {
    const { error } = await adminClient().auth.admin.createUser({
      email: person.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { name: person.name },
    });
    if (error) throw error;
  }
});
test.afterEach(removePeople);

test("only an invited person can join a household", async ({ page, browser }) => {
  await page.goto("/workspaces");
  const household = page.getByRole("region", { name: WORKSPACE_NAME });
  await household.getByLabel("Invite by email").fill(GUEST.email.toUpperCase());
  await household.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(household.getByText(`Invited ${GUEST.email}`)).toBeVisible();

  const stranger = await signedInPage(browser, STRANGER.email);
  await stranger.goto("/workspaces");
  await expect(stranger.getByText("No workspaces yet")).toBeVisible();
  await expect(stranger.getByText(WORKSPACE_NAME)).toHaveCount(0);

  const guest = await signedInPage(browser, GUEST.email);
  await guest.goto("/workspaces");
  await expect(guest.getByRole("region", { name: WORKSPACE_NAME })).toHaveCount(0);
  await guest.getByRole("button", { name: `Accept the invite to ${WORKSPACE_NAME}` }).click();
  await expect(guest.getByRole("region", { name: WORKSPACE_NAME })).toContainText(GUEST.name);
  await expect(guest.getByRole("list", { name: "Invites for you" })).toHaveCount(0);

  await stranger.context().close();
  await guest.context().close();
});

test("a stranger cannot join by calling the database directly", async () => {
  const api = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { data: session, error } = await api.auth.signInWithPassword({ email: STRANGER.email, password: PASSWORD });
  if (error) throw error;

  // No .select(): that fails on reading the row back and would hide an insert that worked.
  const insert = await api.from("workspace_members").insert({
    workspace_id: await householdId(),
    auth_user_id: session.user!.id,
    display_name: STRANGER.name,
  });
  expect(insert.error?.code).toBe("42501");
  expect((await api.from("workspaces").select("id")).data).toEqual([]);
});
