import Link from "next/link";

import styles from "./money.module.css";

export function ViewTabs({ open, workspaceId }: { open: "month" | "overview"; workspaceId: string }) {
  const tabs = [
    { view: "month", label: "Month", href: `/money?${new URLSearchParams({ workspace: workspaceId })}` },
    { view: "overview", label: "Overview", href: `/money?${new URLSearchParams({ view: "overview", workspace: workspaceId })}` },
  ];
  return (
    <nav aria-label="Money views" className="-ml-1 mb-1 flex gap-1">
      {tabs.map(({ view, label, href }) => (
        <Link key={view} href={href} aria-current={view === open ? "page" : undefined} className={`${styles.tab} inline-flex min-h-11 items-center rounded-sm px-4 text-sm font-semibold`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
