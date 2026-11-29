"use client";

import React from "react";
import { AlertCircle, AlertTriangle, Info, WifiOff } from "lucide-react";

export type BannerTone = "info" | "review" | "danger" | "unavailable";

export interface BannerProps {
  tone: BannerTone;
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

const BANNER_STYLES: Record<BannerTone, string> = {
  info: "bg-[var(--primary-soft)] border-[var(--primary)]/30 text-[var(--ink)]",
  review: "bg-[var(--review-soft)] border-[var(--review)]/40 text-[var(--ink)]",
  danger: "bg-[var(--danger-soft)] border-[var(--danger)]/40 text-[var(--ink)]",
  unavailable: "bg-[var(--chalk)] border-[var(--line)] text-[var(--ink)]",
};

const ICON_COLOR: Record<BannerTone, string> = {
  info: "text-[var(--primary)]",
  review: "text-[var(--review)]",
  danger: "text-[var(--danger)]",
  unavailable: "text-[var(--muted)]",
};

function BannerIcon({ tone }: { tone: BannerTone }) {
  const cls = `h-5 w-5 shrink-0 mt-0.5 ${ICON_COLOR[tone]}`;
  switch (tone) {
    case "info":
      return <Info className={cls} aria-hidden="true" />;
    case "review":
      return <AlertTriangle className={cls} aria-hidden="true" />;
    case "danger":
      return <AlertCircle className={cls} aria-hidden="true" />;
    case "unavailable":
      return <WifiOff className={cls} aria-hidden="true" />;
  }
}

export function Banner({ tone, title, children, action, className = "" }: BannerProps) {
  const role = tone === "danger" || tone === "review" ? "alert" : "status";

  return (
    <div
      role={role}
      aria-live={role === "alert" ? "assertive" : "polite"}
      className={`flex flex-col gap-3 rounded-[12px] border p-4 sm:flex-row sm:items-start sm:justify-between ${BANNER_STYLES[tone]} ${className}`}
    >
      <div className="flex items-start gap-3">
        <BannerIcon tone={tone} />
        <div className="space-y-1 text-[15px]">
          {title && <p className="font-semibold text-[var(--ink)]">{title}</p>}
          <div className="text-[var(--ink)]">{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
