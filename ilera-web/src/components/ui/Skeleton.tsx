import React from "react";

export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = "h-5 w-full" }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-[6px] bg-[var(--line)]/70 ${className}`}
    />
  );
}
