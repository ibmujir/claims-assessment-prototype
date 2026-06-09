"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
  isActive: (path: string) => boolean;
};

const NAV: NavItem[] = [
  {
    href: "/create",
    label: "Create",
    icon: (
      <svg
        aria-hidden
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <path d="M8 3v10M3 8h10" />
      </svg>
    ),
    isActive: (p) => p === "/create" || p.startsWith("/create/"),
  },
  {
    href: "/",
    label: "Claims",
    icon: (
      <svg
        aria-hidden
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      >
        <rect x="2" y="3" width="3.5" height="10" rx="0.5" />
        <rect x="6.25" y="3" width="3.5" height="6.5" rx="0.5" />
        <rect x="10.5" y="3" width="3.5" height="8" rx="0.5" />
      </svg>
    ),
    isActive: (p) => p === "/" || p.startsWith("/claims"),
  },
  {
    href: "/orchestration",
    label: "Orchestration",
    icon: (
      <svg
        aria-hidden
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="3" cy="3.5" r="1.5" />
        <circle cx="3" cy="12.5" r="1.5" />
        <circle cx="13" cy="8" r="1.5" />
        <path d="M4.3 4.4l7.4 2.9M4.3 11.6l7.4-2.9" />
      </svg>
    ),
    isActive: (p) => p.startsWith("/orchestration"),
  },
];

export function Sidebar() {
  const pathname = usePathname() ?? "/";

  return (
    <aside className="flex h-screen w-56 flex-none flex-col border-r border-stone-200 bg-white">
      <Link
        href="/"
        className="flex border-b border-stone-200 px-5 py-4 hover:bg-stone-50"
      >
        <span className="font-semibold tracking-tight text-slate-900">
          Claims Assessment Agent
        </span>
      </Link>

      <nav className="flex-1 px-2 py-3" aria-label="Primary">
        <ul className="space-y-0.5">
          {NAV.map((item) => {
            const active = item.isActive(pathname);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors",
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-stone-100 hover:text-slate-900",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-4 w-4 items-center justify-center",
                      active ? "text-white" : "text-slate-500 group-hover:text-slate-700",
                    )}
                  >
                    {item.icon}
                  </span>
                  <span className="font-medium">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-stone-200 px-5 py-3">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
          Demo mode · Canned
        </span>
      </div>
    </aside>
  );
}
