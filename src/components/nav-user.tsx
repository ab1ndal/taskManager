"use client";

import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { SignOutButton } from "@/components/sign-out-button";

export function NavUser({ name, email }: { name: string; email: string }) {
  return (
    <div className="flex items-center gap-3">
      <Link
        href="/settings?tab=profile"
        className="hidden sm:inline-flex items-center min-h-11 text-sm font-medium text-(--color-text-primary) hover:text-(--color-accent) transition-colors"
      >
        {name || email}
      </Link>
      {/*
        The avatar carries the same link as the name beside it, because the name is hidden below
        `sm` and settings has no other entry point: it is absent from `NavLinks`, so on a phone
        there was no route to it at all — including the Notifications tab that enables push.
      */}
      <Link
        href="/settings?tab=profile"
        aria-label="Settings"
        className="inline-flex items-center justify-center w-11 h-11 -mx-1 rounded-full transition-opacity hover:opacity-80"
      >
        <Avatar name={name} email={email} size="sm" />
      </Link>
      {/* On a phone the four destinations need this width, so signing out is in Settings there. */}
      <SignOutButton className="hidden sm:inline-flex" />
    </div>
  );
}
