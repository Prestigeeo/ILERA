"use client";

import React, { useState } from "react";
import { CheckCircle2, ShieldAlert, XCircle } from "lucide-react";
import { approveAccessRequest, denyAccessRequest } from "@/lib/api/endpoints";
import { formatRoleLabel } from "@/lib/auth/roles";
import { Banner, Button } from "@/components/ui";
import type { AccessGrant } from "@/types/domain";

const APPROVAL_METHOD =
  process.env.NEXT_PUBLIC_APPROVAL_METHOD === "portal" ? "portal" : "otp";

export interface ApprovalFormProps {
  request: AccessGrant;
  onResolved: (updated: AccessGrant) => void;
}

export function ApprovalForm({ request, onResolved }: ApprovalFormProps) {
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleApprove = async () => {
    setBusy("approve");
    setError(null);
    try {
      const updated = await approveAccessRequest(request.grant_id, {
        otp_code: request.simulated_otp,
        duration_minutes: 10,
      });
      onResolved(updated);
    } catch {
      setError("Could not approve this request. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const handleDeny = async () => {
    setBusy("deny");
    setError(null);
    try {
      const updated = await denyAccessRequest(request.grant_id);
      onResolved(updated);
    } catch {
      setError("Could not deny this request. Try again.");
    } finally {
      setBusy(null);
    }
  };

  if (request.status === "APPROVED") {
    return (
      <Banner tone="info" title="Access approved for 10 minutes">
        You approved temporary access for{" "}
        <strong>{request.facility_name ?? request.facility_id}</strong>. Access will end automatically after 10 minutes.
      </Banner>
    );
  }

  if (request.status === "DENIED") {
    return (
      <Banner tone="danger" title="Access denied">
        You denied this request. No records were shared with{" "}
        <strong>{request.facility_name ?? request.facility_id}</strong>.
      </Banner>
    );
  }

  if (request.status === "EXPIRED" || request.status === "REVOKED") {
    return <Banner tone="review" title="Access request ended">Ask staff to create a new access request.</Banner>;
  }

  return (
    <div className="space-y-5">
      {error && <Banner tone="danger">{error}</Banner>}

      <dl className="divide-y divide-[var(--line)] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] text-[15px]">
        <div className="flex flex-col gap-0.5 p-4">
          <dt className="text-xs font-medium text-[var(--muted)]">Who is asking</dt>
          <dd className="font-semibold text-[var(--ink)]">
            {request.facility_name ?? request.facility_id}
          </dd>
          <dd className="text-sm text-[var(--muted)]">
            {request.actor_role ? formatRoleLabel(request.actor_role) : "Staff member"}
          </dd>
        </div>

        <div className="flex flex-col gap-0.5 p-4">
          <dt className="text-xs font-medium text-[var(--muted)]">What they can see</dt>
          <dd className="font-medium text-[var(--ink)]">
            {request.scope
              .map((s) => (s === "DIAGNOSTIC_RESULTS" ? "Diagnostic test results" : "Basic demographics"))
              .join(" and ")}
          </dd>
        </div>

        <div className="flex flex-col gap-0.5 p-4">
          <dt className="text-xs font-medium text-[var(--muted)]">Why</dt>
          <dd className="font-medium text-[var(--ink)]">{request.purpose}</dd>
        </div>

        <div className="flex flex-col gap-0.5 p-4">
          <dt className="text-xs font-medium text-[var(--muted)]">For how long</dt>
          <dd className="font-medium text-[var(--ink)]">10 minutes (expires automatically)</dd>
        </div>
      </dl>

      {APPROVAL_METHOD === "otp" && request.simulated_otp && (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--chalk)] p-4 text-center">
          <div className="text-xs font-medium text-[var(--muted)]">
            Simulated 6-digit approval code (demo mode)
          </div>
          <div
            data-testid="simulated-otp-code"
            className="mt-1 font-mono text-3xl font-bold tracking-[0.2em] text-[var(--ink)]"
          >
            {request.simulated_otp}
          </div>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Read this code to staff, or tap Approve below.
          </p>
        </div>
      )}

      {APPROVAL_METHOD === "portal" && (
        <div className="flex items-start gap-2 rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] p-3 text-xs text-[var(--muted)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Patient portal approval mode (synthetic demonstration).</span>
        </div>
      )}

      <div className="grid gap-3">
        <Button
          variant="primary"
          className="min-h-[48px] w-full text-base"
          loading={busy === "approve"}
          disabled={busy !== null}
          leftIcon={<CheckCircle2 className="h-5 w-5" />}
          onClick={() => void handleApprove()}
        >
          Approve for 10 minutes
        </Button>

        <Button
          variant="danger"
          className="min-h-[48px] w-full text-base"
          loading={busy === "deny"}
          disabled={busy !== null}
          leftIcon={<XCircle className="h-5 w-5" />}
          onClick={() => void handleDeny()}
        >
          Deny
        </Button>
      </div>
    </div>
  );
}
