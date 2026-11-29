"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, ShieldCheck } from "lucide-react";
import {
  approveAccessRequest,
  createAccessRequest,
  getAccessRequest,
} from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { Banner, Button, Checkbox, Input, Select } from "@/components/ui";
import type { AccessGrant, GrantScope, Staff } from "@/types/domain";

const APPROVAL_METHOD =
  process.env.NEXT_PUBLIC_APPROVAL_METHOD === "portal" ? "portal" : "otp";

const POLL_FAST_MS = 3000;
const POLL_SLOW_MS = 10_000;
const FAST_PHASE_MS = 30_000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;
const DENY_COOLDOWN_SECONDS = 10;

export interface AccessRequestPanelProps {
  patientId: string;
  staff: Staff;
  endedNotice?: "EXPIRED" | "REVOKED" | null;
  onApproved: (grant: AccessGrant) => void;
}

function defaultPurposeForRole(role: Staff["role"]): string {
  if (role === "REGISTRATION_CLERK") return "Registration only";
  if (role === "LAB_PERSONNEL") return "Result entry";
  return "Diagnostic review";
}

function defaultScopesForRole(role: Staff["role"]): GrantScope[] {
  if (role === "REGISTRATION_CLERK") return ["DEMOGRAPHICS"];
  return ["DEMOGRAPHICS", "DIAGNOSTIC_RESULTS"];
}

