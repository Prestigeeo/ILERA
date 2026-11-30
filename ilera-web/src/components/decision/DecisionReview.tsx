"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getDecisionHistory, reverseDecision } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { generateUuid } from "@/lib/format/ids";
import { Banner, Button, Input, Textarea } from "@/components/ui";
import { DecisionForm } from "./DecisionForm";
import type { DecisionRecord } from "@/types/domain";

export function DecisionReview() {
  const queryClient = useQueryClient();
  const [orderId, setOrderId] = useState("");
  const [history, setHistory] = useState<DecisionRecord[]>([]);
  const [editing, setEditing] = useState<DecisionRecord | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  const active = history.find((item) => item.active);

  async function loadHistory() {
    setBusy(true);
    setMessage("");
    setHistory([]);
    setEditing(null);
    try {
      const result = await getDecisionHistory(orderId.trim());
      setHistory(result.decisions);
      if (!result.decisions.length) setMessage("No decisions have been recorded for this order.");
    } catch (err) {
      setMessage(isApiError(err) ? err.message : "Could not load decision history.");
    } finally { setBusy(false); }
  }

  async function reverse() {
    if (!active || reason.trim().length < 3 || busy) return;
    const fingerprint = JSON.stringify([active.decision_id, reason.trim()]);
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: generateUuid() };
    setBusy(true);
    setMessage("");
    try {
      await reverseDecision(active.decision_id, reason.trim(), pending.current.key);
      setHistory(history.map((item) => item.decision_id === active.decision_id ? { ...item, active: false } : item));
      setEditing(null);
      setMessage("Decision reversed. Its impact is removed. Run matching again before recording new reuse.");
      await queryClient.invalidateQueries({ queryKey: ["impact"] });
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
    } catch (err) {
      setMessage(isApiError(err) ? err.message : "Could not reverse the decision. Retry with the same reason.");
    } finally { setBusy(false); }
  }

  return (
    <section className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(14,47,42,0.04)]">
      <h3 className="text-lg font-semibold text-[var(--ink)]">Review or amend a saved decision</h3>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <Input
            label="Saved order ID"
            value={orderId}
            disabled={busy}
            placeholder="ord_..."
            onChange={(e) => {
              setOrderId(e.target.value);
              setHistory([]);
              setEditing(null);
              if (message) setMessage("");
            }}
          />
        </div>
        <Button disabled={!orderId.trim() || busy} loading={busy} onClick={() => void loadHistory()}>
          Load decision history
        </Button>
        {(orderId || message || history.length > 0) && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setOrderId("");
              setHistory([]);
              setEditing(null);
              setReason("");
              setMessage("");
            }}
          >
            Clear
          </Button>
        )}
      </div>
      {message && (
        <Banner tone="info" onDismiss={() => setMessage("")}>
          {message}
        </Banner>
      )}
      {history.map((item) => (
        <div key={item.decision_id} className="border-t border-[var(--line)] pt-3 text-sm">
          <p>{item.active ? "Active" : "History only"}: {item.outcome}</p>
          <p>{item.reason}</p>
          <p className="font-mono">{item.decision_id}</p>
        </div>
      ))}
      {active && <>
        <Textarea label="Reason for correction or reversal" value={reason} onChange={(e) => setReason(e.target.value)} required />
        <div className="flex gap-3">
          <Button disabled={busy || reason.trim().length < 3} onClick={() => setEditing(active)}>Correct decision</Button>
          <Button variant="secondary" disabled={busy || reason.trim().length < 3} onClick={() => void reverse()}>Reverse decision and remove impact</Button>
        </div>
      </>}
      {editing && <DecisionForm
        key={editing.decision_id}
        orderId={editing.order_id}
        testName="Saved order"
        selectedResultId={editing.result_id ?? undefined}
        initialOutcome={editing.outcome}
        correction={{ decisionId: editing.decision_id, reason }}
        onSaved={(record) => {
          setHistory((items) => [record, ...items.map((item) => ({ ...item, active: false }))]);
          setEditing(null);
          void queryClient.invalidateQueries({ queryKey: ["audit"] });
        }}
      />}
    </section>
  );
}
