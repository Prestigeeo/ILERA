"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import {
  approveAccessRequest,
  createAccessRequest,
  getAccessRequest,
  requestEmergencyAccess,
  revokeGrant,
} from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { Banner, Button, Checkbox, Dialog, Input, Select, Textarea } from "@/components/ui";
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
  const purpose = defaultPurposeForRole(staff.role);
  const [scopes, setScopes] = useState<GrantScope[]>(() => defaultScopesForRole(staff.role));
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [activeRequest, setActiveRequest] = useState<AccessGrant | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [deniedCooldown, setDeniedCooldown] = useState(0);
  const [otpInput, setOtpInput] = useState("");
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Subtle Clinician-only Emergency Access modal state
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [emergencyCategory, setEmergencyCategory] = useState<
    | "Unconscious or unable to consent"
    | "Life-threatening emergency"
    | "Altered mental state"
  >("Unconscious or unable to consent");
  const [emergencyReason, setEmergencyReason] = useState("");
  const [emergencyAttested, setEmergencyAttested] = useState(false);
  const [emergencySubmitting, setEmergencySubmitting] = useState(false);
  const [emergencyError, setEmergencyError] = useState<string | null>(null);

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
        duration_minutes: 30,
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
  const isClinician = staff.role === "CLINICIAN";

  const handleEmergencySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmergencyError(null);
    if (emergencyReason.trim().length < 10) {
      setEmergencyError("Provide a brief clinical justification (at least 10 characters).");
      return;
    }
    if (!emergencyAttested) {
      setEmergencyError("Confirm the emergency accountability attestation before proceeding.");
      return;
    }
    setEmergencySubmitting(true);
    try {
      const grant = await requestEmergencyAccess({
        patient_id: patientId,
        category: emergencyCategory,
        reason: emergencyReason.trim(),
        attested: true,
        duration_minutes: 30,
      });
      setEmergencyOpen(false);
      setActiveRequest(grant);
      onApproved(grant);
    } catch (err) {
      setEmergencyError(isApiError(err) ? err.message : "Could not activate emergency access.");
    } finally {
      setEmergencySubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="access-request-heading"
      className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6"
    >
      <h2 id="access-request-heading" className="text-lg font-semibold text-[var(--ink)]">
        Request patient approval
      </h2>

      {endedNotice && (
        <Banner tone="review" title="Access ended">
          Access ended. Request access again to view permitted records.
        </Banner>
      )}

      {error && (
        <Banner tone="danger" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}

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
            <Banner
              tone="info"
              title="Waiting for patient approval"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  loading={cancelling}
                  onClick={async () => {
                    if (!activeRequest) return;
                    setCancelling(true);
                    try {
                      await revokeGrant(activeRequest.grant_id);
                    } catch {
                      // Clear pending view even if already ended
                    } finally {
                      setCancelling(false);
                      setActiveRequest(null);
                      setOtpInput("");
                      setError(null);
                    }
                  }}
                >
                  Cancel request
                </Button>
              }
            >
              Ask the patient to approve <strong>{activeRequest.purpose}</strong> in their ILERA
              Patient Portal, or read out their 6-digit approval code below.
            </Banner>
          )}

          {APPROVAL_METHOD === "otp" && (
            <form
              onSubmit={handleOtpSubmit}
              className="space-y-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4"
            >
              <p className="text-sm font-medium text-[var(--ink)]">
                Enter the 6-digit approval code provided by the patient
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
            <Input
              label="Purpose of access"
              value={purpose}
              readOnly
              disabled
            />
            <Input
              label="Requesting facility"
              value={staff.facility_name}
              readOnly
              disabled
            />
          </div>

          <fieldset className="space-y-1">
            <legend className="text-sm font-medium text-[var(--ink)]">Scope</legend>
            <Checkbox
              label="Demographics"
              checked={scopes.includes("DEMOGRAPHICS")}
              onChange={() => toggleScope("DEMOGRAPHICS")}
            />
            {!isClerk && (
              <Checkbox
                label="Diagnostic results"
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

      {/* Subtle Clinician-only Emergency Access trigger */}
      {isClinician && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]">
          <span>Patient unconscious or unable to approve?</span>
          <button
            type="button"
            onClick={() => {
              setEmergencyError(null);
              setEmergencyOpen(true);
            }}
            className="inline-flex items-center gap-1 font-medium text-[var(--danger)] hover:underline cursor-pointer"
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Emergency access</span>
          </button>
        </div>
      )}

      <Dialog
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        title="Emergency clinical access"
        description="Grants 30-minute access without patient approval. Flagged immediately in the Facility Admin audit trail and visible to the patient."
      >
        <form onSubmit={handleEmergencySubmit} className="space-y-4" noValidate>
          {emergencyError && (
            <Banner tone="danger" onDismiss={() => setEmergencyError(null)}>
              {emergencyError}
            </Banner>
          )}

          <Select
            label="Emergency category"
            required
            value={emergencyCategory}
            onChange={(e) =>
              setEmergencyCategory(
                e.target.value as
                  | "Unconscious or unable to consent"
                  | "Life-threatening emergency"
                  | "Altered mental state"
              )
            }
            options={[
              {
                value: "Unconscious or unable to consent",
                label: "Unconscious or unable to consent",
              },
              {
                value: "Life-threatening emergency",
                label: "Life-threatening emergency",
              },
              {
                value: "Altered mental state",
                label: "Altered mental state",
              },
            ]}
          />

          <Textarea
            label="Clinical justification"
            required
            value={emergencyReason}
            onChange={(e) => setEmergencyReason(e.target.value)}
            placeholder="e.g. Patient arrived unconscious at A&E; need medication history and recent lab results."
          />

          <div className="rounded-[6px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-1">
            <Checkbox
              label="I confirm this is a genuine medical emergency and accept audit review by Facility Administration."
              checked={emergencyAttested}
              onChange={(e) => setEmergencyAttested(e.target.checked)}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              disabled={emergencySubmitting}
              onClick={() => setEmergencyOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={emergencySubmitting}
              leftIcon={<AlertTriangle className="h-4 w-4" />}
            >
              Activate 30-min emergency access
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
