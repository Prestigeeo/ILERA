"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getAccessRequest } from "@/lib/api/endpoints";
import { ApprovalForm } from "@/components/access/ApprovalForm";
import { IleraLogo } from "@/components/brand/IleraLogo";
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
      <header className="mb-6 space-y-2 border-b border-[var(--line)] pb-4">
        <IleraLogo size="sm" />
        <h1 className="pt-1 text-2xl font-semibold text-[var(--ink)]">Record access request</h1>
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
