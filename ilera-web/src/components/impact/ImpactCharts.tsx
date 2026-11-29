"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DecisionBreakdown, RegistrationComparison } from "@/types/domain";

export interface ImpactChartsProps {
  registration?: RegistrationComparison;
  breakdown?: DecisionBreakdown;
}

export function ImpactCharts({ registration, breakdown }: ImpactChartsProps) {
  const regData = registration
    ? [
        { name: "Manual re-entry", seconds: registration.manual_median_seconds },
        { name: "Card-assisted", seconds: registration.card_assisted_median_seconds },
      ]
    : [];

  const decisionData = breakdown
    ? [
        {
          name: "Clinician decisions",
          "Reused prior": breakdown.reused_prior_result,
          "Clinically necessary repeat": breakdown.repeat_clinically_necessary,
          Deferred: breakdown.deferred,
          "Rejected prior": breakdown.rejected_prior_result,
        },
      ]
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {registration && (
        <section
          aria-labelledby="reg-chart-heading"
          className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
        >
          <div className="space-y-1">
            <h2 id="reg-chart-heading" className="text-lg font-semibold text-[var(--ink)]">
              Median check-in time (manual vs card-assisted)
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Classification: {registration.classification} · Sample runs: {registration.sample_size}
            </p>
          </div>

          <div className="h-56 w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={regData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D5DFDA" />
                <XAxis dataKey="name" stroke="#0E2F2A" fontSize={13} />
                <YAxis stroke="#0E2F2A" fontSize={13} unit="s" />
                <Tooltip />
                <Bar dataKey="seconds" fill="#1F4FD8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Accessible text/table alternative */}
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              Median registration check-in duration comparing manual re-entry and card-assisted check-in
            </caption>
            <thead>
              <tr className="border-b border-[var(--line)] text-xs text-[var(--muted)]">
                <th scope="col" className="py-1.5">Workflow mode</th>
                <th scope="col" className="py-1.5 text-right">Median duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              <tr>
                <td className="py-1.5">Manual re-entry baseline</td>
                <td className="py-1.5 text-right font-mono">{registration.manual_median_seconds} s</td>
              </tr>
              <tr>
                <td className="py-1.5">Card-assisted check-in</td>
                <td className="py-1.5 text-right font-mono">{registration.card_assisted_median_seconds} s</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {breakdown && (
        <section
          aria-labelledby="decision-chart-heading"
          className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
        >
          <div className="space-y-1">
            <h2 id="decision-chart-heading" className="text-lg font-semibold text-[var(--ink)]">
              Clinician decision outcomes
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Every outcome recorded explicitly by clinicians; repeats carry zero penalty.
            </p>
          </div>

          <div className="h-56 w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={decisionData}
                layout="vertical"
                margin={{ top: 8, right: 16, left: 16, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#D5DFDA" />
                <XAxis type="number" allowDecimals={false} stroke="#0E2F2A" fontSize={13} />
                <YAxis type="category" dataKey="name" stroke="#0E2F2A" fontSize={13} width={110} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Reused prior" stackId="a" fill="#1E7B4F" />
                <Bar dataKey="Clinically necessary repeat" stackId="a" fill="#1F4FD8" />
                <Bar dataKey="Deferred" stackId="a" fill="#A66300" />
                <Bar dataKey="Rejected prior" stackId="a" fill="#6B3FA0" />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Accessible text/table alternative */}
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Breakdown of recorded clinician decision outcomes</caption>
            <thead>
              <tr className="border-b border-[var(--line)] text-xs text-[var(--muted)]">
                <th scope="col" className="py-1.5">Decision outcome</th>
                <th scope="col" className="py-1.5 text-right">Count</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              <tr>
                <td className="py-1.5">Reused prior result (confirmed planned)</td>
                <td className="py-1.5 text-right font-mono">{breakdown.reused_prior_result}</td>
              </tr>
              <tr>
                <td className="py-1.5">Clinically necessary repeat</td>
                <td className="py-1.5 text-right font-mono">{breakdown.repeat_clinically_necessary}</td>
              </tr>
              <tr>
                <td className="py-1.5">Deferred</td>
                <td className="py-1.5 text-right font-mono">{breakdown.deferred}</td>
              </tr>
              <tr>
                <td className="py-1.5">Rejected prior result</td>
                <td className="py-1.5 text-right font-mono">{breakdown.rejected_prior_result}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
