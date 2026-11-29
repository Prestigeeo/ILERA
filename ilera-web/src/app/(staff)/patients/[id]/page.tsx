"use client";

import { DecisionReview } from "@/components/decision/DecisionReview";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { useAuth } from "@/lib/auth/session";
import { hasCapability } from "@/lib/auth/roles";
import { getActiveGrant, getPatient, getPatientSummary } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { GrantTimer } from "@/components/access/GrantTimer";
import { AccessRequestPanel } from "@/components/access/AccessRequestPanel";
import { CardLifecyclePanel } from "@/components/card/CardLifecyclePanel";
import { EncounterForm } from "@/components/encounters/EncounterForm";
import { ResultEntryForm } from "@/components/results/ResultEntryForm";
import { ResultTable } from "@/components/results/ResultTable";
import {
  DocumentExtractionPanel,
  GroundedSummaryPanel,
} from "@/components/results/GroundedSummaryPanel";
import { MatchPanel } from "@/components/matching/MatchPanel";
import { Badge, Banner, EmptyState, Skeleton, Tabs, type TabItem } from "@/components/ui";
import type { AccessGrant } from "@/types/domain";

function PatientHubInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const patientId = decodeURIComponent(params.id ?? "");
  const checkInStartParam = searchParams.get("checkinStart");
  const checkInStartedAt = checkInStartParam ? Number(checkInStartParam) : null;

  const { staff } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState("overview");
  const [activeGrant, setActiveGrant] = useState<AccessGrant | null>(null);
  const [endedNotice, setEndedNotice] = useState<"EXPIRED" | "REVOKED" | null>(null);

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

  const hasValidGrant = Boolean(activeGrant && activeGrant.status === "APPROVED");
  const hasDemographicsScope = Boolean(
    hasValidGrant && activeGrant?.scope.includes("DEMOGRAPHICS")
  );
  const hasClinicalScope = Boolean(
    hasValidGrant && activeGrant?.scope.includes("DIAGNOSTIC_RESULTS")
  );

  // Strictly fetch clinical summary ONLY when a valid approved grant exists
  const summaryQuery = useQuery({
    queryKey: ["patient-summary", patientId, activeGrant?.grant_id],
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

  if (patientQuery.error || !patientQuery.data) {
    if (canRequestAccess && isApiError(patientQuery.error) && patientQuery.error.status === 403) {
      return (
        <AccessRequestPanel
          patientId={patientId}
          staff={staff}
          endedNotice={endedNotice}
          onApproved={(grant) => {
            setActiveGrant(grant);
            setEndedNotice(null);
            void queryClient.invalidateQueries({ queryKey: ["patient", patientId] });
            void queryClient.invalidateQueries({ queryKey: ["active-grant", patientId] });
          }}
        />
      );
    }
    return (
      <Banner tone="danger" title="Patient record not found">
        We could not find that patient record. Check the Health ID and try again.
      </Banner>
    );
  }

  const patient = patientQuery.data;

  const tabs: TabItem[] = [
    {
      id: "overview",
      label: "Access & card",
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
              }}
            />
          )}

          <CardLifecyclePanel
            patient={patient}
            canManageCards={canManageCards}
            onCardUpdated={() => {
              void queryClient.invalidateQueries({ queryKey: ["patient", patientId] });
            }}
          />
        </div>
      ),
    },
  ];

  // Registration clerk (and clinician) encounter tab
  if (canCreateEncounter) {
    tabs.push({
      id: "encounter",
      label: "Encounter",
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
          />
        )
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Patient approval required for demographics"
          description="Request and obtain an approved Demographics grant in the Access & card tab before creating an encounter."
        />
      ),
    });
  }

  // Lab personnel result entry tab
  if (canSubmitResults) {
    tabs.push({
      id: "lab-entry",
      label: "Enter lab result",
      content: hasValidGrant ? (
        <div className="space-y-6">
          <ResultEntryForm
            patientId={patient.patient_id}
            staff={staff}
            onResultSaved={() => {
              void queryClient.invalidateQueries({ queryKey: ["patient-summary", patientId] });
            }}
          />
          {summaryQuery.data && <ResultTable results={summaryQuery.data.results} />}
          <DocumentExtractionPanel patientId={patient.patient_id} />
        </div>
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Patient approval required for result entry"
          description="Obtain an approved Result entry grant before saving laboratory records to this patient."
        />
      ),
    });
  }

  // Clinician ONLY tabs — strictly ABSENT for registration clerk & other roles
  if (canViewClinical) {
    tabs.push({
      id: "history",
      label: "History",
      badge: hasClinicalScope && summaryQuery.data ? String(summaryQuery.data.results.length) : undefined,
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
            Could not load authorized clinical history. Request access again if your grant ended.
          </Banner>
        )
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Clinical history is locked"
          description="Request and obtain an approved Diagnostic results grant from the patient before viewing clinical history."
        />
      ),
    });

    tabs.push({
      id: "order-match",
      label: "Order & match",
      content: hasClinicalScope ? (
        <div className="space-y-5"><MatchPanel patientId={patient.patient_id} />{process.env.NEXT_PUBLIC_USE_MOCKS !== "true" && <DecisionReview />}</div>
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Diagnostic matching is locked"
          description="Obtain an approved Diagnostic results grant from the patient before checking authorized history."
        />
      ),
    });

    tabs.push({
      id: "upload-report",
      label: "Upload report (P1)",
      content: process.env.NEXT_PUBLIC_USE_MOCKS !== "true" ? (
        <Banner tone="info">Document extraction is planned for step 8. Enter verified synthetic results through the lab workflow.</Banner>
      ) : hasClinicalScope ? (
        <DocumentExtractionPanel patientId={patient.patient_id} />
      ) : (
        <EmptyState
          icon={<Lock className="h-5 w-5" />}
          title="Approval required"
          description="Obtain an approved patient grant before uploading synthetic reports."
        />
      ),
    });
  }

  const resolvedActiveTab = tabs.some((t) => t.id === activeTab) ? activeTab : "overview";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold text-[var(--ink)]">{patient.name}</h1>
            <Badge tone={patient.card_status === "REVOKED" ? "danger" : "verified"}>
              {patient.card_status === "REVOKED" ? "Card revoked" : "Active patient"}
            </Badge>
          </div>
          <p className="text-sm text-[var(--muted)]">
            Health ID: <strong className="font-mono text-[var(--ink)]">{patient.patient_id}</strong>
          </p>
        </div>
      </header>

      {hasValidGrant && activeGrant && (
        <GrantTimer grant={activeGrant} onExpiredOrRevoked={purgeClinicalCacheAndLock} />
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
  );
}
