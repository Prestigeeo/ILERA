"use client";

import React from "react";
import { AlertTriangle, Clock, Info } from "lucide-react";
import { formatClinicalDate } from "@/lib/format/date";
import { ProvenanceBadge } from "@/components/results/ProvenanceBadge";
import { Badge, Button } from "@/components/ui";
import type { DecisionOutcome, MatchCandidate } from "@/types/domain";

export interface CandidateCardProps {
  candidate: MatchCandidate;
  highlightLimitations?: boolean;
  disabled?: boolean;
  onSelectOutcome: (candidate: MatchCandidate, outcome: DecisionOutcome) => void;
}

function plainMatchType(type: MatchCandidate["match_type"]): string {
  switch (type) {
    case "EXACT_CONCEPT":
      return "Exact test match";
    case "ALIAS":
      return "Same test, different name";
    case "SEMANTIC":
      return "Similar test name";
  }
}

export function CandidateCard({
  candidate,
  highlightLimitations = false,
  disabled = false,
  onSelectOutcome,
}: CandidateCardProps) {
  const isUnverified = candidate.verification_status === "UNVERIFIED";

  return (
    <article
      aria-label={`Prior result candidate: ${candidate.normalized_concept}`}
      className={`space-y-4 rounded-[12px] border p-5 ${
        isUnverified
          ? "border-dashed border-[var(--unverified)] bg-[var(--unverified-soft)]/40"
          : "border-[var(--line)] bg-[var(--surface)]"
      }`}
    >
      {/* Top header: concept, provenance badge, older chip */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold text-[var(--ink)]">
              {candidate.normalized_concept}
            </h3>
            <Badge tone="neutral">{plainMatchType(candidate.match_type)}</Badge>
            {candidate.is_older_result && (
              <Badge tone="review" icon={<Clock className="h-3.5 w-3.5" />}>
                Older result
              </Badge>
            )}
          </div>
          <p className="text-sm text-[var(--muted)]">
            Result ID: <span className="font-mono text-[var(--ink)]">{candidate.result_id}</span>
          </p>
        </div>

        <ProvenanceBadge
          verificationStatus={candidate.verification_status}
          source={candidate.source}
        />
      </div>

      {/* Prominent clinical summary row */}
      <dl className="grid gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4 text-[15px] sm:grid-cols-3">
        <div>
          <dt className="text-xs font-medium text-[var(--muted)]">Result</dt>
          <dd className="text-base font-semibold text-[var(--ink)]">
            {candidate.value ?? "Value not recorded"}
            {candidate.unit ? ` ${candidate.unit}` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-[var(--muted)]">Collection / issue date</dt>
          <dd className="font-medium text-[var(--ink)]">{formatClinicalDate(candidate.date)}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-[var(--muted)]">Source facility</dt>
          <dd className="font-medium text-[var(--ink)]">{candidate.source}</dd>
        </div>
      </dl>

      {/* Limitations shown prominently above the fold — never hidden in a tooltip */}
      <div
        className={`space-y-1.5 rounded-[6px] border p-3.5 text-sm ${
          highlightLimitations || isUnverified
            ? "border-[var(--review)]/40 bg-[var(--review-soft)]"
            : "border-[var(--line)] bg-[var(--chalk)]"
        }`}
      >
        <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <AlertTriangle className="h-4 w-4 text-[var(--review)]" aria-hidden="true" />
          <span>Limitations to consider</span>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-[var(--ink)]">
          {candidate.limitations.map((lim, idx) => (
            <li key={idx}>{lim}</li>
          ))}
        </ul>
      </div>

      {/* Reasons & Match similarity (never labelled confidence/accuracy/% safe) */}
      <div className="grid gap-4 text-sm sm:grid-cols-2">
        <div className="space-y-1">
          <div className="font-semibold text-[var(--ink)]">Why this matched</div>
          <ul className="list-disc space-y-1 pl-5 text-[var(--muted)]">
            {candidate.reasons.map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
          </ul>
        </div>

        {typeof candidate.similarity_score === "number" && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
              <span>Match similarity</span>
              <span
                title="How closely the test names match. This is not a measure of clinical suitability."
                className="inline-flex text-[var(--muted)]"
              >
                <Info className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="font-mono text-base font-semibold text-[var(--ink)]">
              {candidate.similarity_score.toFixed(2)} / 1.00
            </p>
            <p className="text-xs text-[var(--muted)]">
              How closely the test names match. This is not a measure of clinical suitability.
            </p>
          </div>
        )}
      </div>

      {/* Explicit clinician actions — equal visual weight, never preselected or auto-fired */}
      <div className="flex flex-wrap gap-3 border-t border-[var(--line)] pt-4">
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() => onSelectOutcome(candidate, "REUSED_PRIOR_RESULT")}
        >
          Accept prior result
        </Button>
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() => onSelectOutcome(candidate, "REPEAT_CLINICALLY_NECESSARY")}
        >
          Order repeat: clinically necessary
        </Button>
        <Button
          variant="ghost"
          disabled={disabled}
          onClick={() => onSelectOutcome(candidate, "DEFERRED")}
        >
          Defer
        </Button>
      </div>
    </article>
  );
}
