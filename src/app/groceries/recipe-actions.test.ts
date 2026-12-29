/**
 * @jest-environment node
 */
import { createFakeSupabase } from "@/test/supabase-fake";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WORK = "33333333-3333-4333-8333-333333333333";
const RECIPE = "44444444-4444-4444-8444-444444444444";
const FOREIGN = "55555555-5555-4555-8555-555555555555";

let fake: ReturnType<typeof createFakeSupabase>;
const generateObject = jest.fn();
jest.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));
jest.mock("@/lib/supabase/server", () => ({ createClient: async () => fake }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("ai", () => ({
  generateObject: (...args: unknown[]) => generateObject(...args),
  APICallError: { isInstance: () => false },
  RetryError: { isInstance: () => false },
}));
jest.mock("@ai-sdk/openai", () => ({ openai: (model: string) => model }));

import { deleteRecipe, parseRecipe, saveRecipe } from "./recipe-actions";

const draft = {
  name: "Palak Paneer", servings: "4", note: null, steps: null,
  ingredients: [{ name: "Paneer", amount: "400 g", staple: false }],
};
const originalKey = process.env.OPENAI_API_KEY;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.OPENAI_API_KEY = "test-key";
  jest.spyOn(console, "error").mockImplementation(() => {});
  fake = createFakeSupabase({ tables: {
    workspaces: [{ id: WORKSPACE, kind: "household" }, { id: OTHER, kind: "household" }, { id: WORK, kind: "work" }],
    workspace_members: [
      { id: "member", workspace_id: WORKSPACE, auth_user_id: "auth-user-1" },
      { id: "work-member", workspace_id: WORK, auth_user_id: "auth-user-1" },
    ],
    grocery_items: [{ id: "g1", workspace_id: WORKSPACE, name: "Paneer", times_added: 1 }, { id: "g2", workspace_id: OTHER, name: "Secret", times_added: 9 }],
    recipes: [{ id: RECIPE, workspace_id: WORKSPACE, ...draft }, { id: FOREIGN, workspace_id: OTHER, ...draft }],
  } });
});
afterAll(() => { process.env.OPENAI_API_KEY = originalKey; });

function upload(workspaceId: string, count = 1, type = "image/jpeg") {
  const formData = new FormData();
  formData.append("workspaceId", workspaceId);
  formData.append("note", "less cream");
  for (let i = 0; i < count; i += 1) formData.append("image", new Blob(["x"], { type }));
  return formData;
}

it("reads all screenshots in one call, with this household's names only", async () => {
  generateObject.mockResolvedValue({ object: { ...draft, steps: ["Fry"] } });
  expect(await parseRecipe(upload(WORKSPACE, 2))).toMatchObject({ ok: true, draft: { name: "Palak Paneer", note: "less cream", steps: "Fry" } });
  expect(generateObject).toHaveBeenCalledTimes(1);
  const content = generateObject.mock.calls[0][0].messages[0].content;
  expect(content).toHaveLength(3);
  expect(content[0].text).toContain("Paneer");
  expect(content[0].text).not.toContain("Secret");
});

it("says so when the screenshot holds no recipe", async () => {
  generateObject.mockResolvedValue({ object: { name: "", servings: null, ingredients: [], steps: [] } });
  expect(await parseRecipe(upload(WORKSPACE))).toMatchObject({ ok: false, error: expect.stringContaining("Couldn't find a recipe") });
});

it.each([
  ["another household", () => upload(OTHER)],
  ["a work workspace", () => upload(WORK)],
  ["too many screenshots", () => upload(WORKSPACE, 4)],
  ["no screenshot", () => upload(WORKSPACE, 0)],
  ["a file that is not a JPEG", () => upload(WORKSPACE, 1, "text/html")],
])("does not spend a model call on %s", async (_, input) => {
  expect((await parseRecipe(input())).ok).toBe(false);
  expect(generateObject).not.toHaveBeenCalled();
});

it("saves a new recipe under the member who added it", async () => {
  expect((await saveRecipe({ workspaceId: WORKSPACE, recipeId: null, draft: { ...draft, name: "Dal" } })).ok).toBe(true);
  expect(fake.tables.recipes!.find((row) => row.name === "Dal")).toMatchObject({ workspace_id: WORKSPACE, added_by_member_id: "member" });
});

it("updates and deletes a recipe", async () => {
  expect((await saveRecipe({ workspaceId: WORKSPACE, recipeId: RECIPE, draft: { ...draft, name: "New" } })).ok).toBe(true);
  expect(fake.tables.recipes![0]).toMatchObject({ id: RECIPE, name: "New" });
  expect((await deleteRecipe({ workspaceId: WORKSPACE, recipeId: RECIPE })).ok).toBe(true);
  expect(fake.tables.recipes!.map((row) => row.id)).toEqual([FOREIGN]);
});

it("cannot touch another household's recipe, by its workspace or through one's own", async () => {
  for (const workspaceId of [OTHER, WORKSPACE]) {
    expect((await saveRecipe({ workspaceId, recipeId: FOREIGN, draft: { ...draft, name: "Hacked" } })).ok).toBe(false);
    await deleteRecipe({ workspaceId, recipeId: FOREIGN });
  }
  expect(fake.tables.recipes!.find((row) => row.id === FOREIGN)).toMatchObject({ name: "Palak Paneer" });
});
