"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toaster";
import { Avatar } from "@/components/avatar";
import { SignOutButton } from "@/components/sign-out-button";

export function ProfileTab() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setName(user.user_metadata?.name ?? "");
        setEmail(user.email ?? "");
      }
      setFetching(false);
    });
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({
      data: { name: name.trim() },
    });
    if (error) {
      toast(error.message, "error");
    } else {
      // The nav reads the name from the access token, which only a refresh re-issues.
      await supabase.auth.refreshSession();
      toast("Profile updated");
      router.refresh();
    }
    setLoading(false);
  }

  if (fetching) {
    // Skeleton rather than a "Loading…" string: it reserves the same space the real content takes,
    // so the page does not jump when the user arrives. Every other route already does this.
    return (
      <div className="max-w-sm" aria-busy="true">
        <span className="sr-only">Loading your profile…</span>
        <div className="mb-6 h-7 w-24 animate-pulse rounded-sm bg-(--color-border)" />
        <div className="mb-6 flex items-center gap-4">
          <div className="h-14 w-14 animate-pulse rounded-full bg-(--color-border)" />
          <div className="flex flex-col gap-2">
            <div className="h-4 w-32 animate-pulse rounded-sm bg-(--color-border)" />
            <div className="h-4 w-44 animate-pulse rounded-sm bg-(--color-border)" />
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <div className="h-[38px] animate-pulse rounded-sm bg-(--color-border)" />
          <div className="h-[38px] animate-pulse rounded-sm bg-(--color-border)" />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-sm">
      <h2 className="mb-6 text-xl font-semibold tracking-tight">Profile</h2>

      <div className="flex items-center gap-4 mb-6">
        <Avatar name={name} email={email} size="lg" />
        <div>
          <p className="text-sm font-semibold text-(--color-text-primary)">{name || "—"}</p>
          <p className="text-sm text-(--color-text-secondary)">{email}</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-xs font-medium text-(--color-text-secondary)">
            Name
          </label>
          <input
            id="name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-11 rounded-sm border border-(--color-border) bg-(--color-bg) px-3 py-[9px] text-sm"
            placeholder="Your name"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-(--color-text-secondary)">Email</label>
          <p className="rounded-sm border border-(--color-border) bg-(--color-bg) px-3 py-[9px] text-sm text-(--color-text-muted) wrap-break-word">
            {email}
          </p>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-fit min-h-11 rounded-sm bg-(--color-accent) px-5 py-[10px] text-sm font-medium text-(--color-text-on-accent) hover:bg-(--color-accent-hover) disabled:opacity-50 transition-colors"
        >
          {loading ? "Saving…" : "Save changes"}
        </button>
      </form>

      {/* The nav has no room for this on a phone. */}
      <SignOutButton className="mt-8 inline-flex sm:hidden" />
    </div>
  );
}
