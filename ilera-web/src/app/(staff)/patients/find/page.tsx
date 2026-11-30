"use client";

import { useRouter } from "next/navigation";
import { RoleGuard } from "@/lib/auth/guard";
import { ManualIdForm } from "@/components/scan/ManualIdForm";

export default function FindPatientPage() {
  const router = useRouter();
  return (
    <RoleGuard capability="REQUEST_ACCESS">
      <div className="max-w-xl space-y-5">
        <h1 className="text-2xl font-semibold text-[var(--ink)]">Patient hub</h1>
        <ManualIdForm onLookup={(id) => router.push(`/patients/${encodeURIComponent(id)}`)} />
      </div>
    </RoleGuard>
  );
}
