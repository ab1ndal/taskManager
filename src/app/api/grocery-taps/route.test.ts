/** @jest-environment node */
jest.mock("@/app/groceries/actions", () => ({ adjustQuantity: jest.fn(), setNeeded: jest.fn() }));

import { adjustQuantity, setNeeded } from "@/app/groceries/actions";
import { POST } from "./route";

const itemId = "33333333-3333-4333-8333-333333333333";
const post = (body: string) => POST(new Request("http://localhost/api/grocery-taps", { method: "POST", body }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(adjustQuantity).mockResolvedValue({ ok: true, itemId });
  jest.mocked(setNeeded).mockResolvedValue({ ok: true, itemId });
});

it("applies the taps in order through the checked actions", async () => {
  const response = await post(JSON.stringify({ itemId, taps: [{ delta: 3 }, { needed: true }, { delta: -1 }] }));
  expect(await response.json()).toEqual({ ok: true });
  expect(jest.mocked(adjustQuantity).mock.calls).toEqual([[{ itemId, delta: 3 }], [{ itemId, delta: -1 }]]);
  expect(setNeeded).toHaveBeenCalledWith({ itemId, needed: true });
});

it("stops at the first refusal and passes it on", async () => {
  jest.mocked(adjustQuantity).mockResolvedValue({ ok: false, error: "Forbidden" });
  const response = await post(JSON.stringify({ itemId, taps: [{ delta: 3 }, { needed: true }] }));
  expect(await response.json()).toEqual({ ok: false, error: "Forbidden" });
  expect(setNeeded).not.toHaveBeenCalled();
});

it.each([
  "not json",
  JSON.stringify({ itemId, taps: [] }),
  JSON.stringify({ itemId, taps: [{ delta: 100 }] }),
  JSON.stringify({ itemId: "nope", taps: [{ delta: 1 }] }),
])("rejects malformed input: %s", async (body) => {
  expect((await post(body)).status).toBe(400);
  expect(adjustQuantity).not.toHaveBeenCalled();
});
