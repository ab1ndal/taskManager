"use client";

import { useRouter } from "next/navigation";

import { field } from "./ui";

/** Nothing for someone with one household. `keep` holds the rest of the address. */
export function HouseholdPicker({
  households, workspaceId, keep,
}: {
  households: { id: string; name: string }[];
  workspaceId: string;
  keep: Record<string, string>;
}) {
  const router = useRouter();
  if (households.length < 2) return null;
  return (
    <select
      aria-label="Household" className={`${field} max-w-52`} value={workspaceId}
      onChange={(e) => router.push(`/money?${new URLSearchParams({ ...keep, workspace: e.target.value })}`)}
    >
      {households.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
    </select>
  );
}
