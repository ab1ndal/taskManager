"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toaster";

export function SignOutButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    // `fetch` rejects when there is no connection, which means the same thing here as a failure.
    const response = await fetch("/auth/signout", { method: "POST" }).catch(() => null);
    if (!response?.ok) {
      toast("Could not sign out. Check your connection and try again.", "error");
      setSigningOut(false);
    } else {
      toast("Signed out");
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <button
      onClick={handleLogout}
      disabled={signingOut}
      className={`items-center min-h-11 whitespace-nowrap text-sm text-(--color-text-secondary) hover:text-(--color-text-primary) transition-colors disabled:opacity-50 disabled:pointer-events-none ${className}`}
    >
      {signingOut ? "Signing out…" : "Sign out"}
    </button>
  );
}
