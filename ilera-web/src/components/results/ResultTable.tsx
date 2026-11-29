"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import { formatClinicalDate, formatDateTime } from "@/lib/format/date";
import { ProvenanceBadge } from "./ProvenanceBadge";
import { EmptyState, Input } from "@/components/ui";
import type { DiagnosticResult } from "@/types/domain";

export interface ResultTableProps {
  results: DiagnosticResult[];
}

export function ResultTable({ results }: ResultTableProps) {
  const [filterQuery, setFilterQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return [...results]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .filter(
        (r) =>
          !q ||
          r.display_name.toLowerCase().includes(q) ||
          r.test_code.toLowerCase().includes(q) ||
          r.source.toLowerCase().includes(q)
      );
  }, [results, filterQuery]);

  if (results.length === 0) {
    return (
      <EmptyState
        icon={<FileText className="h-5 w-5" />}
        title="No results in the records you have access to."
        description="When authorized facilities submit verified laboratory results for this patient, they will appear here with full provenance."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <Input
          label="Filter results by test name or facility"
          autoComplete="off"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder="Example: Full Blood Count"
        />
      </div>

      <div className="overflow-x-auto rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
        <table className="w-full border-collapse text-left text-[15px]">
          <thead>
            <tr className="border-b border-[var(--line)] bg-[var(--chalk)] text-sm font-semibold text-[var(--ink)]">
              <th scope="col" className="w-10 px-3 py-3">
                <span className="sr-only">Expand provenance</span>
              </th>
              <th scope="col" className="px-4 py-3">Test name</th>
              <th scope="col" className="px-4 py-3">Result</th>
              <th scope="col" className="px-4 py-3">Collection date</th>
              <th scope="col" className="px-4 py-3">Source facility</th>
              <th scope="col" className="px-4 py-3">Verification</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {filtered.map((res) => {
              const isOpen = expandedId === res.result_id;
              return (
                <React.Fragment key={res.result_id}>
                  <tr className="hover:bg-[var(--chalk)]/60">
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Hide" : "Show"} provenance for ${res.display_name}`}
                        onClick={() => setExpandedId(isOpen ? null : res.result_id)}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--chalk)] cursor-pointer"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--ink)]">
                      <div>{res.display_name}</div>
                      <div className="font-mono text-xs text-[var(--muted)]">
                        LOINC {res.test_code}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--ink)]">
                      {res.value ?? "Not recorded"}
                      {res.unit ? ` ${res.unit}` : ""}
                    </td>
                    <td className="px-4 py-3 text-[var(--ink)]">{formatClinicalDate(res.date)}</td>
                    <td className="px-4 py-3 text-[var(--ink)]">{res.source}</td>
                    <td className="px-4 py-3">
                      <ProvenanceBadge
                        verificationStatus={res.verification_status}
                        source={res.source}
                      />
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-[var(--chalk)]/70">
                      <td colSpan={6} className="px-6 py-4 text-sm">
                        <dl className="grid gap-3 sm:grid-cols-3">
                          <div>
                            <dt className="text-xs font-medium text-[var(--muted)]">Result ID</dt>
                            <dd className="font-mono text-xs text-[var(--ink)]">{res.result_id}</dd>
                          </div>
                          <div>
                            <dt className="text-xs font-medium text-[var(--muted)]">Specimen</dt>
                            <dd className="text-[var(--ink)]">{res.specimen ?? "Not specified"}</dd>
                          </div>
                          <div>
                            <dt className="text-xs font-medium text-[var(--muted)]">Recorded timestamp</dt>
                            <dd className="text-[var(--ink)]">
                              {formatDateTime(res.recorded_at ?? res.date)}
                            </dd>
                          </div>
                          {res.report && (
                            <div className="sm:col-span-3">
                              <dt className="text-xs font-medium text-[var(--muted)]">
                                Laboratory report notes
                              </dt>
                              <dd className="mt-0.5 text-[var(--ink)]">{res.report}</dd>
                            </div>
                          )}
                        </dl>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-sm text-[var(--muted)]">
                  No results match your filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
