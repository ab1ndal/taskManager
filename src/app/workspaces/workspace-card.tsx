"use client";

import { useState, useTransition } from "react";
import { cancelInvite, inviteMember, leaveWorkspace } from "./actions";
import { toast } from "@/components/toaster";
import { ConfirmDialog } from "@/components/confirm-dialog";

export interface WorkspaceCardData {
  id: string;
  name: string;
  kind: string;
  members: { id: string; name: string }[];
  invites: { id: string; email: string }[];
}

const quietButton =
  "shrink-0 inline-flex items-center min-h-11 text-2xs font-semibold px-3 py-1 rounded-sm transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none text-(--color-text-secondary) hover:bg-(--color-danger-surface) hover:text-(--color-danger-text)";

export function WorkspaceCard({ workspace }: { workspace: WorkspaceCardData }) {
  const [email, setEmail] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const emailId = `invite-email-${workspace.id}`;

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    startTransition(async () => {
      const result = await inviteMember({ workspaceId: workspace.id, email });
      if (!result.ok) return setInviteError(result.error.replace(/^Invalid input: /, ""));
      toast(`Invited ${email.trim()}. They will see it under Workspaces when they sign in.`);
      setEmail("");
    });
  };

  const handleCancel = (invite: { id: string; email: string }) => {
    startTransition(async () => {
      const result = await cancelInvite({ inviteId: invite.id });
      toast(result.ok ? `Cancelled the invite to ${invite.email}` : result.error, result.ok ? undefined : "error");
    });
  };

  const handleLeave = () => {
    setLeaveConfirmOpen(false);
    startTransition(async () => {
      const result = await leaveWorkspace(workspace.id);
      toast(result.ok ? `Left "${workspace.name}"` : result.error, result.ok ? undefined : "error");
    });
  };

  const isHousehold = workspace.kind === "household";

  return (
    <section
      aria-label={workspace.name}
      className="rounded-sm border border-(--color-border) bg-(--color-surface) px-4 py-3 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-sm font-semibold text-(--color-text-primary) truncate">{workspace.name}</span>
          <span
            className={`self-start text-2xs font-semibold px-2 py-0.5 rounded-full ${
              isHousehold
                ? "bg-(--color-kind-household-surface) text-(--color-kind-household-text)"
                : "bg-(--color-kind-work-surface) text-(--color-kind-work-text)"
            }`}
          >
            {isHousehold ? "Household" : "Work"}
          </span>
        </div>
        <button type="button" onClick={() => setLeaveConfirmOpen(true)} disabled={isPending} className={quietButton}>
          Leave
        </button>
      </div>

      <p className="text-sm text-(--color-text-secondary)">
        <span className="font-semibold">Members:</span> {workspace.members.map((m) => m.name).join(", ")}
      </p>

      {workspace.invites.length > 0 && (
        <ul aria-label={`Pending invites to ${workspace.name}`} className="flex flex-col">
          {workspace.invites.map((invite) => (
            <li key={invite.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-sm text-(--color-text-secondary)">Invited {invite.email}</span>
              <button
                type="button"
                onClick={() => handleCancel(invite)}
                disabled={isPending}
                aria-label={`Cancel the invite to ${invite.email}`}
                className={quietButton}
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleInvite} className="flex flex-col gap-1.5">
        <label htmlFor={emailId} className="text-xs font-semibold text-(--color-text-secondary)">
          Invite by email
        </label>
        <div className="flex gap-2">
          <input
            id={emailId}
            type="email"
            autoComplete="off"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={inviteError !== null}
            aria-describedby={inviteError ? `${emailId}-error` : undefined}
            className="min-h-11 min-w-0 flex-1 rounded-sm border border-(--color-border) bg-(--color-bg) px-3 py-2 text-base sm:text-sm text-(--color-text-primary)"
          />
          <button
            type="submit"
            disabled={isPending || !email.trim()}
            className="shrink-0 inline-flex items-center min-h-11 text-sm font-semibold px-4 py-2 rounded-sm bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent) hover:text-(--color-text-on-accent) disabled:opacity-50 disabled:pointer-events-none transition-colors duration-150"
          >
            Invite
          </button>
        </div>
        {inviteError && (
          <p id={`${emailId}-error`} role="alert" className="text-sm text-(--color-danger-text)">
            {inviteError}
          </p>
        )}
      </form>

      <ConfirmDialog
        open={leaveConfirmOpen}
        id={`leave-confirm-${workspace.id}`}
        title={<>Leave &quot;{workspace.name}&quot;?</>}
        body="You will stop seeing everything in this workspace. To come back, a member has to invite you again."
        confirmLabel="Leave"
        confirmAriaLabel={`Confirm leaving "${workspace.name}"`}
        cancelAriaLabel="Cancel leaving workspace"
        onConfirm={handleLeave}
        onCancel={() => setLeaveConfirmOpen(false)}
      />
    </section>
  );
}
