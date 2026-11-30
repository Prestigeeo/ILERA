"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, RefreshCw } from "lucide-react";
import { RoleGuard } from "@/lib/auth/guard";
import { getAuditPage } from "@/lib/api/endpoints";
import { formatRoleLabel } from "@/lib/auth/roles";
import { formatDateTime } from "@/lib/format/date";
import { Badge, Banner, Button, EmptyState, Input, Select, Skeleton } from "@/components/ui";

const ACTION_OPTIONS = [
  { value: "", label: "All actions" },
  { value: "PATIENT_ENROLLED", label: "Patient enrolled" },
  { value: "CARD_ISSUED", label: "Card issued" },
  { value: "CARD_SCANNED", label: "Card scanned" },
  { value: "CARD_REVOKED", label: "Card revoked" },
  { value: "CARD_REISSUED", label: "Card reissued" },
  { value: "ACCESS_REQUESTED", label: "Access requested" },
  { value: "ACCESS_APPROVED", label: "Access approved" },
  { value: "ACCESS_DENIED", label: "Access denied" },
  { value: "ACCESS_REVOKED", label: "Access revoked" },
  { value: "ENCOUNTER_CREATED", label: "Encounter created" },
  { value: "RESULT_SUBMITTED", label: "Result submitted" },
  { value: "CLINICAL_HISTORY_VIEWED", label: "History viewed" },
  { value: "DIAGNOSTIC_MATCH_CHECKED", label: "Match checked" },
  { value: "DECISION_", label: "Clinician decisions" },
  { value: "EMERGENCY_ACCESS", label: "Emergency access" },
];

const ACTION_LABELS: Record<string, string> = {
  PATIENT_ENROLLED: "Patient enrolled",
  DUPLICATE_REVIEW_OVERRIDE: "Duplicate review override",
  PATIENT_IDENTITY_RESOLVED: "Card / ID lookup",
  PATIENT_DEMOGRAPHICS_READ: "Demographics viewed",
  CARD_ISSUED: "Card issued",
  CARD_SCANNED: "Card scanned",
  CARD_REVOKED: "Card revoked",
  CARD_REISSUED: "Card reissued",
  ACCESS_REQUESTED: "Access requested",
  ACCESS_REQUEST_CREATED_SIMULATED: "Access requested",
  ACCESS_REQUEST_SUPERSEDED: "Access request superseded",
  ACCESS_APPROVED: "Access approved",
  ACCESS_APPROVED_SIMULATED: "Access approved",
  ACCESS_DENIED: "Access denied",
  ACCESS_DENIED_SIMULATED: "Access denied",
  ACCESS_REVOKED: "Access revoked",
  ACCESS_REVOKED_SIMULATED: "Access revoked",
  ACCESS_OTP_REJECTED: "Approval code rejected",
  ACCESS_OTP_LOCKED: "Approval code locked",
  ENCOUNTER_CREATED: "Encounter created",
  RESULT_SUBMITTED: "Lab result recorded",
  DIAGNOSTIC_RESULT_RECORDED: "Lab result recorded",
  DIAGNOSTIC_RESULT_READ: "Lab result viewed",
  CLINICAL_HISTORY_VIEWED: "Clinical history viewed",
  CLINICAL_HISTORY_READ: "Clinical history viewed",
  DEMOGRAPHIC_SUMMARY_READ: "Demographics summary viewed",
  TEST_ORDER_PROPOSED: "Diagnostic order proposed",
  DIAGNOSTIC_MATCH_CHECKED: "Duplicate match checked",
  HISTORICAL_MATCH_REQUESTED: "Duplicate match checked",
  CLINICIAN_DECISION_RECORDED: "Clinical decision recorded",
  CLINICIAN_DECISION_CORRECTED: "Clinical decision corrected",
  CLINICIAN_DECISION_REVERSED: "Clinical decision reversed",
  FACILITY_IMPACT_READ: "Operations dashboard viewed",
  FACILITY_AUDIT_READ: "Audit trail viewed",
  EMERGENCY_ACCESS_GRANTED: "Emergency access used",
  EMERGENCY_PATIENT_SEARCH: "Emergency patient lookup",
  STAFF_LOGIN: "Staff signed in",
  STAFF_LOGOUT: "Staff signed out",
};

function formatAuditAction(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action]!;
  return action
    .replace(/_SIMULATED$/, "")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

