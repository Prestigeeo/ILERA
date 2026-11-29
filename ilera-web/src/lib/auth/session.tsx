"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { login as apiLogin, logout as apiLogout, me as apiMe } from "@/lib/api/endpoints";
import { registerUnauthorizedHandler, setInMemoryAuthToken } from "@/lib/api/client";
import { Button, Dialog } from "@/components/ui";
import type { Staff } from "@/types/domain";

const IDLE_WARNING_MS = 14 * 60 * 1000;
const IDLE_LOGOUT_MS = 15 * 60 * 1000;

interface AuthContextValue {
  staff: Staff | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<Staff>;
  signOut: (reason?: string) => Promise<void>;
  clearClinicalCache: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [staff, setStaff] = useState<Staff | null>(null);
  const [loading, setLoading] = useState(true);
  const [idleWarningOpen, setIdleWarningOpen] = useState(false);

  const router = useRouter();
  const queryClient = useQueryClient();
  const warnTimerRef = useRef<number | null>(null);
  const logoutTimerRef = useRef<number | null>(null);

  const clearClinicalCache = useCallback(() => {
    queryClient.clear();
  }, [queryClient]);

  const signOut = useCallback(
    async (reason?: string) => {
      setIdleWarningOpen(false);
      try {
        await apiLogout();
      } catch {
        // Proceed with local cleanup even if backend is unreachable.
      }
      setInMemoryAuthToken(null);
      setStaff(null);
      queryClient.clear();
      const target = reason ? `/login?reason=${encodeURIComponent(reason)}` : "/login";
      router.replace(target);
    },
    [queryClient, router]
  );

  // Register global 401 handler
  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setInMemoryAuthToken(null);
      setStaff(null);
      queryClient.clear();
      router.replace("/login?reason=session_ended");
    });
    return () => registerUnauthorizedHandler(null);
  }, [queryClient, router]);

  // Restore active session via /auth/me on initial mount
  useEffect(() => {
    let active = true;
    apiMe()
      .then((res) => {
        if (!active) return;
        if (res.token) setInMemoryAuthToken(res.token);
        setStaff(res.staff);
      })
      .catch(() => {
        if (!active) return;
        setInMemoryAuthToken(null);
        setStaff(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 15-minute idle auto-logout with warning dialog at 14 minutes
  const resetIdleTimers = useCallback(() => {
    if (warnTimerRef.current) window.clearTimeout(warnTimerRef.current);
    if (logoutTimerRef.current) window.clearTimeout(logoutTimerRef.current);
    if (!staff) return;

    warnTimerRef.current = window.setTimeout(() => {
      setIdleWarningOpen(true);
    }, IDLE_WARNING_MS);

    logoutTimerRef.current = window.setTimeout(() => {
      void signOut("idle_timeout");
    }, IDLE_LOGOUT_MS);
  }, [staff, signOut]);

  useEffect(() => {
    if (!staff) return;
    resetIdleTimers();

    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "click", "touchstart"];
    const onActivity = () => {
      if (!idleWarningOpen) {
        resetIdleTimers();
      }
    };
    for (const evt of events) {
      window.addEventListener(evt, onActivity, { passive: true });
    }
    return () => {
      if (warnTimerRef.current) window.clearTimeout(warnTimerRef.current);
      if (logoutTimerRef.current) window.clearTimeout(logoutTimerRef.current);
      for (const evt of events) {
        window.removeEventListener(evt, onActivity);
      }
    };
  }, [staff, idleWarningOpen, resetIdleTimers]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<Staff> => {
      queryClient.clear();
      const res = await apiLogin({ email, password });
      if (res.token) {
        setInMemoryAuthToken(res.token);
      }
      setStaff(res.staff);
      return res.staff;
    },
    [queryClient]
  );

  return (
    <AuthContext.Provider value={{ staff, loading, signIn, signOut, clearClinicalCache }}>
      {children}
      <Dialog
        open={idleWarningOpen}
        onClose={() => {
          setIdleWarningOpen(false);
          resetIdleTimers();
        }}
        title="Session timing out soon"
        description="You have been inactive for 14 minutes. For patient privacy, you will be signed out in 1 minute."
        footer={
          <>
            <Button variant="secondary" onClick={() => void signOut("idle_timeout")}>
              Sign out now
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setIdleWarningOpen(false);
                resetIdleTimers();
              }}
            >
              Stay signed in
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-[var(--ink)]">
          Signing out clears all clinical data from memory.
        </p>
      </Dialog>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
