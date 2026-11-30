"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clock, Lock } from "lucide-react";
import { formatCountdown } from "@/lib/format/date";
import { revokeGrant } from "@/lib/api/endpoints";
import { Badge, Banner, Button } from "@/components/ui";
import type { AccessGrant } from "@/types/domain";

export interface GrantTimerProps {
  grant: AccessGrant;
  onExpiredOrRevoked: (reason: "EXPIRED" | "REVOKED") => void;
}

export function computeRemainingSeconds(
  expiresAtIso: string | null,
  serverOffsetMs: number,
  nowMs: number = Date.now()
): number {
  if (!expiresAtIso) return 0;
  const expiresMs = new Date(expiresAtIso).getTime();
  if (Number.isNaN(expiresMs)) return 0;
  const adjustedNow = nowMs + serverOffsetMs;
  return Math.max(0, Math.ceil((expiresMs - adjustedNow) / 1000));
}

export function GrantTimer({ grant, onExpiredOrRevoked }: GrantTimerProps) {
  const serverOffsetMs = useMemo(() => {
    if (!grant.server_time) return 0;
    const serverMs = new Date(grant.server_time).getTime();
    return Number.isNaN(serverMs) ? 0 : serverMs - Date.now();
  }, [grant.server_time]);

  const [remaining, setRemaining] = useState<number>(() =>
    computeRemainingSeconds(grant.expires_at, serverOffsetMs)
  );
  const [revoking, setRevoking] = useState(false);
  const expiredFiredRef = useRef(false);

  useEffect(() => {
    expiredFiredRef.current = false;
    const tick = () => {
      const next = computeRemainingSeconds(grant.expires_at, serverOffsetMs);
      setRemaining(next);
      if (next <= 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpiredOrRevoked("EXPIRED");
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [grant.expires_at, grant.grant_id, serverOffsetMs, onExpiredOrRevoked]);

  const handleEndAccess = async () => {
    setRevoking(true);
    try {
      await revokeGrant(grant.grant_id);
    } catch {
      // Lock locally even if network fails.
    } finally {
      setRevoking(false);
      onExpiredOrRevoked("REVOKED");
    }
  };

  const isLow = remaining > 0 && remaining <= 60;

  return (
    <div className="space-y-2" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge
            tone={grant.is_emergency ? "danger" : isLow ? "review" : "verified"}
            icon={<Clock className="h-3.5 w-3.5" />}
          >
            {grant.is_emergency ? "Emergency access" : "Access active"} ·{" "}
            <span className="font-mono">{formatCountdown(remaining)}</span>
          </Badge>
          <span className="text-[var(--ink)]">
            <strong>Purpose:</strong>{" "}
            {grant.is_emergency && grant.emergency_reason ? grant.emergency_reason : grant.purpose}
          </span>
          <span className="text-[var(--muted)]">
            Scope: {grant.scope.map((s) => (s === "DIAGNOSTIC_RESULTS" ? "Diagnostic results" : "Demographics")).join(", ")}
          </span>
        </div>

        <Button
          variant="secondary"
          size="sm"
          loading={revoking}
          leftIcon={<Lock className="h-4 w-4" />}
          onClick={() => void handleEndAccess()}
        >
          End access now
        </Button>
      </div>

      {isLow && (
        <Banner tone="review" title="Access ending in under 1 minute">
          Patient access expires in <strong className="font-mono">{formatCountdown(remaining)}</strong>. Save any in-progress form or request renewed approval.
        </Banner>
      )}
    </div>
  );
}
