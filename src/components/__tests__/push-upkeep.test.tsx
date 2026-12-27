import { render, waitFor } from "@testing-library/react";
import { PushUpkeep } from "../push-upkeep";

const fetchMock = jest.fn();
const clearAppBadge = jest.fn().mockResolvedValue(undefined);
const getSubscription = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockResolvedValue({ ok: true });
  global.fetch = fetchMock;
  Object.defineProperty(navigator, "clearAppBadge", { configurable: true, value: clearAppBadge });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager: { getSubscription } }) },
  });
  (window as unknown as { PushManager: unknown }).PushManager = function () {};
});

it("clears the badge when the app opens", async () => {
  getSubscription.mockResolvedValue(null);

  render(<PushUpkeep />);

  await waitFor(() => expect(clearAppBadge).toHaveBeenCalled());
});

it("re-registers the subscription the browser currently holds", async () => {
  const json = { endpoint: "https://web.push.apple.com/live", keys: {} };
  getSubscription.mockResolvedValue({ toJSON: () => json });

  render(<PushUpkeep />);

  // By `fetch`, never a Server Action: Next queues those, so the user's first tap would wait.
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/push-subscription",
      expect.objectContaining({ method: "POST", body: JSON.stringify(json) })
    )
  );
});

it("does not register anything when the device has no subscription", async () => {
  getSubscription.mockResolvedValue(null);

  render(<PushUpkeep />);

  await waitFor(() => expect(clearAppBadge).toHaveBeenCalled());
  expect(fetchMock).not.toHaveBeenCalled();
});
