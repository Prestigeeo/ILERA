import React from "react";

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
      {icon && (
        <div className="flex h-10 w-10 items-center justify-center rounded-[6px] bg-[var(--chalk)] text-[var(--muted)]" aria-hidden="true">
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-[var(--ink)]">{title}</h3>
        <p className="text-[15px] text-[var(--muted)]">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
