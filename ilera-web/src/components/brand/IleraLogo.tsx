"use client";

import React from "react";

export interface IleraLogoProps {
  size?: "sm" | "md" | "lg";
  variant?: "default" | "inverted";
  showWordmark?: boolean;
  className?: string;
}

const ICON_SIZES = {
  sm: 28,
  md: 36,
  lg: 44,
};

const TEXT_SIZES = {
  sm: "text-lg",
  md: "text-xl",
  lg: "text-2xl",
};

export function IleraLogo({
  size = "md",
  variant = "default",
  showWordmark = true,
  className = "",
}: IleraLogoProps) {
  const px = ICON_SIZES[size];
  const isInverted = variant === "inverted";

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={px}
        height={px}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="ileraShieldGrad" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isInverted ? "#1E7B4F" : "#0E2F2A"} />
            <stop offset="100%" stopColor={isInverted ? "#155A3A" : "#185C4C"} />
          </linearGradient>
        </defs>
        {/* Clinical shield container */}
        <path
          d="M20 2.5L34.5 7.5V19.2C34.5 28.4 28.3 35.1 20 38C11.7 35.1 5.5 28.4 5.5 19.2V7.5L20 2.5Z"
          fill="url(#ileraShieldGrad)"
          stroke={isInverted ? "rgba(255,255,255,0.28)" : "rgba(14,47,42,0.12)"}
          strokeWidth="1.25"
        />
        {/* Subtle inner architectural cross */}
        <path
          d="M17.4 10.5H22.6V17.4H29.5V22.6H22.6V29.5H17.4V22.6H10.5V17.4H17.4V10.5Z"
          fill="#FFFFFF"
          fillOpacity="0.16"
        />
        {/* Crisp connected care pulse line */}
        <path
          d="M10 20.5H14.5L17.2 14.5L21 26.2L24.2 18.2L26.2 20.5H30"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Verified node dot */}
        <circle cx="30" cy="20.5" r="2.1" fill="#4ADE80" />
      </svg>

      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight leading-none ${TEXT_SIZES[size]} ${
            isInverted ? "text-white" : "text-[var(--ink)]"
          }`}
        >
          ILERA
        </span>
      )}
    </span>
  );
}
