"use client";

import React, { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { correctDecision, submitDecision } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { generateUuid } from "@/lib/format/ids";
import { formatDateTime } from "@/lib/format/date";
import { Badge, Banner, Button, Checkbox, Textarea, useToast } from "@/components/ui";
import type { DecisionOutcome, DecisionRecord } from "@/types/domain";

const QUICK_REPEAT_REASONS = [
  "New or worsening symptoms",
  "Clinical monitoring / trend check",
  "Prior result insufficient or unverified",
  "Other",
] as const;

export interface DecisionFormProps {
  orderId: string;
  testName: string;
  selectedResultId?: string;
  initialOutcome?: DecisionOutcome | null;
  onSaved?: (record: DecisionRecord) => void;
  correction?: { decisionId: string; reason: string };
}

function outcomeLabel(outcome: DecisionOutcome): string {
  switch (outcome) {
    case "REUSED_PRIOR_RESULT":
      return "Accept prior result (reuse)";
    case "REPEAT_CLINICALLY_NECESSARY":
      return "Order repeat: clinically necessary";
    case "DEFERRED":
      return "Defer decision";
    case "REJECTED_PRIOR_RESULT":
      return "Reject prior result";
  }
}

export function DecisionForm({
  orderId,
  testName,
  selectedResultId,
  initialOutcome = null,
  onSaved,
  correction,
}: DecisionFormProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  // Generated ONCE per form instance and reused on retry so double-clicks never double-count.
  const idempotencyKeyRef = useRef<string>(generateUuid());

  const [outcome, setOutcome] = useState<DecisionOutcome | null>(initialOutcome);
  const [otherwisePlanned, setOtherwisePlanned] = useState(false);
  const [repeatNotPerformed, setRepeatNotPerformed] = useState(false);
  const [standaloneCollectionAvoided, setStandaloneCollectionAvoided] = useState(false);
  const [selectedQuickReason, setSelectedQuickReason] = useState<string>("");
  const [customReason, setCustomReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [savedDecision, setSavedDecision] = useState<DecisionRecord | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || savedDecision) return;

    setValidationError(null);
    setSubmitError(null);
    if (correction && correction.reason.trim().length < 3) {
      setValidationError("Enter a reason for the correction before saving.");
      return;
    }

    if (!outcome) {
      setValidationError("Select a clinician decision outcome before saving.");
      return;
    }

    let resolvedReason = customReason.trim();

    if (outcome === "REUSED_PRIOR_RESULT") {
      if (!otherwisePlanned) {
        setValidationError(
          'Confirm "this repeat test would otherwise have been ordered" before recording reuse.'
        );
        return;
      }
      if (!repeatNotPerformed) {
        setValidationError('Confirm "New order not performed" before recording reuse.');
        return;
      }
      if (!resolvedReason) {
        resolvedReason = "Clinician accepted prior authorized result";
      }
    } else if (outcome === "REPEAT_CLINICALLY_NECESSARY") {
      if (!selectedQuickReason) {
        setValidationError("Select a reason for ordering a clinically necessary repeat.");
        return;
      }
      if (selectedQuickReason === "Other") {
        if (customReason.trim().length < 3) {
          setValidationError("Enter a brief reason when choosing Other.");
          return;
        }
        resolvedReason = customReason.trim();
      } else {
        resolvedReason = selectedQuickReason;
      }
    } else {
      if (customReason.trim().length < 3) {
        setValidationError("Enter a short reason for deferring or rejecting the prior result.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const save = correction
        ? (payload: Parameters<typeof submitDecision>[0], key: string) => correctDecision(correction.decisionId, payload, correction.reason, key)
        : submitDecision;
      const record = await save(
        {
          order_id: orderId,
          result_id: selectedResultId,
          outcome,
          reason: resolvedReason,
          otherwise_planned: outcome === "REUSED_PRIOR_RESULT" ? otherwisePlanned : false,
          repeat_order_performed:
            outcome === "REUSED_PRIOR_RESULT" ? !repeatNotPerformed : undefined,
          standalone_collection_avoided: outcome === "REUSED_PRIOR_RESULT" && standaloneCollectionAvoided,
        },
        idempotencyKeyRef.current
      );
      setSavedDecision(record);
      pushToast("Decision saved", "success");
      // Update impact dashboard once per saved decision.
      await queryClient.invalidateQueries({ queryKey: ["impact"] });
      onSaved?.(record);
    } catch (err) {
      if (isApiError(err) && err.status === 409 && err.existingDecision) {
        setSavedDecision(err.existingDecision);
        pushToast("Showing existing saved decision for this order", "info");
        return;
      }
      setSubmitError(
        isApiError(err)
          ? err.message
          : "Could not save decision. Click Save again to retry safely with the same idempotency key."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (savedDecision) {
    return (
      <section
        aria-live="polite"
        className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--chalk)] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
            <CheckCircle2 className="h-5 w-5 text-[var(--verified)]" aria-hidden="true" />
            <span>{savedDecision.active === false ? "Decision corrected or reversed (history only)" : "Decision recorded (read-only)"}</span>
          </div>
          <Badge tone="neutral">{outcomeLabel(savedDecision.outcome)}</Badge>
        </div>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--muted)]">Decision ID</dt>
            <dd className="font-mono text-xs text-[var(--ink)]">{savedDecision.decision_id}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted)]">Saved at</dt>
            <dd className="text-[var(--ink)]">{formatDateTime(savedDecision.decided_at)}</dd>
          </div>
          {savedDecision.reason && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-[var(--muted)]">Reason</dt>
              <dd className="text-[var(--ink)]">{savedDecision.reason}</dd>
            </div>
          )}
        </dl>
      </section>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
    >
      <div className="space-y-1">
        <h3 className="text-lg font-semibold text-[var(--ink)]">
          Record clinician decision for {testName}
        </h3>
        <p className="text-sm text-[var(--muted)]">
          Select an outcome explicitly. Nothing is preselected.
        </p>
      </div>

      {validationError && <Banner tone="danger">{validationError}</Banner>}
      {submitError && <Banner tone="danger">{submitError}</Banner>}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-[var(--ink)]">Decision outcome</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              "REUSED_PRIOR_RESULT",
              "REPEAT_CLINICALLY_NECESSARY",
              "DEFERRED",
              "REJECTED_PRIOR_RESULT",
            ] as const
          ).map((opt) => (
            <label
              key={opt}
              className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[6px] border px-3.5 py-2.5 text-sm font-medium ${
                outcome === opt
                  ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--ink)]"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--chalk)]"
              }`}
            >
              <input
                type="radio"
                name={`decision-outcome-${orderId}`}
                value={opt}
                checked={outcome === opt}
                onChange={() => {
                  setOutcome(opt);
                  setValidationError(null);
                }}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>{outcomeLabel(opt)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {outcome === "REUSED_PRIOR_RESULT" && (
        <div className="space-y-2 rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] p-4">
          <Checkbox
            label="Confirm this repeat test would otherwise have been ordered"
            hint="Only confirmed planned repeats are counted as avoided."
            checked={otherwisePlanned}
            onChange={(e) => setOtherwisePlanned(e.target.checked)}
          />
          <Checkbox
            label="New order not performed"
            hint="Confirm no duplicate order is being submitted for this test."
            checked={repeatNotPerformed}
            onChange={(e) => setRepeatNotPerformed(e.target.checked)}
          />
          <Textarea
            label="Optional clinical note"
            value={customReason}
            onChange={(e) => setCustomReason(e.target.value)}
            placeholder="Optional context for reusing the prior result"
          />
          <Checkbox
            label="A standalone sample collection was also avoided"
            hint="Optional. Leave unchecked when collection was shared with other tests or is unknown; resource estimates will remain unavailable."
            checked={standaloneCollectionAvoided}
            onChange={(e) => setStandaloneCollectionAvoided(e.target.checked)}
          />
        </div>
      )}

      {outcome === "REPEAT_CLINICALLY_NECESSARY" && (
        <div className="space-y-3 rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] p-4">
          <p className="text-sm font-medium text-[var(--ink)]">
            Clinically required repeats carry no penalty.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick repeat reasons">
            {QUICK_REPEAT_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                aria-pressed={selectedQuickReason === reason}
                onClick={() => {
                  setSelectedQuickReason(reason);
                  setValidationError(null);
                }}
                className={`min-h-[44px] rounded-[6px] border px-3 py-2 text-sm font-medium cursor-pointer ${
                  selectedQuickReason === reason
                    ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                    : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface)]/80"
                }`}
              >
                {reason}
              </button>
            ))}
          </div>
          {selectedQuickReason === "Other" && (
            <Textarea
              label="Specify clinical reason"
              required
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder="Brief reason for repeat test"
            />
          )}
        </div>
      )}

      {(outcome === "DEFERRED" || outcome === "REJECTED_PRIOR_RESULT") && (
        <div className="rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] p-4">
          <Textarea
            label="Short reason"
            required
            value={customReason}
            onChange={(e) => setCustomReason(e.target.value)}
            placeholder="Example: Awaiting additional specimen details or patient follow-up."
          />
        </div>
      )}

      <div className="flex justify-end border-t border-[var(--line)] pt-4">
        <Button type="submit" variant="primary" loading={submitting} disabled={submitting}>
          Save decision
        </Button>
      </div>
    </form>
  );
}
