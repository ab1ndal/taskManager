"use client";

import { useState, useTransition } from "react";

import { setFinishedThrough } from "./actions";
import { monthLabel } from "./months";
import { field, label } from "./ui";

export function FinishedPicker({ workspaceId, options, value }: { workspaceId: string; options: string[]; value: string | null }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleChange = (month: string) => {
    setError(null);
    startTransition(async () => {
      const result = await setFinishedThrough({ workspaceId, month }).catch(() => ({ ok: false as const, error: "That was not saved. Check your connection and try again." }));
      if (!result.ok) setError(result.error);
    });
  };

  return (
    <div className="max-w-xs">
      <label className={label}>
        Finished entering through
        <select className={field} value={value ?? ""} disabled={isPending} onChange={(e) => handleChange(e.target.value)}>
          {value === null && <option value="" disabled>Pick a month</option>}
          {options.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="mt-2 rounded-sm bg-(--color-danger-surface) px-3 py-2 text-sm text-(--color-danger-text)">{error}</p>}
    </div>
  );
}
