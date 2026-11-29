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
];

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
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-[var(--ink)]">Audit trail</h1>
          <p className="text-[15px] text-[var(--muted)]">
            Recorded activity for your facility. Patient IDs are masked; clinical values and decision notes are omitted. Date filters use UTC. Staff names and roles reflect the current staff directory.
          </p>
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
        className="grid gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:grid-cols-2 lg:grid-cols-4"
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
          <div className="overflow-x-auto rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <table className="w-full border-collapse text-left text-[15px]">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--chalk)] text-sm font-semibold text-[var(--ink)]">
                  <th scope="col" className="px-4 py-3">Timestamp</th>
                  <th scope="col" className="px-4 py-3">Actor</th>
                  <th scope="col" className="px-4 py-3">Facility</th>
                  <th scope="col" className="px-4 py-3">Action</th>
                  <th scope="col" className="px-4 py-3">Target patient (masked)</th>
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
                      <Badge tone={evt.action.includes("DENIED") || evt.action.includes("REVOKED") ? "danger" : "neutral"}>
                        {evt.action}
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
    <RoleGuard capability="IMPACT_AND_AUDIT">
      <AuditTrailContent />
    </RoleGuard>
  );
}
