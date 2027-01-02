"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Four destinations, which is the limit.
 *
 * Every link is flex-shrink-0, so an entry that does not fit makes the page scroll sideways on a
 * 393px iPhone — the defect tasks/lessons.md records. Money fits because "Sign out" moves into
 * Settings below `sm` (nav-user.tsx). /workspaces is a rare setup screen, still reachable from the
 * /tasks sidebar and by URL.
 */
const links = [
  { href: "/tasks", label: "Tasks" },
  { href: "/board", label: "Board" },
  { href: "/groceries", label: "Groceries" },
  { href: "/money", label: "Money" },
];

/**
 * Client-side because the active state needs the current path. The sidebar on /tasks has always
 * highlighted where you are; the top nav rendered every link identically, so at a glance there was
 * nothing telling you which section you were in.
 */
export function NavLinks() {
  // `usePathname()` is typed as string but returns null outside a mounted app router — no link is
  // active in that case, which is the right answer rather than a crash.
  const pathname = usePathname() as string | null;

  return (
    <>
      {links.map(({ href, label }) => {
        const active = pathname === href || pathname?.startsWith(`${href}/`) === true;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            // A 20px-tall text link is a 20px touch target. The nav is 52px tall, so the full 44px
            // minimum fits without changing how the bar looks.
            className={`flex-shrink-0 inline-flex items-center min-h-11 text-sm font-medium transition-colors duration-150 ${
              active
                ? "text-(--color-text-primary)"
                : "text-(--color-text-secondary) hover:text-(--color-text-primary)"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </>
  );
}
