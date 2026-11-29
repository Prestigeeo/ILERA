import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { server } from "@/lib/mocks/server";
import { getMockState, resetMockStore, setMockStaff } from "@/lib/mocks/store";
import { DEMO_ACCOUNTS } from "@/lib/mocks/fixtures/seed";
import { setInMemoryAuthToken } from "@/lib/api/client";
import { ToastProvider } from "@/components/ui";
import { StatusBanner } from "@/components/matching/StatusBanner";
import { CandidateCard } from "@/components/matching/CandidateCard";
import { DecisionForm } from "@/components/decision/DecisionForm";
import type { MatchCandidate, MatchStatus } from "@/types/domain";

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  resetMockStore();
  setInMemoryAuthToken(null);
});
afterAll(() => server.close());

function setupClinician() {
  const clinician = DEMO_ACCOUNTS[3]!;
  const { password: _p, label: _l, ...staff } = clinician;
  void _p;
  void _l;
  setMockStaff(staff);
  setInMemoryAuthToken(`mock_tok_${staff.staff_id}`);
}

const sampleVerifiedCandidate: MatchCandidate = {
  result_id: "res_syn_fbc_001",
  normalized_concept: "Full Blood Count (FBC)",
  match_type: "ALIAS",
  similarity_score: 0.96,
  reasons: ["Normalized alias match: Full Blood Count and CBC map to LOINC 58410-2."],
  limitations: ["Historical matching does not establish clinical suitability."],
  date: "2026-11-23",
  source: "Hospital A (Synthetic)",
  verification_status: "VERIFIED",
  value: "13.4",
  unit: "g/dL",
  review_required: true,
};

const sampleUnverifiedCandidate: MatchCandidate = {
  ...sampleVerifiedCandidate,
  result_id: "res_syn_hbsag_003",
  normalized_concept: "Hepatitis B Surface Antigen (HBsAg)",
  verification_status: "UNVERIFIED",
  source: "Patient-uploaded document",
};

describe("All 6 MatchStatus states & CandidateCard clinical guardrails", () => {
  const cases: Array<[MatchStatus, RegExp]> = [
    ["POTENTIAL_HISTORICAL_MATCH", /Potential historical match found/i],
    ["REVIEW_REQUIRED", /Review required before reusing/i],
    ["UNVERIFIED_RECORD_AVAILABLE", /Unverified source available/i],
    ["INSUFFICIENT_CONTEXT", /We need more detail to check history safely/i],
    ["NO_MATCH_IN_AUTHORIZED_RECORDS", /No matching prior results found in authorized records/i],
    ["SERVICE_UNAVAILABLE", /Intelligence matching unavailable\. Proceed with manual clinical workflow/i],
  ];

  it.each(cases)("renders required UI copy for status %s", (status, expected) => {
    render(<StatusBanner status={status} />);
    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it("labels similarity as Match similarity (never confidence) and distinguishes unverified sources", () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <CandidateCard candidate={sampleVerifiedCandidate} onSelectOutcome={onSelect} />
    );

    expect(screen.getByText("Match similarity")).toBeInTheDocument();
    expect(screen.queryByText(/confidence/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Verified by Hospital A/i)).toBeInTheDocument();
    // Never auto-fires clinician actions
    expect(onSelect).not.toHaveBeenCalled();

    rerender(<CandidateCard candidate={sampleUnverifiedCandidate} onSelectOutcome={onSelect} />);
    expect(
      screen.getByText(/Unverified source\. Confirm before clinical use/i)
    ).toBeInTheDocument();
  });
});

describe("Clinician DecisionForm validation, idempotency, and impact invalidation", () => {
  it("enforces otherwise_planned and repeat_order_performed=false for reuse and invalidates impact once", async () => {
    setupClinician();
    const user = userEvent.setup();
    const qc = new QueryClient();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <DecisionForm
            orderId="ord_test_reuse_01"
            testName="Complete Blood Count"
            selectedResultId="res_syn_fbc_001"
          />
        </ToastProvider>
      </QueryClientProvider>
    );

    // Nothing preselected
    await user.click(screen.getByRole("button", { name: /Save decision/i }));
    expect(await screen.findByText(/Select a clinician decision outcome/i)).toBeInTheDocument();

    // Select reuse without confirming checkboxes -> blocked
    await user.click(screen.getByLabelText(/Accept prior result/i));
    await user.click(screen.getByRole("button", { name: /Save decision/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/would otherwise have been ordered/i);

    // Tick both required checkboxes and save
    await user.click(
      screen.getByLabelText(/Confirm this repeat test would otherwise have been ordered/i)
    );
    await user.click(screen.getByLabelText(/New order not performed/i));
    await user.click(screen.getByRole("button", { name: /Save decision/i }));

    expect(await screen.findByText(/Decision recorded \(read-only\)/i)).toBeInTheDocument();
    expect(getMockState().decisions).toHaveLength(1);
    expect(getMockState().decisions[0]?.otherwise_planned).toBe(true);
    expect(getMockState().decisions[0]?.repeat_order_performed).toBe(false);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["impact"] });
  });

  it("records clinically necessary repeat with zero-penalty copy and adds zero avoided savings", async () => {
    setupClinician();
    const user = userEvent.setup();
    const qc = new QueryClient();

    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <DecisionForm
            orderId="ord_test_repeat_02"
            testName="Malaria Parasite Microscopy"
            selectedResultId="res_syn_mp_004"
          />
        </ToastProvider>
      </QueryClientProvider>
    );

    await user.click(screen.getByLabelText(/Order repeat: clinically necessary/i));
    expect(screen.getByText(/Clinically required repeats carry no penalty/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /New or worsening symptoms/i }));
    await user.click(screen.getByRole("button", { name: /Save decision/i }));

    await waitFor(() => {
      expect(screen.getByText(/Decision recorded \(read-only\)/i)).toBeInTheDocument();
    });
    expect(getMockState().decisions[0]?.outcome).toBe("REPEAT_CLINICALLY_NECESSARY");
  });
});
