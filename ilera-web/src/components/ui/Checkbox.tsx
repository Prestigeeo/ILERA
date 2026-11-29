"use client";

import React, { useId } from "react";

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  hint?: string;
  error?: string;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, hint, error, id, className = "", ...props },
  ref
) {
  const generatedId = useId();
  const checkboxId = id ?? generatedId;
  const hintId = hint ? `${checkboxId}-hint` : undefined;
  const errorId = error ? `${checkboxId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={checkboxId}
        className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2 text-[15px] text-[var(--ink)]"
      >
        <input
          ref={ref}
          id={checkboxId}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`mt-0.5 h-5 w-5 shrink-0 rounded-[4px] border border-[var(--line)] accent-[var(--primary)] ${className}`}
          {...props}
        />
        <span className="flex flex-col">
          <span className="font-medium leading-snug">{label}</span>
          {hint && (
            <span id={hintId} className="mt-0.5 text-sm text-[var(--muted)]">
              {hint}
            </span>
          )}
        </span>
      </label>
      {error && (
        <p id={errorId} role="alert" className="pl-8 text-sm font-medium text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
});