function getAuditBadgeTone(action: string): "verified" | "danger" | "review" | "neutral" {
  if (
    action.includes("EMERGENCY") ||
    action.includes("DENIED") ||
    action.includes("REVOKED") ||
    action.includes("LOCKED") ||
    action.includes("REJECTED")
  ) {
    return "danger";
  }
  if (action.includes("OVERRIDE") || action.includes("CORRECTED") || action.includes("REVERSED")) {
    return "review";
  }
  if (action.includes("APPROVED") || action.includes("ENROLLED") || action.includes("RECORDED") || action.includes("ISSUED")) {
    return "verified";
  }
  return "neutral";
}

function AuditTrailContent() {
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cursor, setCursor] = useState("");

  const auditQuery = useQuery({
    queryKey: ["audit", action, actor, from, to, cursor],
    queryFn: () => getAuditPage({ action, actor, from, to, cursor }),
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wider text-[var(--primary)] uppercase">
            Facility Administration
          </p>
          <h1 className="text-2xl font-semibold text-[var(--ink)]">Audit trail</h1>
        </div>

        <Button
          variant="secondary"
          size="sm"
          loading={auditQuery.isFetching}
          leftIcon={<RefreshCw className="h-4 w-4" />}
          onClick={() => void auditQuery.refetch()}
        >
          Refresh
        </Button>
      </header>

      <section
        aria-label="Audit trail filters"
        className="grid gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[0_1px_2px_rgba(14,47,42,0.04)] sm:grid-cols-2 lg:grid-cols-4"
      >
        <Select
          label="Action"
          value={action}
          onChange={(e) => { setAction(e.target.value); setCursor(""); }}
          options={ACTION_OPTIONS}
        />
        <Input
          label="Actor name"
          autoComplete="off"
          value={actor}
          onChange={(e) => { setActor(e.target.value); setCursor(""); }}
          placeholder="Filter by staff name"
        />
        <Input
          label="From date"
          type="date"
          value={from}
          onChange={(e) => { setFrom(e.target.value); setCursor(""); }}
        />
        <Input
          label="To date"
          type="date"
          value={to}
          onChange={(e) => { setTo(e.target.value); setCursor(""); }}
        />
      </section>

      {auditQuery.isLoading && (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {auditQuery.error && (
        <Banner tone="danger">Could not load audit trail events right now.</Banner>
      )}

      {!auditQuery.isLoading && !auditQuery.error && auditQuery.data && (
        auditQuery.data.events.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="h-5 w-5" />}
            title="No audit events match your filters"
            description="Adjust the action, actor, or date filters to view recorded activity."
          />
        ) : (
          <div className="overflow-x-auto rounded-[12px] border border-[var(--line)] bg-[var(--surface)] shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
            <table className="w-full border-collapse text-left text-[15px]">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--chalk)] text-sm font-semibold text-[var(--ink)]">
                  <th scope="col" className="px-4 py-3">Timestamp</th>
                  <th scope="col" className="px-4 py-3">Actor</th>
                  <th scope="col" className="px-4 py-3">Facility</th>
                  <th scope="col" className="px-4 py-3">Action</th>
                  <th scope="col" className="px-4 py-3">Target patient</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {auditQuery.data.events.map((evt) => (
                  <tr key={evt.event_id} className="hover:bg-[var(--chalk)]/50">
                    <td className="px-4 py-3 text-sm text-[var(--muted)] whitespace-nowrap">
                      {formatDateTime(evt.timestamp)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--ink)]">{evt.actor_name}</div>
                      <div className="text-xs text-[var(--muted)]">
                        {formatRoleLabel(evt.actor_role)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-[var(--ink)]">{evt.facility_name}</td>
                    <td className="px-4 py-3">
                      <Badge tone={getAuditBadgeTone(evt.action)}>
                        {formatAuditAction(evt.action)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-sm text-[var(--ink)]">
                      {evt.target_patient_masked}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      <div className="flex gap-3">
        {cursor && <Button variant="secondary" onClick={() => setCursor("")}>Latest events</Button>}
        {auditQuery.data?.next_cursor && (
          <Button variant="secondary" onClick={() => setCursor(auditQuery.data!.next_cursor!)}>Older events</Button>
        )}
      </div>
    </div>
  );
}

export default function AuditPage() {
  return (
    <RoleGuard capability="FACILITY_GOVERNANCE">
      <AuditTrailContent />
    </RoleGuard>
  );
}
