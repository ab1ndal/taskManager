/** @jest-environment node */
import { POST } from "./route";

const signOut = jest.fn();
jest.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signOut } }) }));

it("answers 204 once the session is gone", async () => {
  signOut.mockResolvedValue({ error: null });
  expect((await POST()).status).toBe(204);
});

it("reports a failed sign-out instead of claiming success", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  signOut.mockResolvedValue({ error: { message: "upstream down" } });
  expect((await POST()).status).toBe(502);
});
