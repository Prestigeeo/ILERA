"use client";

import React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";

export type BadgeTone = "verified" | "review" | "unverified" | "danger" | "neutral";

export interface BadgeProps {
  tone: BadgeTone;
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

const TONE_STYLES: Record<BadgeTone, string> = {
  verified: "bg-[var(--verified-soft)] text-[var(--verified)] border border-[var(--verified)]/30",
  review: "bg-[var(--review-soft)] text-[var(--review)] border border-[var(--review)]/30",
  unverified:
    "bg-[var(--unverified-soft)] text-[var(--unverified)] border border-[var(--unverified)]/40 border-dashed",
  danger: "bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/30",
  neutral: "bg-[var(--chalk)] text-[var(--ink)] border border-[var(--line)]",
};

function DefaultToneIcon({ tone }: { tone: BadgeTone }) {
  switch (tone) {
    case "verified":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "review":
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "unverified":
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "danger":
      return <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "neutral":
      return <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

/**
 * Always renders icon + text — never relies on colour alone.
 */
export function Badge({ tone, children, icon, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-xs font-semibold leading-tight ${TONE_STYLES[tone]} ${className}`}
    >
      {icon ?? <DefaultToneIcon tone={tone} />}
      <span>{children}</span>
    </span>
  );
}
