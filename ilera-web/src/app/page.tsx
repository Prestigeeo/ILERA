"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/session";
import { getDefaultRouteForRole } from "@/lib/auth/roles";

export default function HomePage() {
  const { staff, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (staff) {
      router.replace(getDefaultRouteForRole(staff.role));
    } else {
      router.replace("/login");
    }
  }, [staff, loading, router]);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <p className="text-[15px] text-[var(--muted)]">Loading ILERA…</p>
    </main>
  );
}
