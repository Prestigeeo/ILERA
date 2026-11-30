"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Building2,
  ClipboardList,
  LogOut,
  QrCode,
  UserPlus,
  Users,
} from "lucide-react";
import { useAuth } from "@/lib/auth/session";
import { formatRoleLabel, getDefaultRouteForRole, getNavItemsForRole } from "@/lib/auth/roles";
import { DEMO_ACCOUNTS } from "@/lib/mocks/fixtures/seed";
import { Badge, Button } from "@/components/ui";
import { IleraLogo } from "@/components/brand/IleraLogo";

const SHOW_DEMO_SWITCHER = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

function getInitials(name: string): string {
  const parts = name
    .replace(/\([^)]*\)/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

function NavIcon({ href }: { href: string }) {
  const cls = "h-4 w-4 shrink-0";
  if (href.startsWith("/check-in")) return <QrCode className={cls} aria-hidden="true" />;
  if (href.startsWith("/patients/new")) return <UserPlus className={cls} aria-hidden="true" />;
  if (href.startsWith("/patients/")) return <Users className={cls} aria-hidden="true" />;
  if (href.startsWith("/dashboard")) return <Activity className={cls} aria-hidden="true" />;
  return <ClipboardList className={cls} aria-hidden="true" />;
}

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const { staff, loading, signIn, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (!loading && !staff) {
      router.replace("/login");
    }
  }, [loading, staff, router]);

  if (loading || !staff) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <p className="text-[15px] text-[var(--muted)]">Loading workspace…</p>
      </main>
    );
  }

  const navItems = getNavItemsForRole(staff.role);

  const handleDemoSwitch = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const acct = DEMO_ACCOUNTS.find((a) => a.staff_id === e.target.value);
    if (!acct) return;
    setSwitching(true);
    try {
      const nextStaff = await signIn(acct.email, acct.password);
      router.push(getDefaultRouteForRole(nextStaff.role));
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--chalk)]">
      {/* Demo environment notice — only shown when NEXT_PUBLIC_DEMO_MODE is explicitly enabled */}
      {SHOW_DEMO_SWITCHER && (
        <div className="no-print border-b border-[var(--line)] bg-[var(--ink)] px-4 py-1.5 text-xs text-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
            <span>Demo environment — not for real patient data</span>
            <span className="hidden sm:inline opacity-80">
              One patient. One card. Connected care.
            </span>
          </div>
        </div>
      )}

      {/* Staff header */}
      <header className="no-print sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm shadow-[0_1px_2px_rgba(14,47,42,0.03)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href={getDefaultRouteForRole(staff.role)}
              className="flex items-center"
            >
              <IleraLogo size="md" />
            </Link>
            <div className="hidden h-5 w-px bg-[var(--line)] sm:block" aria-hidden="true" />
            <div className="flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--chalk)] px-3 py-1 text-xs text-[var(--muted)]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
              <span className="font-medium text-[var(--ink)]">{staff.facility_name}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {SHOW_DEMO_SWITCHER && (
              <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <span className="sr-only">Switch demo account</span>
                <select
                  aria-label="Switch demo facility account"
                  value={staff.staff_id}
                  disabled={switching}
                  onChange={handleDemoSwitch}
                  className="min-h-[40px] rounded-[8px] border border-[var(--line)] bg-[var(--chalk)] px-2.5 py-1 text-sm text-[var(--ink)]"
                >
                  {DEMO_ACCOUNTS.map((acct) => (
                    <option key={acct.staff_id} value={acct.staff_id}>
                      Demo: {acct.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="hidden h-8 w-8 items-center justify-center rounded-full bg-[var(--primary-soft)] text-xs font-semibold text-[var(--primary)] sm:inline-flex"
              >
                {getInitials(staff.name)}
              </span>
              <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2">
                <span className="text-sm font-medium text-[var(--ink)]">{staff.name}</span>
                <Badge tone="neutral">{formatRoleLabel(staff.role)}</Badge>
              </div>
            </div>

            <Button
              variant="secondary"
              size="sm"
              leftIcon={<LogOut className="h-4 w-4" />}
              onClick={() => void signOut()}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6 pb-24 md:pb-8">
        {/* Desktop left navigation */}
        <aside className="no-print hidden w-60 shrink-0 md:block" aria-label="Primary navigation">
          <nav className="sticky top-20 space-y-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-2.5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
            <div className="px-3 pb-1.5 pt-1 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
              {staff.role === "FACILITY_ADMIN" ? "Administration" : "Clinical Workspace"}
            </div>
            {navItems.map((item) => {
              const active =
                pathname === item.href ||
                (item.href.startsWith("/patients/") &&
                  item.href !== "/patients/new" &&
                  pathname.startsWith("/patients/") &&
                  pathname !== "/patients/new");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-[44px] items-center gap-2.5 rounded-[8px] px-3 py-2 text-[15px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--primary-soft)] text-[var(--primary)] shadow-[inset_3px_0_0_0_var(--primary)]"
                      : "text-[var(--ink)] hover:bg-[var(--chalk)]"
                  }`}
                >
                  <NavIcon href={item.href} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Main content */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed right-0 bottom-0 left-0 z-40 border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm md:hidden"
      >
        <div className="flex items-stretch justify-around px-1 py-1">
          {navItems.map((item) => {
            const active =
              pathname === item.href ||
              (item.href.startsWith("/patients/") &&
                item.href !== "/patients/new" &&
                pathname.startsWith("/patients/") &&
                pathname !== "/patients/new");
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[48px] flex-1 flex-col items-center justify-center gap-1 rounded-[8px] px-2 text-xs font-medium ${
                  active ? "text-[var(--primary)]" : "text-[var(--muted)]"
                }`}
              >
                <NavIcon href={item.href} />
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
