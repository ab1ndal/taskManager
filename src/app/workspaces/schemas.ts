// `* as z`, not `{ z }`: the browser bundle otherwise keeps every zod locale, 40 KB gzipped.
import * as z from "zod";

const uuid = z.uuid("Expected a UUID");

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required").max(100, "Name must be 100 characters or fewer"),
  kind: z.enum(["household", "work"]),
});

/** Lowercased because migration 038 stores and matches invite addresses that way. */
export const inviteMemberSchema = z.object({
  workspaceId: uuid,
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254)),
});

export const inviteIdSchema = z.object({ inviteId: uuid });
export const workspaceIdSchema = z.object({ workspaceId: uuid });
