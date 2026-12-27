/** @jest-environment node */
import { POST } from "./route";
import { subscribeToPush } from "@/app/settings/notification-actions";

jest.mock("@/app/settings/notification-actions", () => ({ subscribeToPush: jest.fn() }));

const post = (body: string) =>
  POST(new Request("https://hearth.test/api/push-subscription", { method: "POST", body }));

it("registers the posted subscription", async () => {
  jest.mocked(subscribeToPush).mockResolvedValue({ success: true });
  const response = await post(JSON.stringify({ endpoint: "https://web.push.apple.com/a" }));
  expect(subscribeToPush).toHaveBeenCalledWith({ endpoint: "https://web.push.apple.com/a" });
  expect(response.status).toBe(200);
});

it("hands a malformed body to validation rather than crashing", async () => {
  jest.mocked(subscribeToPush).mockResolvedValue({ error: "unsupported" });
  const response = await post("{");
  expect(subscribeToPush).toHaveBeenCalledWith(null);
  expect(response.status).toBe(400);
});
