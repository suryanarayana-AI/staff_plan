"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGE_LABELS: Record<string, string> = {
  "/planning": "Planning",
  "/employees": "Employees",
  "/projects": "Projects",
  "/auftraege": "Auftr\u00e4ge",
  "/specifications": "Specifications",
  "/specifications/skills": "Skills Catalog",
  "/specifications/tiers": "Budget Tiers & Templates",
  "/specifications/matrix": "Employee Skills Matrix",
  "/specifications/configure": "Configure Project",
};

export default function Breadcrumb() {
  const pathname = usePathname();
  const label = PAGE_LABELS[pathname] || pathname.split("/").pop() || "";

  return (
    <nav
      aria-label="Breadcrumb"
      className="flex items-center gap-1.5 px-6 py-2.5 text-sm md:px-6"
      style={{
        background: "var(--bg-sidebar)",
        borderBottom: "1px solid var(--border-sidebar)",
      }}
    >
      <Link
        href="/planning"
        className="transition-colors"
        style={{ color: "var(--text-muted)" }}
        onMouseEnter={(e) => ((e.currentTarget as HTMLAnchorElement).style.color = "var(--text-secondary)")}
        onMouseLeave={(e) => ((e.currentTarget as HTMLAnchorElement).style.color = "var(--text-muted)")}
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955a1.126 1.126 0 011.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
        </svg>
      </Link>
      <svg className="h-3.5 w-3.5" style={{ color: "var(--border-sidebar)" }} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
      </svg>
      <span className="font-medium" style={{ color: "var(--text-primary)" }}>{label}</span>
    </nav>
  );
}
