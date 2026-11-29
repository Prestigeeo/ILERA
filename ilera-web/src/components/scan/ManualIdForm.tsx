"use client";

import React, { useState } from "react";
import { Search } from "lucide-react";
import { isValidHealthId, normalizeHealthId } from "@/lib/format/ids";
import { Button, Input } from "@/components/ui";

export interface ManualIdFormProps {
  onLookup: (healthId: string) => void;
  loading?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function ManualIdForm({ onLookup, loading, inputRef }: ManualIdFormProps) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeHealthId(value);
    if (!isValidHealthId(normalized)) {
      setError("Enter a valid Health ID in the format ILR-XXXX-XXXX (for example, ILR-4829-K2M1).");
      return;
    }
    setError(null);
    onLookup(normalized);
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      autoComplete="off"
      className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
    >
      <div className="space-y-0.5">
        <h2 className="text-lg font-semibold text-[var(--ink)]">Manual Health ID lookup</h2>
        <p className="text-sm text-[var(--muted)]">
          Official fallback when the physical card is missing, damaged, or camera access is unavailable.
        </p>
      </div>

      <Input
        ref={inputRef}
        label="Health ID"
        mono
        required
        autoComplete="off"
        value={value}
        onChange={(e) => {
          setValue(e.target.value.toUpperCase());
          if (error) setError(null);
        }}
        placeholder="ILR-4829-K2M1"
        hint="Format: ILR-XXXX-XXXX"
        error={error ?? undefined}
      />

      <Button
        type="submit"
        variant="secondary"
        loading={loading}
        leftIcon={<Search className="h-4 w-4" />}
      >
        Look up patient
      </Button>
    </form>
  );
}
