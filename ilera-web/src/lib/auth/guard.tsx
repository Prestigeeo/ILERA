"use client";

import React from "react";
import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { useAuth } from "./session";
import { type Capability, formatRoleLabel, getDefaultRouteForRole, hasCapability } from "./roles";
import { Button, EmptyState } from "@/components/ui";

export interface RoleGuardProps {
  capability: Capability;
  children: React.ReactNode;
}

export function RoleGuard({ capability, children }: RoleGuardProps) {
  const { staff, loading } = useAuth();

  if (loading) {
    return (
      <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
        <p className="text-[15px] text-[var(--muted)]">Checking permissions…</p>
      </div>
    );
  }

  if (!staff || !hasCapability(staff.role, capability)) {
    const fallbackHref = staff ? getDefaultRouteForRole(staff.role) : "/login";
    return (
      <EmptyState
        icon={<ShieldOff className="h-5 w-5" />}
        title="Not available for your role"
        description={
          staff
            ? `Your current role (${formatRoleLabel(staff.role)}) cannot access this section. If you believe this is a mistake, contact your facility admin.`
            : "Sign in with an authorized staff account to continue."
        }
        action={
          <Link href={fallbackHref}>
            <Button variant="secondary">Go to your workspace</Button>
          </Link>
        }
      />
    );
  }

  return <>{children}</>;
}
