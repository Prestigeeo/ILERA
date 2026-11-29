"use client";

import React, { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/lib/auth/session";
import { ToastProvider } from "@/components/ui";
import { AppErrorBoundary } from "./ErrorBoundary";
import { OfflineBanner } from "./OfflineBanner";

const USE_MOCKS = process.env.NEXT_PUBLIC_USE_MOCKS === "true";

let mswStartPromise: Promise<void> | null = null;

function ensureMocksStarted(): Promise<void> {
  if (!USE_MOCKS || typeof window === "undefined") {
    return Promise.resolve();
  }
  if (!mswStartPromise) {
    mswStartPromise = import("@/lib/mocks/browser")
      .then(({ worker }) =>
        worker.start({
          quiet: true,
        })
      )
      .then(() => undefined)
      .catch(() => undefined);
  }
  return mswStartPromise;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false, // GET retries with backoff are handled centrally in api/client.ts
            refetchOnWindowFocus: false,
            staleTime: 15_000,
          },
          mutations: {
            retry: false,
          },
        },
      })
  );

  const [mocksReady, setMocksReady] = useState(!USE_MOCKS);

  useEffect(() => {
    if (!USE_MOCKS) return;
    let mounted = true;
    ensureMocksStarted().finally(() => {
      if (mounted) setMocksReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  if (!mocksReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--chalk)] p-6">
        <p className="text-sm text-[var(--muted)]">Preparing ILERA workspace…</p>
      </div>
    );
  }

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <OfflineBanner />
            {children}
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
