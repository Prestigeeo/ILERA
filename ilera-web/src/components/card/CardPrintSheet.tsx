"use client";

import React from "react";
import { Download, Printer } from "lucide-react";
import { HealthCard } from "./HealthCard";
import { Button } from "@/components/ui";
import type { Patient } from "@/types/domain";

function CropFrame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="inline-flex flex-col items-start gap-2">
      <span className="no-print text-xs font-medium text-[var(--muted)]">{label}</span>
      <div className="relative p-[4mm]">
        {/* Corner crop marks for physical cutting */}
        <span aria-hidden="true" className="pointer-events-none absolute top-0 left-[4mm] h-[3mm] w-px bg-[var(--ink)]" />
        <span aria-hidden="true" className="pointer-events-none absolute top-[4mm] left-0 h-px w-[3mm] bg-[var(--ink)]" />
        <span aria-hidden="true" className="pointer-events-none absolute top-0 right-[4mm] h-[3mm] w-px bg-[var(--ink)]" />
        <span aria-hidden="true" className="pointer-events-none absolute top-[4mm] right-0 h-px w-[3mm] bg-[var(--ink)]" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-[4mm] h-[3mm] w-px bg-[var(--ink)]" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-[4mm] left-0 h-px w-[3mm] bg-[var(--ink)]" />
        <span aria-hidden="true" className="pointer-events-none absolute right-[4mm] bottom-0 h-[3mm] w-px bg-[var(--ink)]" />
        <span aria-hidden="true" className="pointer-events-none absolute right-0 bottom-[4mm] h-px w-[3mm] bg-[var(--ink)]" />
        {children}
      </div>
    </div>
  );
}

export function CardPrintSheet({ patient }: { patient: Patient }) {
  const issuer = patient.issuer_facility ?? "OAUTHC";

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-[var(--ink)]">Print ILERA health card</h1>
          <p className="text-sm text-[var(--muted)]">
            Print at <strong>100% scale</strong> on A4 paper (ISO ID-1: 85.6 × 54 mm). Disable &ldquo;Fit to page&rdquo;.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" leftIcon={<Printer className="h-4 w-4" />} onClick={handlePrint}>
            Print card
          </Button>
          <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={handlePrint}>
            Download as PDF
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-8 rounded-[12px] border border-[var(--line)] bg-white p-6 print:border-0 print:p-0">
        <CropFrame label="Front (85.6 × 54 mm)">
          <HealthCard
            side="front"
            patientName={patient.name}
            healthId={patient.patient_id}
            cardRef={patient.card_ref}
            issuerFacility={issuer}
            issuedAt={patient.issued_at}
            cardStatus={patient.card_status}
            facePhotoData={patient.face_photo_data}
          />
        </CropFrame>

        <CropFrame label="Back (85.6 × 54 mm)">
          <HealthCard
            side="back"
            patientName={patient.name}
            healthId={patient.patient_id}
            cardRef={patient.card_ref}
            issuerFacility={issuer}
            issuedAt={patient.issued_at}
            cardStatus={patient.card_status}
            facePhotoData={patient.face_photo_data}
          />
        </CropFrame>
      </div>
    </div>
  );
}
