import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axe } from "jest-axe";
import KitchenSinkPage from "@/app/dev/kitchen-sink/page";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("Design system tokens & UI primitives", () => {
  it("meets WCAG AA (>= 4.5:1) contrast for all core text/background token pairs", () => {
    const pairs: Array<[string, string, string]> = [
      ["--ink on --surface", "#0E2F2A", "#FFFFFF"],
      ["--ink on --chalk", "#0E2F2A", "#F4F7F5"],
      ["white on --ink (health card)", "#FFFFFF", "#0E2F2A"],
      ["white on --primary", "#FFFFFF", "#1F4FD8"],
      ["--primary on --surface", "#1F4FD8", "#FFFFFF"],
      ["--verified on --surface", "#1E7B4F", "#FFFFFF"],
      ["--verified on --verified-soft", "#1E7B4F", "#EBF6F0"],
      ["--review on --surface", "#A66300", "#FFFFFF"],
      ["--review on --review-soft", "#A66300", "#FFF8EB"],
      ["--unverified on --surface", "#6B3FA0", "#FFFFFF"],
      ["--unverified on --unverified-soft", "#6B3FA0", "#F5EFFB"],
      ["--danger on --surface", "#B3261E", "#FFFFFF"],
      ["white on --danger", "#FFFFFF", "#B3261E"],
      ["--muted on --surface", "#5B6B66", "#FFFFFF"],
      ["--muted on --chalk", "#5B6B66", "#F4F7F5"],
    ];

    for (const [label, fg, bg] of pairs) {
      const ratio = contrastRatio(fg, bg);
      expect(ratio, `${label} contrast (${ratio.toFixed(2)}:1) must be >= 4.5:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("renders kitchen sink with zero axe accessibility violations", async () => {
    const { container } = render(<KitchenSinkPage />);
    expect(screen.getByRole("heading", { name: /ILERA design system kitchen sink/i })).toBeInTheDocument();
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
