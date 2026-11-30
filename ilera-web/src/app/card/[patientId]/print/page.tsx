"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { getPatient } from "@/lib/api/endpoints";
import { RoleGuard } from "@/lib/auth/guard";
import { CardPrintSheet } from "@/components/card/CardPrintSheet";
import { Banner, Button, Skeleton } from "@/components/ui";

function CardPrintContent() {
  const params = useParams<{ patientId: string }>();
  const patientId = decodeURIComponent(params.patientId ?? "");

  const { data: patient, isLoading, error } = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => getPatient(patientId),
    enabled: Boolean(patientId),
  });

  if (isLoading) {
    return (
      <main className="mx-auto max-w-4xl space-y-4 p-6">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-64 w-full" />
      </main>
    );
  }

  if (error || !patient || !patient.card_ref) {
    return (
      <main className="mx-auto max-w-xl space-y-4 p-6">
        <Banner tone="danger" title="Card not available for printing">
          We could not load an issued card for this patient. Sign in as a registration clerk, issue a card, and obtain a Demographics grant in the patient hub before printing.
        </Banner>
        <Link href="/check-in">
          <Button variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Return to workspace
          </Button>
        </Link>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--chalk)] print:bg-white">
      <div className="no-print mx-auto max-w-4xl px-6 pt-6">
        <Link href={`/patients/${encodeURIComponent(patient.patient_id)}`}>
          <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to patient hub
          </Button>
        </Link>
      </div>
      <CardPrintSheet patient={patient} />
    </main>
  );
}

export default function CardPrintPage() {
  return (
    <RoleGuard capability="ENROLL_AND_CARD">
      <CardPrintContent />
    </RoleGuard>
  );
}
