"use client";

import React, { useState } from "react";
import { CheckCircle2, FileUp, ShieldAlert } from "lucide-react";
import { extractSyntheticReport } from "@/lib/api/endpoints";
import { formatClinicalDate } from "@/lib/format/date";
import { ProvenanceBadge } from "./ProvenanceBadge";
import { Badge, Banner, Button, EmptyState, useToast } from "@/components/ui";
import type { DocumentExtractionPreview, GroundedSummaryItem } from "@/types/domain";

export interface GroundedSummaryPanelProps {
  items?: GroundedSummaryItem[];
  missingInformation?: string[];
  conflictingInformation?: string[];
}

/**
 * P1 Stretch (FR-12): Evidence-grounded summary where every claim links to a record
 * and missing categories remain explicitly "Unknown".
 */
export function GroundedSummaryPanel({
  items = [],
  missingInformation = [],
  conflictingInformation = [],
}: GroundedSummaryPanelProps) {
  if (items.length === 0 && missingInformation.length === 0) {
    return (
      <EmptyState
        title="No grounded summary items available"
        description="Summary claims only appear when authorized records with traceable record IDs are available."
      />
    );
  }

  return (
    <section aria-labelledby="grounded-summary-heading" className="space-y-4">
      <div className="space-y-1">
        <h2 id="grounded-summary-heading" className="text-lg font-semibold text-[var(--ink)]">
          Evidence-grounded summary
        </h2>
        <p className="text-sm text-[var(--muted)]">
          Every statement below cites its source record ID. Unrecorded categories stay explicitly marked Unknown.
        </p>
      </div>

      {conflictingInformation.length > 0 && (
        <Banner tone="review" title="Conflicting records noted">
          <ul className="list-disc pl-5 text-sm">
            {conflictingInformation.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
        </Banner>
      )}

      <ul className="space-y-3">
        {items.map((item, idx) => (
          <li
            key={idx}
            className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[15px] font-medium text-[var(--ink)]">{item.statement}</span>
              <ProvenanceBadge
                verificationStatus={item.verification_status}
                source="Authorized record"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted)]">
              <span>
                Evidence ref:{" "}
                <strong className="font-mono text-[var(--ink)]">
                  {item.evidence_refs.join(", ")}
                </strong>
              </span>
              {item.recorded_date && <span>· Date: {formatClinicalDate(item.recorded_date)}</span>}
            </div>
          </li>
        ))}
      </ul>

      {missingInformation.length > 0 && (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--chalk)] p-4 text-sm">
          <h3 className="font-semibold text-[var(--ink)]">Unknown / not in authorized records</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[var(--muted)]">
            {missingInformation.map((gap, idx) => (
              <li key={idx}>{gap}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/**
 * P1 Stretch (FR-11): Synthetic report upload & extraction review screen.
 * Every extracted field starts UNVERIFIED until explicitly verified by a human.
 */
export function DocumentExtractionPanel({ patientId }: { patientId: string }) {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<DocumentExtractionPreview | null>(null);
  const [verifiedFieldIds, setVerifiedFieldIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    setVerifiedFieldIds(new Set());
    try {
      const res = await extractSyntheticReport(patientId, file);
      setPreview(res);
      pushToast("Extracted fields ready for human verification", "info");
    } catch {
      setError("Could not extract fields from that file. Supported synthetic formats: PDF, PNG, JPEG, CSV, JSON.");
    } finally {
      setBusy(false);
    }
  };

  const toggleFieldVerified = (fieldId: string) => {
    setVerifiedFieldIds((prev) => {
      const next = new Set(prev);
      if (next.has(fieldId)) next.delete(fieldId);
      else next.add(fieldId);
      return next;
    });
  };

  return (
    <section className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[var(--ink)]">
          Upload synthetic laboratory report (P1 preview)
        </h2>
        <p className="text-sm text-[var(--muted)]">
          Extracted values remain marked <strong>Unverified</strong> until a human confirms each field against the source document.
        </p>
      </div>

      <label className="flex min-h-[56px] cursor-pointer items-center gap-3 rounded-[6px] border border-dashed border-[var(--line)] bg-[var(--chalk)] px-4 py-3 text-sm font-medium text-[var(--ink)] hover:border-[var(--primary)]">
        <FileUp className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
        <span>{busy ? "Extracting fields…" : "Choose synthetic PDF, image, CSV, or JSON report"}</span>
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.csv,.json"
          disabled={busy}
          onChange={(e) => void handleFileChange(e)}
          className="sr-only"
        />
      </label>

      {error && <Banner tone="danger">{error}</Banner>}

      {preview && (
        <div className="space-y-4">
          {preview.prompt_injection_detected && (
            <Banner tone="danger" title="Prompt-injection text quarantined">
              Suspicious instruction text inside the uploaded document was quarantined. Review extracted rows manually.
            </Banner>
          )}

          <ul className="space-y-3">
            {preview.fields.map((field) => {
              const confirmed = verifiedFieldIds.has(field.field_id);
              return (
                <li
                  key={field.field_id}
                  className="space-y-2 rounded-[12px] border border-dashed border-[var(--unverified)] bg-[var(--unverified-soft)]/40 p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[var(--ink)]">
                      {field.normalized_test_name ?? field.test_name}:{" "}
                      <span>
                        {field.value ?? "Missing"} {field.unit ?? ""}
                      </span>
                    </div>
                    {confirmed ? (
                      <Badge tone="verified" icon={<CheckCircle2 className="h-3.5 w-3.5" />}>
                        Human checked (pending backend save)
                      </Badge>
                    ) : (
                      <Badge tone="unverified" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
                        Unverified extracted field
                      </Badge>
                    )}
                  </div>
                  <p className="font-mono text-xs text-[var(--muted)]">
                    Page {field.page}: &ldquo;{field.text_span}&rdquo;
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => toggleFieldVerified(field.field_id)}
                  >
                    {confirmed ? "Mark unverified again" : "Confirm field matches source document"}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
