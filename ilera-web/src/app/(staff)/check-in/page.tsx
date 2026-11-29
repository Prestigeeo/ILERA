"use client";

import React, { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { RoleGuard } from "@/lib/auth/guard";
import { lookupByCardRef, lookupByHealthId } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { ManualIdForm } from "@/components/scan/ManualIdForm";
import { Badge, Banner, Button, Skeleton } from "@/components/ui";
import type { MinimalPatientIdentity } from "@/types/domain";

const LazyQrScanner = dynamic(
  () => import("@/components/scan/QrScanner").then((m) => m.QrScanner),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
        <Skeleton className="h-44 w-full" />
      </div>
    ),
  }
);

function CheckInContent() {
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [identity, setIdentity] = useState<MinimalPatientIdentity | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [checkInStartedAt, setCheckInStartedAt] = useState<number | null>(null);

  const runLookup = async (fn: () => Promise<MinimalPatientIdentity>) => {
    setLoading(true);
    setLookupError(null);
    setIdentity(null);
    setCheckInStartedAt(Date.now());
    try {
      // Strictly resolves minimum identity only — NEVER prefetches clinical summary.
      const res = await fn();
      setIdentity(res);
    } catch (err) {
      if (isApiError(err) && err.status === 404) {
        setLookupError("Card not recognised. Try manual ID entry.");
      } else if (isApiError(err)) {
        setLookupError(err.message);
      } else {
        setLookupError("Could not look up that card. Try manual ID entry.");
      }
    } finally {
      setLoading(false);
    }
  };

  const focusManual = () => {
    manualInputRef.current?.focus();
  };

  return (
    <div className="max-w-4xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-[var(--ink)]">Patient check-in</h1>
        <p className="text-[15px] text-[var(--muted)]">
          Scan the patient&apos;s ILERA card or enter their Health ID. Scanning identifies the patient only; record access always requires patient approval.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <LazyQrScanner
          disabled={loading}
          onScan={(cardRef) => void runLookup(() => lookupByCardRef(cardRef))}
          onFallbackToManual={focusManual}
        />

        <ManualIdForm
          inputRef={manualInputRef}
          loading={loading}
          onLookup={(healthId) => void runLookup(() => lookupByHealthId(healthId))}
        />
      </div>

      {lookupError && (
        <Banner tone="danger" title="Card not recognised">
          {lookupError}
        </Banner>
      )}

      {identity && identity.card_status === "REVOKED" && (
        <section aria-live="assertive" className="space-y-4">
          <Banner tone="danger" title="Card revoked">
            This card has been revoked and cannot be used. Ask the patient for a replacement card or use manual ID check.
          </Banner>
          <div>
            <Button variant="secondary" onClick={focusManual}>
              Verify identity manually
            </Button>
          </div>
        </section>
      )}

      {identity && identity.card_status !== "REVOKED" && (
        <section
          aria-labelledby="identity-result-heading"
          aria-live="polite"
          className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6"
        >
          <Banner tone="info" title="Identity found">
            Identity found. Record access still needs the patient&apos;s approval.
          </Banner>

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 id="identity-result-heading" className="text-xl font-semibold text-[var(--ink)]">
                {identity.name}
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--muted)]">
                <span>
                  Health ID:{" "}
                  <strong className="font-mono text-[var(--ink)]">{identity.patient_id}</strong>
                </span>
                <span>·</span>
                <span>Age band: {identity.age_band}</span>
              </div>
              <p className="text-xs text-[var(--muted)]">Issued by {identity.issuer_facility}</p>
            </div>

            <Badge tone="verified">Active card</Badge>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-[var(--line)] pt-4">
            <Link
              href={`/patients/${encodeURIComponent(identity.patient_id)}${
                checkInStartedAt ? `?checkinStart=${checkInStartedAt}` : ""
              }`}
            >
              <Button variant="primary" leftIcon={<ShieldCheck className="h-4 w-4" />}>
                Request access
              </Button>
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export default function CheckInPage() {
  return (
    <RoleGuard capability="SCAN_AND_ENCOUNTER">
      <CheckInContent />
    </RoleGuard>
  );
}
