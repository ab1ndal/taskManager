"use client";

import { useState, useTransition } from "react";
import { acceptInvite, createWorkspace } from "./actions";
import { toast } from "@/components/toaster";
import { WorkspaceCard, type WorkspaceCardData } from "./workspace-card";
import { Dialog } from "@/components/dialog";

export interface ReceivedInvite {
  id: string;
  workspaceName: string;
}

interface WorkspacesClientProps {
  workspaces: WorkspaceCardData[];
  receivedInvites: ReceivedInvite[];
}

export function WorkspacesClient({ workspaces, receivedInvites }: WorkspacesClientProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"household" | "work">("household");
  const [isPending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    startTransition(async () => {
      const result = await createWorkspace(name, kind);
      // Inline only. This fires while the dialog is open, and a toast behind an open dialog is
      // inert — the same reason the task modals report inline.
      if (!result.ok) return setFormError(result.error.replace(/^Invalid input: /, ""));
      toast(`Workspace "${result.name}" created`);
      setModalOpen(false);
      setName("");
      setKind("household");
    });
  };

  const handleAccept = (invite: ReceivedInvite) => {
    startTransition(async () => {
      const result = await acceptInvite({ inviteId: invite.id });
      toast(result.ok ? `Joined "${invite.workspaceName}"` : result.error, result.ok ? undefined : "error");
    });
  };

  return (
    <>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold tracking-tight text-(--color-text-primary)">
          Your Workspaces
        </h2>
        <button
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center min-h-11 text-sm font-semibold px-4 py-2 rounded-sm bg-(--color-accent) text-(--color-text-on-accent) hover:bg-(--color-accent-hover) transition-colors duration-150"
        >
          Create Workspace
        </button>
      </div>

      {receivedInvites.length > 0 && (
        <ul aria-label="Invites for you" className="flex flex-col gap-3 mb-6">
          {receivedInvites.map((invite) => (
            <li
              key={invite.id}
              className="rounded-sm border border-(--color-border) bg-(--color-surface) px-4 py-3 flex items-center justify-between gap-4"
            >
              <span className="min-w-0 text-sm text-(--color-text-primary)">
                You are invited to <span className="font-semibold">{invite.workspaceName}</span>
              </span>
              <button
                type="button"
                onClick={() => handleAccept(invite)}
                disabled={isPending}
                aria-label={`Accept the invite to ${invite.workspaceName}`}
                className="shrink-0 inline-flex items-center min-h-11 text-sm font-semibold px-4 py-2 rounded-sm bg-(--color-accent) text-(--color-text-on-accent) hover:bg-(--color-accent-hover) disabled:opacity-50 disabled:pointer-events-none transition-colors duration-150"
              >
                Accept
              </button>
            </li>
          ))}
        </ul>
      )}

      {workspaces.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-sm font-semibold text-(--color-text-primary) mb-1">No workspaces yet</p>
          <p className="text-sm text-(--color-text-secondary)">
            Create one, or ask a member of an existing one to invite you.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {workspaces.map((ws) => (
            <WorkspaceCard key={ws.id} workspace={ws} />
          ))}
        </div>
      )}

      {/*
        Was a hand-rolled `fixed inset-0` overlay with a click-outside handler: no role="dialog",
        no aria-modal, no focus trap, no Escape, no focus restore — none of the guarantees Phase 04
        built into the shared Dialog, which is backed by a native <dialog>.showModal().
      */}
      {modalOpen && (
        <Dialog
          open={modalOpen}
          onClose={() => {
            setModalOpen(false);
            setFormError(null);
          }}
          initialFocusSelector="#ws-name"
          ariaLabelledBy="create-workspace-title"
          className="rounded-lg border border-(--color-border) bg-(--color-surface) shadow-(--shadow-login) p-6 w-full max-w-sm max-h-[90dvh] overflow-y-auto backdrop:bg-(--color-scrim)"
        >
          <h3
            id="create-workspace-title"
            className="text-base font-semibold text-(--color-text-primary) mb-4"
          >
            Create Workspace
          </h3>
            <form onSubmit={handleCreate} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="ws-name"
                  className="text-xs font-semibold text-(--color-text-secondary)"
                >
                  Name
                </label>
                <input
                  id="ws-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Home, Acme Corp"
                  required
                  className="w-full rounded-sm border border-(--color-border) bg-(--color-bg) px-3 py-2 text-sm text-(--color-text-primary) placeholder:text-(--color-text-muted)"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-(--color-text-secondary)">
                  Kind
                </span>
                <div className="flex gap-3">
                  {(["household", "work"] as const).map((k) => (
                    <label
                      key={k}
                      className="flex items-center gap-2 text-sm text-(--color-text-primary) cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="kind"
                        value={k}
                        checked={kind === k}
                        onChange={() => setKind(k)}
                        className="accent-(--color-accent)"
                      />
                      {k === "household" ? "Household" : "Work"}
                    </label>
                  ))}
                </div>
              </div>

              {/* --color-deadline-red was deleted with the old palette; this was resolving to
                  nothing and rendering the error in the inherited text colour. */}
              {formError && (
                <p
                  role="alert"
                  className="rounded-sm bg-(--color-danger-surface) px-3 py-2 text-sm text-(--color-danger-text)"
                >
                  {formError}
                </p>
              )}

              <div className="flex gap-2 justify-end pt-1">
                <button
                  type="button"
                  onClick={() => { setModalOpen(false); setFormError(null); }}
                  className="inline-flex items-center min-h-11 text-sm font-semibold px-4 py-2 rounded-sm text-(--color-text-secondary) hover:text-(--color-text-primary) transition-colors duration-150"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending || !name.trim()}
                  className="inline-flex items-center min-h-11 text-sm font-semibold px-4 py-2 rounded-sm bg-(--color-accent) text-(--color-text-on-accent) hover:bg-(--color-accent-hover) disabled:opacity-50 disabled:pointer-events-none transition-colors duration-150"
                >
                  {isPending ? "Creating…" : "Create"}
                </button>
              </div>
            </form>
        </Dialog>
      )}
    </>
  );
}
