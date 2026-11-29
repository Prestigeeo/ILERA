"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getAccessRequest } from "@/lib/api/endpoints";
import { ApprovalForm } from "@/components/access/ApprovalForm";
import { Banner, Skeleton } from "@/components/ui";
import type { AccessGrant } from "@/types/domain";

export default function PatientApprovePage() {
  const params = useParams<{ requestId: string }>();
  const requestId = decodeURIComponent(params.requestId ?? "");

  const [request, setRequest] = useState<AccessGrant | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!requestId) return;
    let active = true;
    getAccessRequest(requestId)
      .then((res) => {
        if (active) setRequest(res);
      })
      .catch(() => {
        if (active) setError("We could not find that access request. It may have expired.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestId]);

  return (
    <main className="mx-auto min-h-screen max-w-md px-4 py-6">
      <header className="mb-6 space-y-1 border-b border-[var(--line)] pb-4">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--ink)] font-display text-xs font-bold text-white">
            IL
          </span>
          <span className="font-display text-lg font-bold text-[var(--ink)]">ILERA</span>
        </div>
        <h1 className="pt-1 text-2xl font-semibold text-[var(--ink)]">Record access request</h1>
        <p className="text-sm text-[var(--muted)]">
          Simulated approval for synthetic data only. Open this screen in the requesting staff member’s signed-in browser; this is not patient identity verification.
        </p>
      </header>

      {loading && (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {!loading && error && <Banner tone="danger">{error}</Banner>}

      {!loading && request && (
        <ApprovalForm request={request} onResolved={(updated) => setRequest(updated)} />
      )}
    </main>
  );
}
