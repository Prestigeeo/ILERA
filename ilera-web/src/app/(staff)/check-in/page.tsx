"use client";

import React, { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Search, ShieldCheck } from "lucide-react";
import { RoleGuard } from "@/lib/auth/guard";
import { useAuth } from "@/lib/auth/session";
import {
  lookupByCardRef,
  lookupByHealthId,
  searchEmergencyPatients,
} from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { ManualIdForm } from "@/components/scan/ManualIdForm";
import { Badge, Banner, Button, Dialog, Input, Skeleton } from "@/components/ui";
import type { EmergencySearchCandidate, MinimalPatientIdentity } from "@/types/domain";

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
  const { staff } = useAuth();
  const router = useRouter();
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [identity, setIdentity] = useState<MinimalPatientIdentity | null>(null);
  const [lookupError, setLookupError] = useState<{ title: string; message: string } | null>(null);
  const [checkInStartedAt, setCheckInStartedAt] = useState<number | null>(null);

  // Subtle Clinician-only Emergency Lookup dialog state
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [emergencyQuery, setEmergencyQuery] = useState("");
  const [emergencyDob, setEmergencyDob] = useState("");
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [emergencyError, setEmergencyError] = useState<string | null>(null);
  const [emergencyResults, setEmergencyResults] = useState<EmergencySearchCandidate[] | null>(null);

  const handleEmergencySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emergencyQuery.trim().length < 2) {
      setEmergencyError("Enter at least 2 characters of the patient's name or phone number.");
      return;
    }
    setEmergencyBusy(true);
    setEmergencyError(null);
    try {
      const matches = await searchEmergencyPatients({
        q: emergencyQuery.trim(),
        dob: emergencyDob || undefined,
      });
      setEmergencyResults(matches);
    } catch (err) {
      setEmergencyError(isApiError(err) ? err.message : "Emergency lookup failed.");
    } finally {
      setEmergencyBusy(false);
    }
  };

  const runLookup = async (
    source: "card" | "manual",
    fn: () => Promise<MinimalPatientIdentity>
  ) => {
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
        setLookupError(
          source === "manual"
            ? {
                title: "Patient not found",
                message:
                  "No patient matches that Health ID. Double-check the ID for typos, or enroll the patient if they are new.",
              }
            : {
                title: "Card not recognised",
                message: "Card not recognised. Try manual ID entry.",
              }
        );
      } else if (isApiError(err)) {
        setLookupError({
          title: err.code === "CARD_REVOKED" ? "Card revoked" : "Lookup failed",
          message: err.message,
        });
      } else {
        setLookupError(
          source === "manual"
            ? {
                title: "Lookup failed",
                message: "Could not look up that Health ID. Check your connection and try again.",
              }
            : {
                title: "Card lookup failed",
                message: "Could not look up that card. Try manual ID entry.",
              }
        );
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
      <header>
        <h1 className="text-2xl font-semibold text-[var(--ink)]">Patient check-in</h1>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <LazyQrScanner
          disabled={loading}
          onScan={(cardRef) => void runLookup("card", () => lookupByCardRef(cardRef))}
          onFallbackToManual={focusManual}
        />

        <ManualIdForm
          inputRef={manualInputRef}
          loading={loading}
          onLookup={(healthId) => void runLookup("manual", () => lookupByHealthId(healthId))}
        />
      </div>

      {lookupError && (
        <Banner
          tone="danger"
          title={lookupError.title}
          onDismiss={() => setLookupError(null)}
        >
          {lookupError.message}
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

      {/* Subtle Clinician-only emergency lookup trigger — does not overshadow normal check-in */}
      {staff?.role === "CLINICIAN" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4 text-sm text-[var(--muted)]">
          <span>Emergency patient without card or Health ID?</span>
          <button
            type="button"
            onClick={() => {
              setEmergencyError(null);
              setEmergencyOpen(true);
            }}
            className="inline-flex items-center gap-1.5 font-medium text-[var(--danger)] hover:underline cursor-pointer"
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Emergency lookup</span>
          </button>
        </div>
      )}

      <Dialog
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        title="Emergency patient lookup"
        description="Search by name or phone number when an emergency patient has no card or Health ID. All searches are audited."
        footer={
          <Button variant="secondary" onClick={() => setEmergencyOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="space-y-4">
          {emergencyError && (
            <Banner tone="danger" onDismiss={() => setEmergencyError(null)}>
              {emergencyError}
            </Banner>
          )}

          <form onSubmit={handleEmergencySearch} className="space-y-3" noValidate>
            <Input
              label="Patient name or phone number"
              required
              autoComplete="off"
              value={emergencyQuery}
              onChange={(e) => setEmergencyQuery(e.target.value)}
              placeholder="e.g. Amara Okafor or 5678"
            />
            <Input
              label="Date of birth (optional)"
              type="date"
              value={emergencyDob}
              onChange={(e) => setEmergencyDob(e.target.value)}
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={emergencyBusy}
              leftIcon={<Search className="h-4 w-4" />}
            >
              Search patients
            </Button>
          </form>

          {emergencyResults && emergencyResults.length === 0 && (
            <p className="text-sm text-[var(--muted)]">No matching patients found.</p>
          )}

          {emergencyResults && emergencyResults.length > 0 && (
            <ul className="divide-y divide-[var(--line)] rounded-[8px] border border-[var(--line)]">
              {emergencyResults.map((cand) => (
                <li
                  key={cand.patient_id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                >
                  <div className="flex items-center gap-3">
                    {cand.face_photo_data && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={cand.face_photo_data}
                        alt={cand.name}
                        className="h-10 w-10 rounded-full border border-[var(--line)] object-cover"
                      />
                    )}
                    <div>
                      <div className="font-semibold text-[var(--ink)]">{cand.name}</div>
                      <div className="text-xs text-[var(--muted)]">
                        {cand.age_band} · <span className="font-mono">{cand.masked_id}</span> ·{" "}
                        {cand.issuer_facility}
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEmergencyOpen(false);
                      router.push(`/patients/${encodeURIComponent(cand.patient_id)}`);
                    }}
                  >
                    Open patient
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Dialog>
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
