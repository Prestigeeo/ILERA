"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/lib/auth/session";
import { getDefaultRouteForRole } from "@/lib/auth/roles";
import { DEMO_ACCOUNTS } from "@/lib/mocks/fixtures/seed";
import { Banner, Button, Input } from "@/components/ui";
import { IleraLogo } from "@/components/brand/IleraLogo";

const SHOW_DEMO_SWITCHER = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { signIn } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reason = searchParams.get("reason");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await signIn(email.trim(), password);
      router.replace(getDefaultRouteForRole(signedIn.role));
    } catch {
      // Never hint whether email or password was wrong.
      setError("Check your email or password.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoSignIn = async (demoEmail: string, demoPassword: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await signIn(demoEmail, demoPassword);
      router.replace(getDefaultRouteForRole(signedIn.role));
    } catch {
      setError("Check your email or password.");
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
        aria-labelledby="signin-heading"
        className="space-y-5 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7 shadow-[0_8px_24px_rgba(14,47,42,0.06)]"
      >
        <div className="space-y-1">
          <h1 id="signin-heading" className="text-2xl font-semibold text-[var(--ink)]">
            Staff sign in
          </h1>
          <p className="text-sm text-[var(--muted)]">
            {SHOW_DEMO_SWITCHER
              ? "Demo environment — not for real patient data."
              : "Sign in with your facility credentials to access your role workspace."}
          </p>
        </div>

        {reason === "session_ended" && (
          <Banner tone="review" title="Session ended">
            Your session ended. Sign in again.
          </Banner>
        )}
        {reason === "idle_timeout" && (
          <Banner tone="info" title="Signed out for privacy">
            You were signed out after 15 minutes of inactivity. Sign in again to continue.
          </Banner>
        )}
        {error && (
          <Banner tone="danger" onDismiss={() => setError(null)}>
            {error}
          </Banner>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input
            label="Work email"
            type="email"
            name="email"
            autoComplete="username"
            autoFocus
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@hospital.org"
          />

          <div className="relative">
            <Input
              label="Password"
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pr-12"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-1.5 bottom-0.5 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[6px] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <Button type="submit" variant="primary" loading={submitting} className="w-full">
            Sign in
          </Button>
        </form>

        {SHOW_DEMO_SWITCHER && (
          <div className="space-y-3 border-t border-[var(--line)] pt-5">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              Demo accounts
            </h2>
            <div className="grid gap-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.staff_id}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDemoSignIn(acct.email, acct.password)}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] px-3 py-2 text-left text-sm hover:border-[var(--primary)] hover:bg-[var(--surface)] cursor-pointer disabled:opacity-60"
                >
                  <span className="font-medium text-[var(--ink)]">{acct.label}</span>
                  <span className="font-mono text-xs text-[var(--muted)]">{acct.email}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <p className="mt-5 text-center text-sm text-[var(--muted)]">
        Are you a patient?{" "}
        <Link
          href="/patient/login"
          className="font-semibold text-[var(--primary)] hover:underline"
        >
          Sign in to the Patient Portal
        </Link>
      </p>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center p-6">
          <p className="text-sm text-[var(--muted)]">Loading sign in…</p>
        </main>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
