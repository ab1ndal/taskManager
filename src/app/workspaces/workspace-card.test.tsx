import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { inviteMember } from "./actions";
import { WorkspaceCard } from "./workspace-card";

jest.mock("./actions", () => ({ inviteMember: jest.fn(), cancelInvite: jest.fn(), leaveWorkspace: jest.fn() }));

const workspace = {
  id: "w1",
  name: "Home",
  kind: "household",
  members: [{ id: "m1", name: "Alice" }, { id: "m2", name: "Bob" }],
  invites: [{ id: "i1", email: "cara@example.com" }],
};

it("shows who is in the workspace and who is invited", () => {
  render(<WorkspaceCard workspace={workspace} />);
  expect(screen.getByText("Alice, Bob")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancel the invite to cara@example.com" })).toBeInTheDocument();
});

it("keeps the address and says why when an invite is refused", async () => {
  (inviteMember as jest.Mock).mockResolvedValue({ ok: false, error: "You are already in this workspace." });
  render(<WorkspaceCard workspace={workspace} />);
  const field = screen.getByLabelText("Invite by email");
  await userEvent.type(field, "alice@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Invite" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("You are already in this workspace.");
  expect(field).toHaveValue("alice@example.com");
});
