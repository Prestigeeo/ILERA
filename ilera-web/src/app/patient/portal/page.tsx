"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  Lock,
  LogOut,
  Pill,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  XCircle,
} from "lucide-react";
import {
  approveRequestAsPatient,
  denyRequestAsPatient,
  getMyPatientRecords,
  patientLogout,
  revokeGrantAsPatient,
} from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { formatRoleLabel } from "@/lib/auth/roles";
import { formatDateTime } from "@/lib/format/date";
import { IleraLogo } from "@/components/brand/IleraLogo";
import { HealthCard } from "@/components/card/HealthCard";
import { ResultTable } from "@/components/results/ResultTable";
import {
  Badge,
  Banner,
  Button,
  EmptyState,
  Skeleton,
  Tabs,
  type TabItem,
  useToast,
} from "@/components/ui";
import type { PatientPortalGrant } from "@/types/domain";

function statusTone(status: PatientPortalGrant["status"]): "verified" | "review" | "danger" | "neutral" {
  if (status === "APPROVED") return "verified";
  if (status === "PENDING") return "review";
  if (status === "DENIED" || status === "REVOKED") return "danger";
  return "neutral";
}

export default function PatientPortalPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState("requests");
  const [busyGrantId, setBusyGrantId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const recordsQuery = useQuery({
    queryKey: ["patient-portal-records"],
    queryFn: getMyPatientRecords,
    refetchInterval: 4000,
    retry: false,
  });

  useEffect(() => {
    if (recordsQuery.error && isApiError(recordsQuery.error) && recordsQuery.error.status === 401) {
      router.replace("/patient/login");
    }
  }, [recordsQuery.error, router]);

  const handleSignOut = async () => {
    try {
      await patientLogout();
    } catch {
      // Clear local cache regardless
    }
    queryClient.removeQueries({ queryKey: ["patient-portal-records"] });
    router.replace("/patient/login");
  };

  const handleApprove = async (grantId: string) => {
    setBusyGrantId(grantId);
    setActionError(null);
    try {
      await approveRequestAsPatient(grantId, 30);
      pushToast("Access approved for 30 minutes", "success");
      await queryClient.invalidateQueries({ queryKey: ["patient-portal-records"] });
    } catch (err) {
      setActionError(isApiError(err) ? err.message : "Could not approve access request.");
    } finally {
      setBusyGrantId(null);
    }
  };

  const handleDeny = async (grantId: string) => {
    setBusyGrantId(grantId);
    setActionError(null);
    try {
      await denyRequestAsPatient(grantId);
      pushToast("Access request denied", "info");
      await queryClient.invalidateQueries({ queryKey: ["patient-portal-records"] });
    } catch (err) {
      setActionError(isApiError(err) ? err.message : "Could not deny access request.");
    } finally {
      setBusyGrantId(null);
    }
  };

  const handleRevoke = async (grantId: string) => {
    setBusyGrantId(grantId);
    setActionError(null);
    try {
      await revokeGrantAsPatient(grantId);
      pushToast("Hospital access revoked immediately", "info");
      await queryClient.invalidateQueries({ queryKey: ["patient-portal-records"] });
    } catch (err) {
      setActionError(isApiError(err) ? err.message : "Could not revoke access.");
    } finally {
      setBusyGrantId(null);
    }
  };

  if (recordsQuery.isLoading) {
    return (
      <main className="mx-auto max-w-4xl space-y-4 p-6">
        <Skeleton className="h-12 w-48" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </main>
    );
  }

  if (!recordsQuery.data) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <p className="text-sm text-[var(--muted)]">Redirecting to Patient Portal sign in…</p>
      </main>
    );
  }

  const { patient, visits, results, access_requests } = recordsQuery.data;
  const pendingRequests = access_requests.filter((r) => r.status === "PENDING");
  const activeGrants = access_requests.filter((r) => r.status === "APPROVED");
  const pastGrants = access_requests.filter(
    (r) => r.status !== "PENDING" && r.status !== "APPROVED"
  );

  const tabs: TabItem[] = [
    {
      id: "requests",
      label: "Access requests",
      badge:
        pendingRequests.length > 0
          ? String(pendingRequests.length)
          : activeGrants.length > 0
            ? String(activeGrants.length)
            : undefined,
      content: (
        <div className="space-y-6">
          {/* Pending hospital requests with 6-digit approval code */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Pending requests ({pendingRequests.length})
            </h2>
            {pendingRequests.length === 0 ? (
              <EmptyState
                icon={<ShieldCheck className="h-5 w-5" />}
                title="No pending access requests"
                description="When a hospital requests access to your records, it will appear here with your private 6-digit approval code."
              />
            ) : (
              <ul className="space-y-4">
                {pendingRequests.map((req) => (
                  <li
                    key={req.grant_id}
                    className="space-y-4 rounded-[12px] border-2 border-[var(--primary)]/40 bg-[var(--surface)] p-5 shadow-[0_2px_8px_rgba(14,47,42,0.06)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-[var(--ink)]">
                            {req.facility_name}
                          </span>
                          <Badge tone="review">Pending approval</Badge>
                        </div>
                        <p className="text-sm text-[var(--muted)]">
                          {req.actor_name} ({formatRoleLabel(req.actor_role)}) ·{" "}
                          <strong className="text-[var(--ink)]">{req.purpose}</strong>
                        </p>
                        <p className="text-xs text-[var(--muted)]">
                          Scope:{" "}
                          {req.scope
                            .map((s) =>
                              s === "DIAGNOSTIC_RESULTS"
                                ? "Diagnostic lab results & visits"
                                : "Basic demographics"
                            )
                            .join(" + ")}
                        </p>
                      </div>
                    </div>

                    {req.approval_code && (
                      <div className="rounded-[10px] border border-[var(--line)] bg-[var(--chalk)] p-4 text-center">
                        <div className="text-xs font-semibold tracking-wider text-[var(--muted)] uppercase">
                          Your private 6-digit approval code
                        </div>
                        <div className="mt-1 font-mono text-3xl font-bold tracking-[0.25em] text-[var(--ink)]">
                          {req.approval_code}
                        </div>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          Share this code with the attending staff member, or tap Approve below.
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-3">
                      <Button
                        variant="primary"
                        loading={busyGrantId === req.grant_id}
                        disabled={busyGrantId !== null}
                        leftIcon={<CheckCircle2 className="h-4 w-4" />}
                        onClick={() => void handleApprove(req.grant_id)}
                      >
                        Approve for 30 minutes
                      </Button>
                      <Button
                        variant="danger"
                        disabled={busyGrantId !== null}
                        leftIcon={<XCircle className="h-4 w-4" />}
                        onClick={() => void handleDeny(req.grant_id)}
                      >
                        Deny
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Active hospital grants */}
          {activeGrants.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Active hospital access ({activeGrants.length})
              </h2>
              <ul className="space-y-3">
                {activeGrants.map((grant) => (
                  <li
                    key={grant.grant_id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4"
                  >
                    <div className="space-y-0.5 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--ink)]">
                          {grant.facility_name}
                        </span>
                        <Badge tone={grant.is_emergency ? "danger" : "verified"}>
                          {grant.is_emergency ? "Emergency access" : "Active"}
                        </Badge>
                      </div>
                      <p className="text-[var(--muted)]">
                        {grant.actor_name} ({formatRoleLabel(grant.actor_role)}) · {grant.purpose}
                      </p>
                      {grant.is_emergency && grant.emergency_reason && (
                        <p className="text-xs font-medium text-[var(--danger)]">
                          Emergency reason: {grant.emergency_reason}
                        </p>
                      )}
                      {grant.expires_at && (
                        <p className="text-xs text-[var(--muted)]">
                          Expires {formatDateTime(grant.expires_at)}
                        </p>
                      )}
                    </div>
                    <Button
                      variant="danger"
                      size="sm"
                      loading={busyGrantId === grant.grant_id}
                      leftIcon={<Lock className="h-4 w-4" />}
                      onClick={() => void handleRevoke(grant.grant_id)}
                    >
                      Revoke access
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Past access history */}
          {pastGrants.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold text-[var(--ink)]">Recent access log</h2>
              <div className="overflow-x-auto rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--chalk)] text-xs font-semibold text-[var(--muted)]">
                      <th className="px-4 py-2.5">Hospital</th>
                      <th className="px-4 py-2.5">Staff</th>
                      <th className="px-4 py-2.5">Purpose</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {pastGrants.map((g) => (
                      <tr key={g.grant_id}>
                        <td className="px-4 py-2.5 font-medium text-[var(--ink)]">{g.facility_name}</td>
                        <td className="px-4 py-2.5 text-[var(--ink)]">{g.actor_name}</td>
                        <td className="px-4 py-2.5 text-[var(--muted)]">
                          <div>{g.purpose}</div>
                          {g.is_emergency && g.emergency_reason && (
                            <div className="text-xs text-[var(--danger)]">
                              Emergency: {g.emergency_reason}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge tone={g.is_emergency ? "danger" : statusTone(g.status)}>
                            {g.is_emergency ? `EMERGENCY · ${g.status}` : g.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[var(--muted)]">
                          {formatDateTime(g.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      ),
    },
    {
      id: "visits",
      label: "My visits",
      badge: visits.length > 0 ? String(visits.length) : undefined,
      content:
        visits.length === 0 ? (
          <EmptyState
            icon={<Stethoscope className="h-5 w-5" />}
            title="No hospital visits recorded yet"
            description="Your visits, diagnoses, and prescriptions from connected hospitals will appear here."
          />
        ) : (
          <ol className="space-y-4">
            {visits.map((visit) => {
              const rxList = visit.prescriptions ?? [];
              return (
                <li
                  key={visit.encounter_id}
                  className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral" icon={<Building2 className="h-3.5 w-3.5" />}>
                        {visit.facility_name ?? visit.facility_id}
                      </Badge>
                      <span className="text-sm font-semibold text-[var(--ink)]">
                        {visit.visit_type} · {visit.department}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{formatDateTime(visit.created_at)}</span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2.5 text-sm">
                    <div>
                      <div className="text-xs font-medium text-[var(--muted)]">Reason for visit</div>
                      <p className="text-[15px] text-[var(--ink)]">{visit.presenting_complaint}</p>
                    </div>
                    {visit.diagnosis && (
                      <div>
                        <div className="text-xs font-medium text-[var(--muted)]">Diagnosis</div>
                        <p className="font-medium text-[var(--ink)]">{visit.diagnosis}</p>
                      </div>
                    )}
                    {rxList.length > 0 && (
                      <div>
                        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]">
                          <Pill className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                          <span>Prescribed medications</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {rxList.map((drug, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center rounded-full border border-[var(--primary)]/25 bg-[var(--primary-soft)] px-3 py-1 text-xs font-medium text-[var(--primary)]"
                            >
                              {drug}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {visit.clinical_notes && (
                      <div className="rounded-[8px] border border-[var(--line)] bg-[var(--chalk)] p-3">
                        <div className="text-xs font-medium text-[var(--muted)]">Notes</div>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-[var(--ink)]">
                          {visit.clinical_notes}
                        </p>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        ),
    },
    {
      id: "results",
      label: "My lab results",
      badge: results.length > 0 ? String(results.length) : undefined,
      content: <ResultTable results={results} />,
    },
    {
      id: "card",
      label: "My health card",
      content: patient.card_ref ? (
        <div className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-[var(--ink)]">Digital ILERA Health Card</h2>
            <Badge tone={patient.card_status === "REVOKED" ? "danger" : "verified"}>
              {patient.card_status}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-5 overflow-x-auto pb-2">
            <HealthCard
              side="front"
              patientName={patient.name}
              healthId={patient.patient_id}
              cardRef={patient.card_ref}
              issuerFacility={patient.issuer_facility ?? "OAUTHC"}
              issuedAt={patient.issued_at}
              cardStatus={patient.card_status}
              facePhotoData={patient.face_photo_data}
            />
            <HealthCard
              side="back"
              patientName={patient.name}
              healthId={patient.patient_id}
              cardRef={patient.card_ref}
              issuerFacility={patient.issuer_facility ?? "OAUTHC"}
              issuedAt={patient.issued_at}
              cardStatus={patient.card_status}
            />
          </div>
        </div>
      ) : (
        <EmptyState
          icon={<CreditCard className="h-5 w-5" />}
          title="No health card issued yet"
          description="Ask the registration desk at your hospital to issue your physical ILERA card."
        />
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--chalk)]">
      {/* Patient Portal Header — strictly separate from Staff/Admin workspace */}
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-sm shadow-[0_1px_2px_rgba(14,47,42,0.03)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <IleraLogo size="md" />
            <Badge tone="verified">Patient Portal</Badge>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="ghost"
              size="sm"
              loading={recordsQuery.isFetching}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void recordsQuery.refetch()}
            >
              Refresh
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<LogOut className="h-4 w-4" />}
              onClick={() => void handleSignOut()}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        {/* Patient Profile Card */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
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
              <h1 className="text-2xl font-semibold text-[var(--ink)]">{patient.name}</h1>
              <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--muted)]">
                <span>
                  Health ID:{" "}
                  <strong className="font-mono text-[var(--ink)]">{patient.patient_id}</strong>
                </span>
                <span>·</span>
                <span>DOB: {patient.dob}</span>
                {patient.phone && (
                  <>
                    <span>·</span>
                    <span>{patient.phone}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>

        {actionError && (
          <Banner tone="danger" onDismiss={() => setActionError(null)}>
            {actionError}
          </Banner>
        )}

        <Tabs
          ariaLabel="Patient portal sections"
          tabs={tabs}
          activeTab={activeTab}
          onChange={setActiveTab}
        />
      </main>
    </div>
  );
}
