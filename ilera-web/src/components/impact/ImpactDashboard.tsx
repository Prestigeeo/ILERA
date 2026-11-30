"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, RotateCcw } from "lucide-react";
import { getImpact, resetDemoData } from "@/lib/api/endpoints";
import { useAuth } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format/date";
import { MetricCard } from "./MetricCard";
import { EvidenceBadge } from "./EvidenceBadge";
import { Banner, Button, Skeleton, useToast } from "@/components/ui";

const LazyImpactCharts = dynamic(
  () => import("./ImpactCharts").then((m) => m.ImpactCharts),
  {
    ssr: false,
    loading: () => <Skeleton className="h-64 w-full" />,
  }
);

const SHOW_DEMO_RESET =
  process.env.NEXT_PUBLIC_USE_MOCKS === "true";

const EXCLUDED_METRIC_KEYS = new Set([
  "co2e_avoided",
  "consumables_avoided",
  "waste_mass_grams",
  "electricity_kwh",
  "registration_time",
  "capacity_proxy",
]);

export function ImpactDashboard() {
  const { staff } = useAuth();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [resetting, setResetting] = useState(false);

  const impactQuery = useQuery({
    queryKey: ["impact"],
    queryFn: getImpact,
  });

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      await resetDemoData();
      await queryClient.invalidateQueries({ queryKey: ["impact"] });
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
      pushToast("Demo data reset", "info");
    } catch {
      pushToast("Could not reset demo data", "danger");
    } finally {
      setResetting(false);
    }
  };

  if (impactQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-1/3" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  if (impactQuery.error || !impactQuery.data) {
    return (
      <Banner
        tone="unavailable"
        title="Operations metrics unavailable"
        action={
          <Button variant="secondary" size="sm" onClick={() => void impactQuery.refetch()}>
            Retry
          </Button>
        }
      >
        Could not load facility operations metrics right now.
      </Banner>
    );
  }

  const data = impactQuery.data;
  const operationalMetrics = data.metrics.filter(
    (m) => !EXCLUDED_METRIC_KEYS.has(m.key) && m.classification !== "Unavailable"
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wider text-[var(--primary)] uppercase">
            Facility Administration
          </p>
          <h1 className="text-2xl font-semibold text-[var(--ink)]">
            Facility Operations Dashboard
          </h1>
          <p className="text-sm text-[var(--muted)]">
            Clinical decision overview and avoided duplicate diagnostics · Updated{" "}
            {formatDateTime(data.updated_at)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={impactQuery.isFetching}
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void impactQuery.refetch()}
          >
            Refresh
          </Button>
          {SHOW_DEMO_RESET && staff?.role === "FACILITY_ADMIN" && (
            <Button
              variant="ghost"
              size="sm"
              loading={resetting}
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => void handleResetDemo()}
            >
              Reset demo data
            </Button>
          )}
        </div>
      </header>

      {/* Subtle emergency access review notice — appears only when emergency access has been used */}
      {data.facility_overview && (data.facility_overview.emergency_access_count ?? 0) > 0 && (
        <Banner tone="danger" title="Emergency access audit notice">
          <strong>{data.facility_overview.emergency_access_count}</strong> emergency access{" "}
          {data.facility_overview.emergency_access_count === 1 ? "override has" : "overrides have"}{" "}
          been recorded at this facility. Review details in the <strong>Audit trail</strong>.
        </Banner>
      )}

      {/* Facility operational activity overview */}
      {data.facility_overview && (
        <section
          aria-label="Facility activity overview"
          className="grid gap-4 sm:grid-cols-3"
        >
          <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
            <h2 className="text-sm font-medium text-[var(--muted)]">Enrolled patients</h2>
            <p className="mt-2 font-display text-3xl font-bold text-[var(--ink)]">
              {data.facility_overview.enrolled_patients}
            </p>
          </article>
          <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
            <h2 className="text-sm font-medium text-[var(--muted)]">Hospital visits logged</h2>
            <p className="mt-2 font-display text-3xl font-bold text-[var(--ink)]">
              {data.facility_overview.total_visits}
            </p>
          </article>
          <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
            <h2 className="text-sm font-medium text-[var(--muted)]">Verified lab results</h2>
            <p className="mt-2 font-display text-3xl font-bold text-[var(--primary)]">
              {data.facility_overview.verified_lab_results}
            </p>
          </article>
        </section>
      )}

      {/* Safety-first side-by-side summary strip */}
      <section
        aria-label="Clinical safety and avoided repeat summary"
        className="grid gap-4 sm:grid-cols-3"
      >
        <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-[var(--muted)]">Confirmed avoided tests</h2>
            <EvidenceBadge classification="Observed" />
          </div>
          <p
            data-testid="confirmed-avoided-count"
            className="mt-2.5 font-display text-3xl font-bold text-[var(--verified)]"
          >
            {data.confirmed_avoided_tests}
          </p>
          <p className="mt-1.5 text-xs text-[var(--muted)]">
            Orders where clinicians verified and reused a prior diagnostic result.
          </p>
        </article>

        <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-[var(--muted)]">
              Clinically necessary repeats
            </h2>
            <EvidenceBadge classification="Observed" />
          </div>
          <p
            data-testid="clinically-necessary-count"
            className="mt-2.5 font-display text-3xl font-bold text-[var(--ink)]"
          >
            {data.clinically_necessary_repeats}
          </p>
          <p className="mt-1.5 text-xs text-[var(--muted)]">
            Repeat orders confirmed as clinically required by the attending clinician.
          </p>
        </article>

        <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-[var(--muted)]">Clinician override count</h2>
            <EvidenceBadge classification="Observed" />
          </div>
          <p
            data-testid="clinician-override-count"
            className="mt-2.5 font-display text-3xl font-bold text-[var(--ink)]"
          >
            {data.override_count}
          </p>
          <p className="mt-1.5 text-xs text-[var(--muted)]">
            Clinician judgment always takes precedence over historical matches.
          </p>
        </article>
      </section>

      {/* Operational & financial metrics (SDG 12 / unavailable placeholders excluded) */}
      {operationalMetrics.length > 0 && (
        <section
          aria-label="Operational metrics"
          className="grid gap-4 sm:grid-cols-2"
        >
          {operationalMetrics.map((metric) => (
            <MetricCard key={metric.key} metric={metric} />
          ))}
        </section>
      )}

      {/* Charts with accessible table alternatives */}
      <LazyImpactCharts
        registration={data.registration_comparison}
        breakdown={data.decision_breakdown}
      />
    </div>
  );
}