export function AccessRequestPanel({
  patientId,
  staff,
  endedNotice,
  onApproved,
}: AccessRequestPanelProps) {
  const [purpose, setPurpose] = useState<string>(() => defaultPurposeForRole(staff.role));
  const [scopes, setScopes] = useState<GrantScope[]>(() => defaultScopesForRole(staff.role));
  const [submitting, setSubmitting] = useState(false);
  const [activeRequest, setActiveRequest] = useState<AccessGrant | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [deniedCooldown, setDeniedCooldown] = useState(0);
  const [otpInput, setOtpInput] = useState("");
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pollStartRef = useRef<number>(0);

  // Cooldown timer after denial
  useEffect(() => {
    if (deniedCooldown <= 0) return;
    const id = window.setInterval(() => {
      setDeniedCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [deniedCooldown]);

  // Poll pending request (3s -> 10s backoff, stop at 5 min)
  useEffect(() => {
    if (!activeRequest || activeRequest.status !== "PENDING") return;

    let cancelled = false;
    let timerId: number | null = null;
    pollStartRef.current = Date.now();

    const scheduleNext = () => {
      const elapsed = Date.now() - pollStartRef.current;
      if (elapsed >= POLL_TIMEOUT_MS) {
        setTimedOut(true);
        return;
      }
      const delay = elapsed < FAST_PHASE_MS ? POLL_FAST_MS : POLL_SLOW_MS;
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        try {
          const updated = await getAccessRequest(activeRequest.grant_id);
          if (cancelled) return;
          setActiveRequest(updated);
          if (updated.status === "APPROVED") {
            onApproved(updated);
            return;
          }
          if (updated.status === "DENIED") {
            setDeniedCooldown(DENY_COOLDOWN_SECONDS);
            return;
          }
          if (updated.status === "PENDING") {
            scheduleNext();
          }
        } catch {
          if (!cancelled) scheduleNext();
        }
      }, delay);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
    };
  }, [activeRequest, onApproved]);

  const toggleScope = (scope: GrantScope) => {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scopes.length === 0) {
      setError("Select at least one access scope.");
      return;
    }
    setError(null);
    setTimedOut(false);
    setSubmitting(true);
    try {
      const req = await createAccessRequest({
        patient_id: patientId,
        scope: scopes,
        purpose,
      });
      setActiveRequest(req);
    } catch (err) {
      setError(isApiError(err) ? err.message : "Could not send access request.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRequest) return;
    setError(null);
    setOtpSubmitting(true);
    try {
      const approved = await approveAccessRequest(activeRequest.grant_id, {
        otp_code: otpInput.trim(),
        duration_minutes: 10,
      });
      setActiveRequest(approved);
      onApproved(approved);
    } catch (err) {
      setError(
        isApiError(err)
          ? err.message
          : "The 6-digit code could not be verified. Ask the patient to confirm."
      );
    } finally {
      setOtpSubmitting(false);
    }
  };

  const isClerk = staff.role === "REGISTRATION_CLERK";
  const approvalUrl = activeRequest
    ? `/patient/approve/${encodeURIComponent(activeRequest.grant_id)}`
    : null;

  return (
    <section
      aria-labelledby="access-request-heading"
      className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6"
    >
      <div className="space-y-1">
        <h2 id="access-request-heading" className="text-lg font-semibold text-[var(--ink)]">
          Request patient approval
        </h2>
        <p className="text-[15px] text-[var(--muted)]">
          Records stay locked until the patient approves a time-limited grant for{" "}
          <strong>{staff.facility_name}</strong>.
        </p>
      </div>

      {endedNotice && (
        <Banner tone="review" title="Access ended">
          Access ended. Request access again to view permitted records.
        </Banner>
      )}

      {error && <Banner tone="danger">{error}</Banner>}

      {activeRequest?.status === "DENIED" && (
        <Banner
          tone="danger"
          title="The patient did not approve access."
          action={
            <Button
              variant="secondary"
              size="sm"
              disabled={deniedCooldown > 0}
              onClick={() => {
                setActiveRequest(null);
                setError(null);
              }}
            >
              {deniedCooldown > 0
                ? `Send new request (${deniedCooldown}s)`
                : "Send new request"}
            </Button>
          }
        >
          Clinical tabs remain locked. Wait for the cooldown before sending a new request.
        </Banner>
      )}

      {activeRequest?.status === "PENDING" && (
        <div className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--chalk)] p-5">
          {timedOut ? (
            <Banner
              tone="review"
              title="Request timed out"
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setActiveRequest(null);
                    setTimedOut(false);
                  }}
                >
                  Send a new request
                </Button>
              }
            >
              Request timed out. Send a new request.
            </Banner>
          ) : (
            <Banner tone="info" title="Waiting for patient approval">
              The patient must review and approve access on their screen for{" "}
              <strong>{activeRequest.purpose}</strong>.
            </Banner>
          )}

          {approvalUrl && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-sm">
              <div>
                <div className="font-medium text-[var(--ink)]">Patient approval link</div>
                <div className="font-mono text-xs text-[var(--muted)]">{approvalUrl}</div>
              </div>
              <Link href={approvalUrl} target="_blank" rel="noopener noreferrer">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<ExternalLink className="h-4 w-4" />}
                >
                  Open patient approval screen
                </Button>
              </Link>
            </div>
          )}

          {APPROVAL_METHOD === "otp" && (
            <form
              onSubmit={handleOtpSubmit}
              className="space-y-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4"
            >
              <p className="text-sm font-medium text-[var(--ink)]">
                Ask the patient for the 6-digit code{" "}
                <span className="text-xs font-normal text-[var(--muted)]">
                  (Simulated OTP for demo)
                </span>
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-48">
                  <Input
                    label="6-digit approval code"
                    mono
                    inputMode="numeric"
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="123456"
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  loading={otpSubmitting}
                  disabled={otpInput.trim().length !== 6}
                >
                  Confirm approval code
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      {(!activeRequest || activeRequest.status === "EXPIRED" || activeRequest.status === "REVOKED") && (
        <form onSubmit={handleRequestAccess} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Purpose of access"
              required
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              options={[
                { value: "Diagnostic review", label: "Diagnostic review" },
                { value: "Registration only", label: "Registration only" },
                { value: "Result entry", label: "Result entry" },
              ]}
            />
            <Input
              label="Requesting facility"
              value={staff.facility_name}
              readOnly
              disabled
            />
          </div>

          <fieldset className="space-y-1">
            <legend className="text-sm font-medium text-[var(--ink)]">Requested scope</legend>
            <Checkbox
              label="Demographics (name, DOB, contact for registration)"
              checked={scopes.includes("DEMOGRAPHICS")}
              onChange={() => toggleScope("DEMOGRAPHICS")}
            />
            {!isClerk && (
              <Checkbox
                label="Diagnostic results (authorized clinical history and matching)"
                checked={scopes.includes("DIAGNOSTIC_RESULTS")}
                onChange={() => toggleScope("DIAGNOSTIC_RESULTS")}
              />
            )}
          </fieldset>

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            leftIcon={<ShieldCheck className="h-4 w-4" />}
          >
            Send access request
          </Button>
        </form>
      )}
    </section>
  );
}
