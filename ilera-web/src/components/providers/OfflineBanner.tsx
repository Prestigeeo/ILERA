"use client";

import React, { useEffect, useState } from "react";
import { Banner } from "@/components/ui";

export function OfflineBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const syncStatus = () => {
      setOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    };
    syncStatus();
    window.addEventListener("online", syncStatus);
    window.addEventListener("offline", syncStatus);
    return () => {
      window.removeEventListener("online", syncStatus);
      window.removeEventListener("offline", syncStatus);
    };
  }, []);

  if (!offline) return null;

  return (
    <div className="no-print border-b border-[var(--line)] bg-[var(--chalk)] px-4 py-3">
      <div className="mx-auto max-w-6xl">
        <Banner tone="unavailable" title="Connection lost">
          You can continue with the manual clinical workflow. ILERA cannot verify records offline.
        </Banner>
      </div>
    </div>
  );
}
