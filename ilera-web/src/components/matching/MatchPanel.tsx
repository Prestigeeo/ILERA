"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";
import { createOrder, getPatientEncounters, matchDiagnostics } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { TEST_CATALOG, findCatalogItem } from "@/lib/mocks/fixtures/catalog";
import { StatusBanner } from "./StatusBanner";
import { CandidateCard } from "./CandidateCard";
import { DecisionForm } from "@/components/decision/DecisionForm";
import { Banner, Button, Input, Select, Skeleton, useToast } from "@/components/ui";
import type {
  DecisionOutcome,
  MatchCandidate,
  MatchResponse,
  MatchStatus,
  TestOrder,
} from "@/types/domain";

export interface MatchPanelProps {
  patientId: string;
}

export function MatchPanel({ patientId }: MatchPanelProps) {
  const { pushToast } = useToast();
  const [testCode, setTestCode] = useState("58410-2");
  const [encounterId, setEncounterId] = useState("");
  const [indication, setIndication] = useState("");

  const encountersQuery = useQuery({
    queryKey: ["patient-encounters", patientId],
    queryFn: () => getPatientEncounters(patientId),
  });
  const encounters = useMemo(() => encountersQuery.data ?? [], [encountersQuery.data]);

  useEffect(() => {
    if (!encounterId && encounters.length > 0) {
      setEncounterId(encounters[0]!.encounter_id);
    }
  }, [encounterId, encounters]);
  const [checking, setChecking] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  const visibleCatalog = useMemo(
    () =>
      process.env.NEXT_PUBLIC_DEMO_MODE === "true" || process.env.NEXT_PUBLIC_USE_MOCKS === "true"
        ? TEST_CATALOG
        : TEST_CATALOG.filter((item) => item.category !== "demo_edge_case"),
    []
  );

  const [currentOrder, setCurrentOrder] = useState<TestOrder | null>(null);
  const [matchResult, setMatchResult] = useState<MatchResponse | null>(null);
  const [manualProceeded, setManualProceeded] = useState(false);

  const [activeDecisionTarget, setActiveDecisionTarget] = useState<{
    candidate?: MatchCandidate;
    initialOutcome: DecisionOutcome | null;
  } | null>(null);

  const slowTimerRef = useRef<number | null>(null);
  const pendingOrder = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    return () => {
      if (slowTimerRef.current) window.clearTimeout(slowTimerRef.current);
    };
  }, []);

  const handleRequestTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEncounter = encounterId.trim();
    if (!trimmedEncounter && process.env.NEXT_PUBLIC_USE_MOCKS !== "true") {
      setOrderError("Create a visit in the New visit tab first, or enter a valid encounter ID.");
      return;
    }

    const item = findCatalogItem(testCode);
    const displayName = item?.displayName ?? testCode;

    setChecking(true);
    setSlowNotice(false);
    setOrderError(null);
    setMatchResult(null);
    setCurrentOrder(null);
    setActiveDecisionTarget(null);
    setManualProceeded(false);

    if (slowTimerRef.current) window.clearTimeout(slowTimerRef.current);
    slowTimerRef.current = window.setTimeout(() => {
      setSlowNotice(true);
    }, 2000);

    try {
      const fingerprint = JSON.stringify({ patientId, encounterId: trimmedEncounter, testCode, indication });
      if (pendingOrder.current?.fingerprint !== fingerprint) {
        pendingOrder.current = { fingerprint, key: crypto.randomUUID() };
      }
      const order = await createOrder({
        patient_id: patientId,
        encounter_id: trimmedEncounter,
        test_code: testCode,
        test_name: displayName,
        specimen: item?.specimen || undefined,
        indication: indication.trim() || undefined,
      }, pendingOrder.current.key);
      setCurrentOrder(order);

      try {
        const res = await matchDiagnostics({
          order_id: order.order_id,
          patient_id: patientId,
          test_code: order.test_code,
          test_name: order.test_name,
          specimen: order.specimen,
          indication: order.indication,
        });

        // Guardrail (Step 12.6): if candidates is empty with a candidate-bearing status, treat as NO_MATCH visually
        const expectsCandidates =
          res.status === "POTENTIAL_HISTORICAL_MATCH" ||
          res.status === "REVIEW_REQUIRED" ||
          res.status === "UNVERIFIED_RECORD_AVAILABLE";

        if (expectsCandidates && res.candidates.length === 0) {
          setMatchResult({
            status: "NO_MATCH_IN_AUTHORIZED_RECORDS",
            candidates: [],
            message: "No matching prior results found in authorized records. Proceed with clinical order.",
          });
        } else {
          setMatchResult(res);
        }
      } catch {
        setMatchResult({
          status: "SERVICE_UNAVAILABLE",
          candidates: [],
          message: "Intelligence matching unavailable. Proceed with manual clinical workflow.",
        });
      }
    } catch (err) {
      if (isApiError(err) && !err.isServiceUnavailable) {
        setOrderError(err.message);
      } else {
        setMatchResult({
          status: "SERVICE_UNAVAILABLE",
          candidates: [],
          message: "Intelligence matching unavailable. Proceed with manual clinical workflow.",
        });
      }
    } finally {
      if (slowTimerRef.current) window.clearTimeout(slowTimerRef.current);
      setSlowNotice(false);
      setChecking(false);
    }
  };

  const handleProceedManually = () => {
    setManualProceeded(true);
    pushToast("Continue the manual clinical workflow with staff", "info");
  };

  const effectiveStatus: MatchStatus | null = matchResult?.status ?? null;

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleRequestTest}
        noValidate
        autoComplete="off"
        className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[0_1px_2px_rgba(14,47,42,0.04)]"
      >
        <h2 className="text-lg font-semibold text-[var(--ink)]">Request diagnostic test</h2>

        {orderError && (
          <Banner tone="danger" onDismiss={() => setOrderError(null)}>
            {orderError}
          </Banner>
        )}

        {!encountersQuery.isLoading && encounters.length === 0 && (
          <Banner tone="review" title="No visit logged at this facility yet">
            Log a visit in the <strong>New visit</strong> tab first, or enter an encounter ID below.
          </Banner>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {encounters.length > 0 ? (
            <Select
              label="Facility encounter"
              required
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
              options={encounters.map((enc) => ({
                value: enc.encounter_id,
                label: `${enc.visit_type} · ${enc.department} (${enc.encounter_id.slice(0, 12)}…)`,
              }))}
            />
          ) : (
            <Input
              label="Encounter ID"
              required
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
              placeholder="enc_..."
            />
          )}
          <Select
            label="Test to order"
            required
            value={testCode}
            onChange={(e) => setTestCode(e.target.value)}
            options={visibleCatalog.map((item) => ({
              value: item.code,
              label: `${item.displayName}${item.category === "demo_edge_case" ? "" : ` (${item.code})`}`,
            }))}
          />

          <Input
            label="Clinical indication (optional)"
            autoComplete="off"
            value={indication}
            onChange={(e) => setIndication(e.target.value)}
            placeholder="Example: Routine pre-op review or persistent fever"
            hint="Adding an indication improves matching"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            loading={checking}
            leftIcon={<FlaskConical className="h-4 w-4" />}
          >
            Request test
          </Button>
          {slowNotice && checking && (
            <Button variant="secondary" onClick={handleProceedManually}>
              Proceed with order without waiting
            </Button>
          )}
        </div>
      </form>

      {checking && (
        <div
          aria-live="polite"
          className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
        >
          <p className="text-sm font-medium text-[var(--ink)]">Checking authorized history…</p>
          {slowNotice && (
            <Banner tone="review">
              This is taking longer than expected. You can proceed with your clinical order now.
            </Banner>
          )}
          <Skeleton className="h-24 w-full" />
        </div>
      )}

      {!checking && matchResult && effectiveStatus && (
        <section aria-live="polite" className="space-y-4">
          <StatusBanner status={effectiveStatus} message={matchResult.message} />

          {/* Fixed guardrail line (Step 12.5) */}
          <p className="text-sm font-medium text-[var(--muted)]">
            Review the prior result. Repeat testing may be appropriate for new symptoms, monitoring
            or insufficient evidence.
          </p>

          {matchResult.candidates.length > 0 && (
            <div className="space-y-4">
              {matchResult.candidates.map((cand) => (
                <CandidateCard
                  key={cand.result_id}
                  candidate={cand}
                  highlightLimitations={effectiveStatus === "REVIEW_REQUIRED"}
                  onSelectOutcome={(selected, outcome) =>
                    setActiveDecisionTarget({ candidate: selected, initialOutcome: outcome })
                  }
                />
              ))}
            </div>
          )}

          {/* Direct friction-free ordering action when abstaining, empty, or unavailable */}
          {(effectiveStatus === "INSUFFICIENT_CONTEXT" ||
            effectiveStatus === "NO_MATCH_IN_AUTHORIZED_RECORDS" ||
            effectiveStatus === "SERVICE_UNAVAILABLE") && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={handleProceedManually}>
                Proceed with clinical order
              </Button>
              {currentOrder && !activeDecisionTarget && (
                <Button
                  variant="secondary"
                  onClick={() => setActiveDecisionTarget({ initialOutcome: null })}
                >
                  Record clinician decision
                </Button>
              )}
            </div>
          )}

          {manualProceeded && (
            <Banner tone="info" title="Manual clinical workflow">
              {currentOrder
                ? `Proposed order ${currentOrder.order_id} is saved. Staff must arrange any testing through the clinical workflow.`
                : "No order was confirmed saved in ILERA. Staff must document and arrange testing through the manual workflow."}
            </Banner>
          )}

          {activeDecisionTarget && currentOrder && (
            <DecisionForm
              key={`${currentOrder.order_id}_${activeDecisionTarget.candidate?.result_id ?? "none"}_${activeDecisionTarget.initialOutcome ?? "open"}`}
              orderId={currentOrder.order_id}
              testName={currentOrder.test_name}
              selectedResultId={activeDecisionTarget.candidate?.result_id}
              initialOutcome={activeDecisionTarget.initialOutcome}
            />
          )}
        </section>
      )}
    </div>
  );
}
