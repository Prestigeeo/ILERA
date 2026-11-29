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
  process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEMO_MODE === "true";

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
      pushToast("Synthetic demo data reset", "info");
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
        title="Impact metrics unavailable"
        action={
          <Button variant="secondary" size="sm" onClick={() => void impactQuery.refetch()}>
            Retry
          </Button>
        }
      >
        Could not load sustainability and safety impact metrics right now.
      </Banner>
    );
  }

  const data = impactQuery.data;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-[var(--ink)]">
            SDG 12 impact & clinical safety dashboard
          </h1>
          <p className="text-sm text-[var(--muted)]">
            Last updated: {formatDateTime(data.updated_at)}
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

      {/* Safety-first side-by-side summary strip (Step 14.1.5) */}
      <section
        aria-label="Clinical safety and avoided repeat summary"
        className="grid gap-4 sm:grid-cols-3"
      >
        <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-[var(--muted)]">Confirmed avoided tests</h2>
            <EvidenceBadge classification="Observed" />
          </div>
          <p
            data-testid="confirmed-avoided-count"
            className="mt-2 font-display text-3xl font-bold text-[var(--verified)]"
          >
            {data.confirmed_avoided_tests}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Only orders explicitly confirmed as otherwise planned and not repeated.
          </p>
        </article>

        <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-[var(--muted)]">
              Clinically necessary repeats
            </h2>
            <EvidenceBadge classification="Observed" />
          </div>
          <p
            data-testid="clinically-necessary-count"
            className="mt-2 font-display text-3xl font-bold text-[var(--ink)]"
          >
            {data.clinically_necessary_repeats}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Carried zero penalty and added zero fabricated savings.
          </p>
        </article>

        <article className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-[var(--muted)]">Clinician override count</h2>
            <EvidenceBadge classification="Observed" />
          </div>
          <p
            data-testid="clinician-override-count"
            className="mt-2 font-display text-3xl font-bold text-[var(--ink)]"
          >
            {data.override_count}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Clinician judgment always takes precedence over historical matches.
          </p>
        </article>
      </section>

      {/* Detailed MetricCards */}
      <section aria-label="Resource and efficiency metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.metrics.map((metric) => (
          <MetricCard key={metric.key} metric={metric} />
        ))}
      </section>

      {/* Charts with accessible table alternatives */}
      <LazyImpactCharts
        registration={data.registration_comparison}
        breakdown={data.decision_breakdown}
      />

      {/* Always-visible methodology disclaimer (Step 14.1.6) */}
      <footer className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 text-sm text-[var(--muted)]">
        Figures come from simulated or controlled workflow measurements. They are not real-world
        hospital savings.
      </footer>
    </div>
  );
}
