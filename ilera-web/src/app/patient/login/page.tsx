"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { patientLogin } from "@/lib/api/endpoints";
import { isApiError } from "@/lib/api/errors";
import { normalizeHealthId } from "@/lib/format/ids";
import { IleraLogo } from "@/components/brand/IleraLogo";
import { Banner, Button, Input } from "@/components/ui";

export default function PatientLoginPage() {
  const router = useRouter();
  const [healthId, setHealthId] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = normalizeHealthId(healthId);
    if (!normalized || !dob || phone.trim().length < 4) {
      setError("Enter your Health ID, date of birth, and phone number (or last 4 digits).");
      return;
    }
    setSubmitting(true);
    try {
      await patientLogin({
        health_id: normalized,
        dob,
        phone: phone.trim(),
      });
      router.replace("/patient/portal");
    } catch (err) {
      setError(
        isApiError(err)
          ? err.message
          : "Check your Health ID, date of birth, or phone number."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 space-y-2">
        <IleraLogo size="lg" />
        <p className="text-[15px] text-[var(--muted)]">
          One patient. One card. Connected care.
        </p>
      </div>

      <section
        aria-labelledby="patient-signin-heading"
        className="space-y-5 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7 shadow-[0_8px_24px_rgba(14,47,42,0.06)]"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wider text-[var(--verified)] uppercase">
            Patient Portal
          </p>
          <h1 id="patient-signin-heading" className="text-2xl font-semibold text-[var(--ink)]">
            Patient sign in
          </h1>
          <p className="text-sm text-[var(--muted)]">
            View your health card, visits, lab reports, and approve hospital access requests.
          </p>
        </div>

        {error && (
          <Banner tone="danger" onDismiss={() => setError(null)}>
            {error}
          </Banner>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input
            label="ILERA Health ID"
            mono
            required
            autoFocus
            autoComplete="off"
            value={healthId}
            onChange={(e) => setHealthId(e.target.value.toUpperCase())}
            placeholder="ILR-XXXX-XXXX"
          />

          <Input
            label="Date of birth"
            type="date"
            required
            value={dob}
            onChange={(e) => setDob(e.target.value)}
          />

          <Input
            label="Phone number (or last 4 digits)"
            required
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 0801-234-5678 or 5678"
          />

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            className="w-full"
          >
            Sign in to Patient Portal
          </Button>
        </form>
      </section>

      <p className="mt-5 text-center text-sm text-[var(--muted)]">
        Hospital staff?{" "}
        <Link href="/login" className="font-semibold text-[var(--primary)] hover:underline">
          Staff sign in
        </Link>
      </p>
    </main>
  );
}
