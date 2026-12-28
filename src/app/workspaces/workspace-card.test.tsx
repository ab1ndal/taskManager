import { render, screen } from "@testing-library/react";
import { WorkspaceCard } from "./workspace-card";

jest.mock("./actions", () => ({ joinWorkspaceByDirectory: jest.fn(), leaveWorkspace: jest.fn() }));

it.each([
  [0, "0 members"],
  [1, "1 member"],
  [2, "2 members"],
])("counts %i as %s", (member_count, text) => {
  render(
    <WorkspaceCard
      workspace={{ id: "w1", name: "Home", kind: "household", member_count }}
      initialJoined={false}
    />
  );
  expect(screen.getByText(text)).toBeInTheDocument();
});
