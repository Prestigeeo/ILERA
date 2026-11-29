"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Camera, CameraOff, QrCode } from "lucide-react";
import { Banner, Button } from "@/components/ui";

export interface QrScannerProps {
  onScan: (cardRef: string) => void;
  onFallbackToManual: () => void;
  disabled?: boolean;
}

const DEBOUNCE_MS = 2000;
const SHOW_DEMO_SCANS =
  process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEMO_MODE === "true";

interface ScannerController {
  stop: () => Promise<void>;
  clear: () => void;
}

export function QrScanner({ onScan, onFallbackToManual, disabled }: QrScannerProps) {
  const containerId = useId().replace(/:/g, "");
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const scannerRef = useRef<ScannerController | null>(null);
  const lastReadRef = useRef<{ value: string; at: number } | null>(null);

  const stopCamera = async () => {
    const active = scannerRef.current;
    scannerRef.current = null;
    setScanning(false);
    if (active) {
      try {
        await active.stop();
      } catch {
        // Ignore already-stopped camera errors.
      }
      try {
        active.clear();
      } catch {
        // Ignore clear errors.
      }
    }
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleDecoded = (rawText: string) => {
    const cleaned = rawText.trim();
    if (!cleaned) return;
    const now = Date.now();
    if (
      lastReadRef.current &&
      lastReadRef.current.value === cleaned &&
      now - lastReadRef.current.at < DEBOUNCE_MS
    ) {
      return;
    }
    lastReadRef.current = { value: cleaned, at: now };
    void stopCamera();
    onScan(cleaned);
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera is not available on this device or browser context. Use manual Health ID entry instead."
      );
      onFallbackToManual();
      return;
    }

    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      setScanning(true);
      const html5Qr = new Html5Qrcode(containerId);
      scannerRef.current = html5Qr;
      await html5Qr.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => handleDecoded(decodedText),
        () => {
          // Per-frame scan misses are expected; ignore silently.
        }
      );
    } catch {
      await stopCamera();
      setCameraError(
        "Camera permission was denied or no camera was detected. Use manual Health ID entry below."
      );
      onFallbackToManual();
    }
  };

  return (
    <div className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-lg font-semibold text-[var(--ink)]">Scan physical health card</h2>
          <p className="text-sm text-[var(--muted)]">
            Camera permission is requested only when you click Start scanning.
          </p>
        </div>

        {!scanning ? (
          <Button
            variant="primary"
            disabled={disabled}
            leftIcon={<Camera className="h-4 w-4" />}
            onClick={() => void handleStartCamera()}
          >
            Start scanning
          </Button>
        ) : (
          <Button
            variant="secondary"
            leftIcon={<CameraOff className="h-4 w-4" />}
            onClick={() => void stopCamera()}
          >
            Stop camera
          </Button>
        )}
      </div>

      {cameraError && (
        <Banner tone="review" title="Camera unavailable">
          {cameraError}
        </Banner>
      )}

      <div
        id={containerId}
        className={`overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--chalk)] ${
          scanning ? "min-h-[260px]" : "flex min-h-[140px] items-center justify-center p-6"
        }`}
      >
        {!scanning && (
          <div className="flex flex-col items-center gap-2 text-center text-sm text-[var(--muted)]">
            <QrCode className="h-8 w-8 text-[var(--ink)]/50" aria-hidden="true" />
            <span>Position the back of the ILERA card 20–30 cm from the camera.</span>
          </div>
        )}
      </div>

      {SHOW_DEMO_SCANS && (
        <div className="space-y-2 border-t border-[var(--line)] pt-4">
          <div className="text-xs font-semibold text-[var(--muted)]">
            Simulate physical QR scan (synthetic demo)
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() => handleDecoded("crd_syn_active_001")}
            >
              Scan active card (Amara)
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() => handleDecoded("crd_syn_revoked_002")}
            >
              Scan revoked card (Chidi)
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => handleDecoded("crd_unknown_999")}
            >
              Scan unrecognised card
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
