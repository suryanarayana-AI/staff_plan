"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Stats = { skills: number; tiers: number; specs: number };

const sections = [
  {
    href: "/specifications/skills",
    title: "Skills Catalog",
    description: "Define specialist skills like Fenster, Dach, Fassade, Leitungen, etc.",
    icon: "M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085",
    color: "bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400",
    statKey: "skills" as const,
    statLabel: "skills defined",
  },
  {
    href: "/specifications/tiers",
    title: "Budget Tiers & Templates",
    description: "Configure staffing templates based on project budget hours.",
    icon: "M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z",
    color: "bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400",
    statKey: "tiers" as const,
    statLabel: "budget tiers",
  },
  {
    href: "/specifications/matrix",
    title: "Employee Skills Matrix",
    description: "View and edit skill ratings for all employees across all specialties.",
    icon: "M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h7.5c.621 0 1.125-.504 1.125-1.125m-9.75 0V5.625m0 12.75v-1.5c0-.621.504-1.125 1.125-1.125m18.375 2.625V5.625m0 12.75c0 .621-.504 1.125-1.125 1.125m1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125m0 3.75h-7.5A1.125 1.125 0 0112 18.375m9.75-12.75c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125m19.5 0v1.5c0 .621-.504 1.125-1.125 1.125M2.25 5.625v1.5c0 .621.504 1.125 1.125 1.125m0 0h17.25m-17.25 0h7.5c.621 0 1.125.504 1.125 1.125M3.375 8.25c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125m17.25-3.75h-7.5c-.621 0-1.125.504-1.125 1.125m8.625-1.125c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125M12 10.875v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 10.875c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125M13.125 12h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125M20.625 12c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5M12 14.625v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 14.625c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125m0 0v1.5c0 .621-.504 1.125-1.125 1.125m0 0h-7.5",
    color: "bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400",
    statKey: "specs" as const,
    statLabel: "projects configured",
  },
];

export default function SpecificationsPage() {
  const [stats, setStats] = useState<Stats>({ skills: 0, tiers: 0, specs: 0 });

  useEffect(() => {
    Promise.all([
      fetch("/api/skills").then((r) => r.json()),
      fetch("/api/budget-tiers").then((r) => r.json()).catch(() => []),
      fetch("/api/project-specs").then((r) => r.json()).catch(() => []),
    ]).then(([skills, tiers, specs]) => {
      setStats({
        skills: Array.isArray(skills) ? skills.length : 0,
        tiers: Array.isArray(tiers) ? tiers.length : 0,
        specs: Array.isArray(specs) ? specs.length : 0,
      });
    });
  }, []);

  return (
    <div className="p-6">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-primary">Specifications</h1>
        <p className="mt-1 text-sm text-muted">
          Manage skills, budget templates, and project staffing configurations
        </p>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {sections.map((section) => (
          <Link
            key={section.href}
            href={section.href}
            className="group rounded-lg p-6 transition-all surface border-theme"
            style={{ transition: "box-shadow 0.15s, border-color 0.15s" }}
            onMouseEnter={e => {
              (e.currentTarget as HTMLAnchorElement).style.boxShadow = "0 4px 12px rgba(0,0,0,0.1)";
              (e.currentTarget as HTMLAnchorElement).style.borderColor = "var(--text-muted)";
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLAnchorElement).style.boxShadow = "";
              (e.currentTarget as HTMLAnchorElement).style.borderColor = "var(--border)";
            }}
          >
            <div className={`mb-4 inline-flex rounded-lg p-2.5 ${section.color}`}>
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d={section.icon} />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-primary group-hover:text-blue-600 transition-colors">
              {section.title}
            </h3>
            <p className="mt-1 text-sm text-muted leading-relaxed">
              {section.description}
            </p>
            <div className="mt-4 flex items-center gap-1.5 text-sm font-medium text-muted">
              <span className="text-primary">{stats[section.statKey]}</span>
              <span>{section.statLabel}</span>
            </div>
          </Link>
        ))}
      </div>

      <div className="mt-8 rounded-lg p-6 text-center surface-subtle" style={{ border: "1px dashed var(--border)" }}>
        <h3 className="text-sm font-semibold text-secondary">Quick Start</h3>
        <p className="mt-1 text-sm text-muted">
          1. Define skills &rarr; 2. Set up budget tiers &amp; templates &rarr; 3. Rate employee skills &rarr; 4. Configure projects
        </p>
      </div>
    </div>
  );
}
