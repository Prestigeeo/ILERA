"use client";

import { DecisionReview } from "@/components/decision/DecisionReview";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CheckCircle2, Copy, Lock, Printer } from "lucide-react";
import { useAuth } from "@/lib/auth/session";
import { RoleGuard } from "@/lib/auth/guard";
import { getDefaultRouteForRole, hasCapability } from "@/lib/auth/roles";
import { getActiveGrant, getPatient, getPatientSummary } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { GrantTimer } from "@/components/access/GrantTimer";
import { AccessRequestPanel } from "@/components/access/AccessRequestPanel";
import { CardLifecyclePanel } from "@/components/card/CardLifecyclePanel";
import { EncounterForm } from "@/components/encounters/EncounterForm";
import { VisitsTimeline } from "@/components/visits/VisitsTimeline";
import { ResultEntryForm } from "@/components/results/ResultEntryForm";
import { ResultTable } from "@/components/results/ResultTable";
import {
  DocumentExtractionPanel,
  GroundedSummaryPanel,
} from "@/components/results/GroundedSummaryPanel";
import { MatchPanel } from "@/components/matching/MatchPanel";
import { Badge, Banner, Button, EmptyState, Skeleton, Tabs, type TabItem } from "@/components/ui";
import type { AccessGrant } from "@/types/domain";

function PatientHubInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const patientId = decodeURIComponent(params.id ?? "");
  const checkInStartParam = searchParams.get("checkinStart");
  const checkInStartedAt = checkInStartParam ? Number(checkInStartParam) : null;

  const { staff } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [activeGrant, setActiveGrant] = useState<AccessGrant | null>(null);
  const [endedNotice, setEndedNotice] = useState<"EXPIRED" | "REVOKED" | null>(null);
  const [copiedHealthId, setCopiedHealthId] = useState(false);

  const canManageCards = hasCapability(staff?.role, "ENROLL_AND_CARD");
  const canCreateEncounter = hasCapability(staff?.role, "SCAN_AND_ENCOUNTER");
  const canViewClinical = hasCapability(staff?.role, "CLINICAL_HISTORY_AND_MATCH");
  const canSubmitResults = hasCapability(staff?.role, "SUBMIT_RESULTS");
  const canRequestAccess = hasCapability(staff?.role, "REQUEST_ACCESS");

  const patientQuery = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => getPatient(patientId),
    enabled: Boolean(patientId && staff),
  });

  // Grants belong to this staff member, not everyone at the facility.
  const grantQuery = useQuery({
    queryKey: ["active-grant", patientId, staff?.facility_id, staff?.staff_id],
    queryFn: () => getActiveGrant(patientId),
    enabled: Boolean(patientId && staff && canRequestAccess),
  });

  useEffect(() => {
    if (grantQuery.data && grantQuery.data.status === "APPROVED") {
      setActiveGrant(grantQuery.data);
      setEndedNotice(null);
    }
  }, [grantQuery.data]);

  const purgeClinicalCacheAndLock = useCallback(
    (reason: "EXPIRED" | "REVOKED") => {
      setActiveGrant(null);
      setEndedNotice(reason);
      // Immediately clear clinical data from React Query memory cache
      queryClient.removeQueries({ queryKey: ["patient-summary", patientId] });
      queryClient.removeQueries({ queryKey: ["patient", patientId] });
      queryClient.removeQueries({ queryKey: ["active-grant", patientId] });
    },
    [patientId, queryClient]
  );

  const effectiveGrant =
    activeGrant ?? (grantQuery.data?.status === "APPROVED" ? grantQuery.data : null);
  const hasValidGrant = Boolean(effectiveGrant && effectiveGrant.status === "APPROVED");
  const hasDemographicsScope = Boolean(
    hasValidGrant && effectiveGrant?.scope.includes("DEMOGRAPHICS")
  );
  const hasClinicalScope = Boolean(
    hasValidGrant && effectiveGrant?.scope.includes("DIAGNOSTIC_RESULTS")
  );

  // Strictly fetch clinical summary ONLY when a valid approved grant exists
  const summaryQuery = useQuery({
    queryKey: ["patient-summary", patientId, effectiveGrant?.grant_id],
    queryFn: () => getPatientSummary(patientId),
    enabled: Boolean(
      patientId &&
        staff &&
        hasValidGrant &&
        ((canViewClinical && hasClinicalScope) ||
          (canSubmitResults && hasClinicalScope) ||
          (canCreateEncounter && hasDemographicsScope))
    ),
  });

  // Treat any 403 from summary endpoint as access ended & purge cache
  useEffect(() => {
    if (summaryQuery.error && isApiError(summaryQuery.error) && summaryQuery.error.status === 403) {
      purgeClinicalCacheAndLock("EXPIRED");
    }
  }, [summaryQuery.error, purgeClinicalCacheAndLock]);

  if (!staff) return null;

  if (patientQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  const backHref = getDefaultRouteForRole(staff.role);
  const backLabel = staff.role === "LAB_PERSONNEL" ? "patient hub" : "check-in";

  if (patientQuery.error || !patientQuery.data) {
    if (canRequestAccess && isApiError(patientQuery.error) && patientQuery.error.status === 403) {
      return (
        <div className="space-y-4">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to {backLabel}</span>
          </Link>
          <AccessRequestPanel
            patientId={patientId}
            staff={staff}
            endedNotice={endedNotice}
            onApproved={(grant) => {
              setActiveGrant(grant);
              setEndedNotice(null);
              if (canViewClinical) setActiveTab("visits");
              else if (canSubmitResults) setActiveTab("lab-entry");
              void queryClient.invalidateQueries({ queryKey: ["patient", patientId] });
              void queryClient.invalidateQueries({ queryKey: ["active-grant", patientId] });
            }}
          />
        </div>
      );
    }
    return (
      <div className="space-y-4">
        <Banner
          tone="danger"
          title="Patient record not found"
          action={
            <Link href={backHref}>
              <Button variant="secondary" size="sm">
                Back to {backLabel}
              </Button>
            </Link>
          }
        >
          We could not find a patient with Health ID <strong className="font-mono">{patientId}</strong>. Check the ID and try again.
        </Banner>
      </div>
    );
  }

  const patient = patientQuery.data;

  const handleCopyHealthId = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(patient.patient_id);
    setCopiedHealthId(true);
    window.setTimeout(() => setCopiedHealthId(false), 2000);
  };

  const tabs: TabItem[] = [];

  // Clinician primary tabs: Visits & Lab results first when approved
  if (canViewClinical) {
    tabs.push({
      id: "visits",
      label: "Visits",
      badge:
        hasClinicalScope && summaryQuery.data?.visits
          ? String(summaryQuery.data.visits.length)
          : undefined,
      content: hasClinicalScope ? (
        summaryQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : summaryQuery.data ? (
          <VisitsTimeline
            visits={summaryQuery.data.visits ?? []}
            currentFacilityId={staff.facility_id}
            onUpdated={() => {
              void queryClient.invalidateQueries({ queryKey: ["patient-summary", patientId] });
              void queryClient.invalidateQueries({ queryKey: ["patient-encounters", patientId] });
            }}
          />
        ) : (
          <Banner tone="danger">
            Could not load patient visit history. Request access again if your grant ended.
          </Banner>
        )
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Visit history is locked"
          description="Obtain an approved Diagnostic results grant in the Access tab to view visits and prescriptions."
        />
      ),
    });

    tabs.push({
      id: "history",
      label: "Lab results",
      badge:
        hasClinicalScope && summaryQuery.data
          ? String(summaryQuery.data.results.length)
          : undefined,
      content: hasClinicalScope ? (
        summaryQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-1/3" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : summaryQuery.data ? (
          <div className="space-y-8">
            <ResultTable results={summaryQuery.data.results} />
            <GroundedSummaryPanel
              items={summaryQuery.data.summary_items}
              missingInformation={summaryQuery.data.missing_information}
              conflictingInformation={summaryQuery.data.conflicting_information}
            />
          </div>
        ) : (
          <Banner tone="danger">
            Could not load laboratory results. Request access again if your grant ended.
          </Banner>
        )
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Lab results are locked"
          description="Obtain an approved Diagnostic results grant in the Access tab to view lab reports."
        />
      ),
    });

    tabs.push({
      id: "order-match",
      label: "Request test",
      content: hasClinicalScope ? (
        <div className="space-y-5">
          <MatchPanel patientId={patient.patient_id} />
          {process.env.NEXT_PUBLIC_USE_MOCKS !== "true" && <DecisionReview />}
        </div>
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Test ordering is locked"
          description="Obtain an approved Diagnostic results grant in the Access tab before requesting tests."
        />
      ),
    });

    if (process.env.NEXT_PUBLIC_USE_MOCKS === "true") {
      tabs.push({
        id: "upload-report",
        label: "Upload report",
        content: hasClinicalScope ? (
          <DocumentExtractionPanel patientId={patient.patient_id} />
        ) : (
          <EmptyState
            icon={<Lock className="h-5 w-5" />}
            title="Approval required"
            description="Obtain an approved patient grant before uploading laboratory reports."
          />
        ),
      });
    }
  }

  // New visit tab (Registration clerk & Clinician)
  if (canCreateEncounter) {
    tabs.push({
      id: "encounter",
      label: "New visit",
      content: hasDemographicsScope ? (
        summaryQuery.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <EncounterForm
            patientId={patient.patient_id}
            demographics={
              summaryQuery.data?.demographics ?? {
                name: patient.name,
                dob: patient.dob,
                sex: patient.sex,
                phone: patient.phone,
                address: patient.address,
              }
            }
            checkInStartedAt={checkInStartedAt}
            showClinicalFields={staff.role === "CLINICIAN"}
          />
        )
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Patient approval required"
          description="Obtain an approved Demographics grant in the Access tab before logging a visit."
        />
      ),
    });
  }

  // Lab personnel result entry tab — strictly isolated from clinical history & card controls
  if (canSubmitResults) {
    tabs.push({
      id: "lab-entry",
      label: "Upload lab result",
      content: hasValidGrant ? (
        <div className="space-y-6">
          <ResultEntryForm
            patientId={patient.patient_id}
            staff={staff}
            onResultSaved={() => {
              void queryClient.invalidateQueries({ queryKey: ["patient-summary", patientId] });
            }}
          />
          {process.env.NEXT_PUBLIC_USE_MOCKS === "true" && (
            <DocumentExtractionPanel patientId={patient.patient_id} />
          )}
        </div>
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Patient approval required"
          description="Obtain an approved Result entry grant before uploading laboratory results."
        />
      ),
    });
  }

  // Access & card tab
  const accessTab: TabItem = {
    id: "overview",
    label: canManageCards ? "Access & card" : "Access",
    content: (
      <div className="space-y-6">
        {canRequestAccess && !hasValidGrant && (
          <AccessRequestPanel
            patientId={patient.patient_id}
            staff={staff}
            endedNotice={endedNotice}
            onApproved={(grant) => {
              setActiveGrant(grant);
              setEndedNotice(null);
              if (canViewClinical) setActiveTab("visits");
              else if (canSubmitResults) setActiveTab("lab-entry");
            }}
          />
        )}

        {hasValidGrant && effectiveGrant && !canManageCards && (
          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--verified)]" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--ink)]">
                  Patient access approved
                </h2>
                <p className="text-sm text-[var(--muted)]">
                  {effectiveGrant.purpose} (
                  {effectiveGrant.scope
                    .map((s) => (s === "DIAGNOSTIC_RESULTS" ? "Diagnostic results" : "Demographics"))
                    .join(", ")}
                  )
                </p>
              </div>
            </div>
          </section>
        )}

        {canManageCards && (
          <CardLifecyclePanel
            patient={patient}
            canManageCards={canManageCards}
            onCardUpdated={() => {
              void queryClient.invalidateQueries({ queryKey: ["patient", patientId] });
            }}
          />
        )}
      </div>
    ),
  };

  // Put Access tab first when no grant is active or for Registration Clerk; otherwise put it last so Clinician/Lab land straight on their working tab!
  if (!hasValidGrant || canManageCards) {
    tabs.unshift(accessTab);
  } else {
    tabs.push(accessTab);
  }

  const defaultTabId =
    !hasValidGrant || canManageCards
      ? "overview"
      : canViewClinical
        ? "visits"
        : canSubmitResults
          ? "lab-entry"
          : "overview";

  const resolvedActiveTab =
    activeTab && tabs.some((t) => t.id === activeTab) ? activeTab : defaultTabId;
  const demoInfo = summaryQuery.data?.demographics ?? {
    name: patient.name,
    dob: patient.dob,
    sex: patient.sex,
    phone: patient.phone,
    address: patient.address,
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex items-center">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to {staff.role === "LAB_PERSONNEL" ? "patient hub" : "check-in"}</span>
        </Link>
      </div>

      <header className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {patient.face_photo_data && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={patient.face_photo_data}
                alt={`${patient.name} portrait`}
                className="h-14 w-14 shrink-0 rounded-full border border-[var(--line)] object-cover"
              />
            )}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-semibold text-[var(--ink)]">{patient.name}</h1>
                <Badge tone={patient.card_status === "REVOKED" ? "danger" : "verified"}>
                  {patient.card_status === "REVOKED" ? "Card revoked" : "Active patient"}
                </Badge>
                {patient.biometric_hash && (
                  <Badge tone="verified">
                    Biometric ({patient.biometric_finger ?? "Enrolled"})
                  </Badge>
                )}
              </div>
              <p className="text-sm text-[var(--muted)]">
                Health ID: <strong className="font-mono text-[var(--ink)]">{patient.patient_id}</strong>
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={copiedHealthId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              onClick={() => void handleCopyHealthId()}
            >
              {copiedHealthId ? "Copied" : "Copy ID"}
            </Button>
            {canViewClinical && hasClinicalScope && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Printer className="h-3.5 w-3.5" />}
                onClick={() => window.print()}
              >
                Print summary
              </Button>
            )}
          </div>
        </div>

        {/* Patient demographics strip */}
        {hasDemographicsScope && (
          <dl className="grid gap-3 border-t border-[var(--line)] pt-3.5 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-[var(--muted)]">Date of birth</dt>
              <dd className="font-medium text-[var(--ink)]">{demoInfo.dob}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Sex</dt>
              <dd className="font-medium text-[var(--ink)]">{demoInfo.sex ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Phone</dt>
              <dd className="font-medium text-[var(--ink)]">{demoInfo.phone ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Address</dt>
              <dd className="truncate font-medium text-[var(--ink)]">{demoInfo.address ?? "—"}</dd>
            </div>
          </dl>
        )}
      </header>

      {hasValidGrant && effectiveGrant && (
        <GrantTimer grant={effectiveGrant} onExpiredOrRevoked={purgeClinicalCacheAndLock} />
      )}

      <Tabs
        ariaLabel="Patient workspace sections"
        tabs={tabs}
        activeTab={resolvedActiveTab}
        onChange={setActiveTab}
      />
    </div>
  );
}

export default function PatientHubPage() {
  return (
    <RoleGuard capability="REQUEST_ACCESS">
      <Suspense
        fallback={
          <div className="space-y-4">
            <Skeleton className="h-10 w-1/3" />
            <Skeleton className="h-48 w-full" />
          </div>
        }
      >
        <PatientHubInner />
      </Suspense>
    </RoleGuard>
  );
}
