import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NavUser } from "../nav-user";

const push = jest.fn();
const refresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

const toast = jest.fn();
jest.mock("@/components/toaster", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const fetchMock = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = fetchMock;
});

async function clickSignOut() {
  render(<NavUser name="Ada" email="ada@example.com" />);
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
}

it("signs out on the server and goes to the login page", async () => {
  fetchMock.mockResolvedValue({ ok: true });

  await clickSignOut();

  expect(fetchMock).toHaveBeenCalledWith("/auth/signout", { method: "POST" });
  expect(push).toHaveBeenCalledWith("/login");
  expect(refresh).toHaveBeenCalled();
});

it.each([
  ["offline", () => fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))],
  ["the server refuses", () => fetchMock.mockResolvedValue({ ok: false })],
])("says so and lets the user retry when %s", async (_case, arrange) => {
  arrange();

  await clickSignOut();

  expect(toast).toHaveBeenCalledWith(expect.stringMatching(/could not sign out/i), "error");
  expect(push).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
});
