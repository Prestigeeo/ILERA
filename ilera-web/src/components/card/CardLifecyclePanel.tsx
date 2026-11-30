"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Printer, RefreshCw, ShieldOff } from "lucide-react";
import { HealthCard } from "./HealthCard";
import { Badge, Banner, Button, Dialog, useToast } from "@/components/ui";
import { reissueCard, revokeCard } from "@/lib/api/endpoints";
import { formatDateTime } from "@/lib/format/date";
import type { Patient } from "@/types/domain";

export interface CardLifecyclePanelProps {
  patient: Patient;
  canManageCards: boolean;
  onCardUpdated: () => void;
}

export function CardLifecyclePanel({
  patient,
  canManageCards,
  onCardUpdated,
}: CardLifecyclePanelProps) {
  const { pushToast } = useToast();
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const issuer = patient.issuer_facility ?? "OAUTHC";
  const isRevoked = patient.card_status === "REVOKED";

  const handleRevoke = async () => {
    setBusy(true);
    setError(null);
    try {
      await revokeCard(patient.card_ref, "Reported lost by patient");
      setRevokeOpen(false);
      pushToast("Card revoked immediately", "info");
      onCardUpdated();
    } catch {
      setError("Could not revoke card right now. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleReissue = async () => {
    setBusy(true);
    setError(null);
    try {
      await reissueCard(patient.card_ref);
      pushToast("Replacement card issued with the same Health ID", "success");
      onCardUpdated();
    } catch {
      setError("Could not issue replacement card right now. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="card-section-heading" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 id="card-section-heading" className="text-lg font-semibold text-[var(--ink)]">
            Physical health card
          </h2>
          <Badge tone={isRevoked ? "danger" : "verified"}>
            {isRevoked ? "Card revoked" : patient.card_status === "REISSUED" ? "Reissued (Active)" : "Active card"}
          </Badge>
        </div>

        <div className="flex flex-wrap gap-2">
          {patient.card_ref && !isRevoked && (
            <Link href={`/card/${encodeURIComponent(patient.patient_id)}/print`}>
              <Button variant="secondary" size="sm" leftIcon={<Printer className="h-4 w-4" />}>
                Print card
              </Button>
            </Link>
          )}
          {canManageCards && patient.card_ref && !isRevoked && (
            <Button
              variant="danger"
              size="sm"
              leftIcon={<ShieldOff className="h-4 w-4" />}
              onClick={() => setRevokeOpen(true)}
            >
              Report card lost
            </Button>
          )}
          {canManageCards && isRevoked && (
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void handleReissue()}
            >
              Issue replacement card
            </Button>
          )}
        </div>
      </div>

      {error && <Banner tone="danger">{error}</Banner>}

      {isRevoked && (
        <Banner tone="danger" title="Card revoked">
          This card has been revoked and cannot be scanned for check-in. The patient&apos;s Health ID (
          <span className="font-mono font-semibold">{patient.patient_id}</span>) and clinical history remain preserved.
        </Banner>
      )}

      {patient.card_ref ? (
        <div className="flex flex-wrap gap-5 overflow-x-auto pb-2">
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
        </div>
      ) : (
        <Banner tone="info">No physical card has been issued for this patient yet.</Banner>
      )}

      {/* Card history */}
      {patient.card_history && patient.card_history.length > 0 && (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <h3 className="mb-3 text-sm font-semibold text-[var(--ink)]">Card history</h3>
          <ul className="divide-y divide-[var(--line)] text-sm">
            {patient.card_history.map((entry) => (
              <li key={entry.card_ref} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="space-y-0.5">
                  <div className="font-mono text-xs text-[var(--ink)]">{entry.card_ref}</div>
                  <div className="text-xs text-[var(--muted)]">
                    Issued {formatDateTime(entry.issued_at)} · {entry.issuer_facility}
                    {entry.revoked_at ? ` · Revoked ${formatDateTime(entry.revoked_at)}` : ""}
                  </div>
                </div>
                <Badge tone={entry.status === "REVOKED" ? "danger" : "verified"}>
                  {entry.status}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog
        open={revokeOpen}
        onClose={() => setRevokeOpen(false)}
        title="Report card lost and revoke?"
        description="The old card will stop working immediately at all facilities."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRevokeOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void handleRevoke()}>
              Revoke card now
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-[var(--ink)]">
          Revoking this card invalidates QR code{" "}
          <span className="font-mono text-sm">{patient.card_ref}</span>. The patient&apos;s Health ID (
          <span className="font-mono text-sm">{patient.patient_id}</span>) and authorized medical history stay intact, and you can issue a replacement card right away.
        </p>
      </Dialog>
    </section>
  );
}
