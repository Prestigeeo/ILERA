"use client";

import { useRouter } from "next/navigation";
import { RoleGuard } from "@/lib/auth/guard";
import { ManualIdForm } from "@/components/scan/ManualIdForm";

export default function FindPatientPage() {
  const router = useRouter();
  return (
    <RoleGuard capability="REQUEST_ACCESS">
      <div className="max-w-xl space-y-4">
        <h1 className="text-2xl font-semibold">Open patient workspace</h1>
        <p>Enter the Health ID supplied at check-in. Patient approval is required before viewing records.</p>
        <ManualIdForm onLookup={(id) => router.push(`/patients/${encodeURIComponent(id)}`)} />
      </div>
    </RoleGuard>
  );
}
