"use client";

import React, { useState } from "react";
import { Info } from "lucide-react";
import { EvidenceBadge } from "./EvidenceBadge";
import { Button, Dialog } from "@/components/ui";
import type { ImpactMetric } from "@/types/domain";

export interface MetricCardProps {
  metric: ImpactMetric;
}

function formatMetricNumber(value: number, unit: string): string {
  if (unit === "NGN") {
    return `₦${new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 }).format(value)}`;
  }
  const formatted = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function MetricCard({ metric }: MetricCardProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isUnavailable = metric.classification === "Unavailable" || metric.value === null;

  return (
    <article
      data-testid={`metric-card-${metric.key}`}
      className="flex flex-col justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="text-sm font-medium text-[var(--muted)]">{metric.label}</h3>
          <EvidenceBadge classification={metric.classification} />
        </div>

        {isUnavailable ? (
          <p className="text-[15px] font-semibold text-[var(--unverified)]">
            Not estimated (no verified local coefficient)
          </p>
        ) : (
          <p className="font-display text-2xl font-bold text-[var(--ink)]">
            {formatMetricNumber(metric.value as number, metric.unit)}
          </p>
        )}
      </div>

      {(metric.source || metric.methodology_note) && (
        <div className="border-t border-[var(--line)] pt-3">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Info className="h-4 w-4" />}
            onClick={() => setDrawerOpen(true)}
            className="-ml-2 text-xs text-[var(--primary)]"
          >
            How this is calculated
          </Button>
        </div>
      )}

      <Dialog
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={metric.label}
        description={`Evidence classification: ${metric.classification}`}
        footer={
          <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
            Close
          </Button>
        }
      >
        <dl className="space-y-3 text-sm">
          {metric.source && (
            <div>
              <dt className="text-xs font-semibold text-[var(--muted)]">Source / basis</dt>
              <dd className="mt-0.5 text-[var(--ink)]">{metric.source}</dd>
            </div>
          )}
          {metric.methodology_note && (
            <div>
              <dt className="text-xs font-semibold text-[var(--muted)]">Methodology & caveats</dt>
              <dd className="mt-0.5 text-[var(--ink)]">{metric.methodology_note}</dd>
            </div>
          )}
        </dl>
      </Dialog>
    </article>
  );
}
