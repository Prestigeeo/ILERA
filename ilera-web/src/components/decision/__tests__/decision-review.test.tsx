import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@/components/ui";
import { DecisionReview } from "../DecisionReview";
import { correctDecision, getDecisionHistory, reverseDecision, submitDecision } from "@/lib/api/endpoints";
import type { DecisionRecord } from "@/types/domain";

vi.mock("@/lib/api/endpoints", () => ({
  getDecisionHistory: vi.fn(), reverseDecision: vi.fn(), correctDecision: vi.fn(), submitDecision: vi.fn(),
}));

const record: DecisionRecord = {
  decision_id: "decision-1", order_id: "order-1", outcome: "DEFERRED", reason: "Awaiting review",
  actor_id: "staff-1", facility_id: "facility-1", decided_at: "2026-11-29T12:00:00Z", active: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getDecisionHistory).mockResolvedValue({ decisions: [record], changes: [] });
});

async function openHistory() {
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><DecisionReview /></ToastProvider></QueryClientProvider>);
  await user.type(screen.getByLabelText("Saved order ID"), "order-1");
  await user.click(screen.getByRole("button", { name: "Load decision history" }));
  await screen.findByText("Active: DEFERRED");
  return user;
}

it("retains the reversal idempotency key after a network failure and removes active state on success", async () => {
  vi.mocked(reverseDecision).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    change_id: "change-1", decision_id: "decision-1", reversed: true,
  });
  const user = await openHistory();
  const button = screen.getByRole("button", { name: "Reverse decision and remove impact" });
  expect(button).toBeDisabled();
  await user.type(screen.getByLabelText(/Reason for correction/), "Recorded on wrong order");
  await user.click(button);
  await screen.findByText(/Could not reverse/);
  await user.click(button);
  await screen.findByText(/Decision reversed/);
  expect(reverseDecision).toHaveBeenCalledTimes(2);
  expect(vi.mocked(reverseDecision).mock.calls[0]).toEqual(vi.mocked(reverseDecision).mock.calls[1]);
  expect(screen.getByText("History only: DEFERRED")).toBeInTheDocument();
});

it("uses the correction endpoint and retains the previous decision in history", async () => {
  vi.mocked(correctDecision).mockResolvedValue({ ...record, decision_id: "decision-2", reason: "Awaiting updated information" });
  const user = await openHistory();
  await user.type(screen.getByLabelText(/Reason for correction/), "Clarify the deferred reason");
  await user.click(screen.getByRole("button", { name: "Correct decision" }));
  await user.type(screen.getByLabelText(/Short reason/), "Awaiting updated information");
  await user.click(screen.getByRole("button", { name: "Save decision" }));
  await screen.findByText("decision-2");
  expect(submitDecision).not.toHaveBeenCalled();
  expect(correctDecision).toHaveBeenCalledWith("decision-1", expect.objectContaining({
    order_id: "order-1", outcome: "DEFERRED", reason: "Awaiting updated information",
  }), "Clarify the deferred reason", expect.any(String));
  expect(screen.getByText("History only: DEFERRED")).toBeInTheDocument();
});
