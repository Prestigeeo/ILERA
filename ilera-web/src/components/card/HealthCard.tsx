"use client";

import React from "react";
import { QRCodeSVG } from "qrcode.react";
import { formatClinicalDate } from "@/lib/format/date";
import { IleraLogo } from "@/components/brand/IleraLogo";
import type { CardStatus } from "@/types/domain";

export interface HealthCardProps {
  side: "front" | "back";
  patientName: string;
  healthId: string;
  cardRef: string;
  issuerFacility: string;
  issuedAt: string;
  cardStatus: CardStatus;
  facePhotoData?: string | null;
}

/**
 * ISO/IEC 7810 ID-1 physical health card (85.6 mm × 54.0 mm).
 * QR encodes ONLY the opaque card_ref — never clinical data, demographics, or tokens.
 */
export function HealthCard({
  side,
  patientName,
  healthId,
  cardRef,
  issuerFacility,
  issuedAt,
  cardStatus,
  facePhotoData,
}: HealthCardProps) {
  const isRevoked = cardStatus === "REVOKED";

  if (side === "front") {
    return (
      <article
        aria-label={`ILERA health card front for ${patientName}`}
        data-testid="health-card-front"
        style={{ width: "85.6mm", height: "54mm" }}
        className="print-card-exact relative flex flex-col justify-between overflow-hidden rounded-[3.2mm] border border-[var(--ink)] bg-[var(--ink)] p-[4.5mm] text-white select-none"
      >
        {/* Subtle structural rule — crisp in colour and greyscale */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-0 h-full w-[1.5mm] bg-white/20"
        />

        <div className="flex items-start justify-between gap-2">
          <div>
            <IleraLogo size="sm" variant="inverted" />
            <p className="mt-1 text-[8px] font-medium tracking-wide text-white/75">
              One patient. One card. Connected care.
            </p>
          </div>
          {isRevoked && (
            <span className="rounded-[4px] border border-white bg-[var(--danger)] px-1.5 py-0.5 text-[8px] font-bold tracking-wider text-white uppercase">
              Revoked
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div>
              <div className="text-[7.5px] font-medium text-white/70">Patient name</div>
              <div className="font-display text-[14px] font-semibold leading-tight text-white truncate">
                {patientName}
              </div>
            </div>

            <div>
              <div className="text-[7.5px] font-medium text-white/70">Health ID</div>
              <div className="font-mono text-[13px] font-semibold tracking-[0.06em] text-white">
                {healthId}
              </div>
            </div>
          </div>

          {facePhotoData && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={facePhotoData}
              alt={`${patientName} portrait`}
              className="h-[16mm] w-[14mm] shrink-0 rounded-[2mm] border border-white/30 object-cover"
            />
          )}
        </div>

        <div className="flex items-end justify-between gap-2 border-t border-white/20 pt-1.5 text-[8px] text-white/85">
          <div className="min-w-0">
            <div className="text-[7px] text-white/65">Issued by</div>
            <div className="truncate font-medium">{issuerFacility}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-[7px] text-white/65">Issued</div>
            <div className="font-medium">{formatClinicalDate(issuedAt)}</div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      aria-label={`ILERA health card back for ${patientName}`}
      data-testid="health-card-back"
      style={{ width: "85.6mm", height: "54mm" }}
      className="print-card-exact relative flex flex-col justify-between overflow-hidden rounded-[3.2mm] border border-[var(--ink)] bg-[#FFFFFF] p-[4.5mm] text-[var(--ink)] select-none"
    >
      <div className="flex items-start justify-between gap-[3.5mm]">
        {/* High-contrast white quiet-zone QR block (>= 22mm square, ECC level M) */}
        <div className="flex shrink-0 flex-col items-center rounded-[2mm] border border-[var(--ink)]/20 bg-white p-[1.8mm]">
          <QRCodeSVG
            value={cardRef}
            size={88}
            level="M"
            bgColor="#FFFFFF"
            fgColor="#000000"
            style={{ width: "23.5mm", height: "23.5mm" }}
            aria-label={`QR code for card reference ${cardRef}`}
            data-qr-payload={cardRef}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
          <div className="font-display text-[11px] font-bold tracking-[0.08em] text-[var(--ink)]">
            ILERA HEALTH CARD
          </div>
          <p className="text-[9px] font-medium leading-snug text-[var(--ink)]">
            Scan identifies the patient. Records need patient approval.
          </p>
          <div className="rounded-[4px] border border-[var(--line)] bg-[var(--chalk)] px-2 py-1">
            <div className="text-[7.5px] text-[var(--muted)]">Manual entry Health ID</div>
            <div className="font-mono text-[10.5px] font-semibold tracking-wide text-[var(--ink)]">
              {healthId}
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-end justify-between gap-2 border-t border-[var(--line)] pt-1.5 text-[7.5px] text-[var(--muted)]">
        <span className="truncate">If found, return to {issuerFacility}.</span>
        <span className="shrink-0 font-mono text-[7px]">Ref: {cardRef.slice(0, 16)}</span>
      </div>
    </article>
  );
}
