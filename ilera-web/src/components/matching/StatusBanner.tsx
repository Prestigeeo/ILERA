import React from "react";
import { Banner } from "@/components/ui";
import type { MatchStatus } from "@/types/domain";

export interface StatusBannerProps {
  status: MatchStatus;
  message?: string;
}

export function StatusBanner({ status, message }: StatusBannerProps) {
  switch (status) {
    case "POTENTIAL_HISTORICAL_MATCH":
      return (
        <Banner tone="info" title="Potential historical match found">
          {message ??
            "One or more verified, clinically compatible prior results were found in authorized records. Review provenance before deciding."}
        </Banner>
      );
    case "REVIEW_REQUIRED":
      return (
        <Banner tone="review" title="Review required before reusing prior result">
          {message ??
            "A historical candidate was found, but timing, missing clinical indication, or test caveats require careful clinician review."}
        </Banner>
      );
    case "UNVERIFIED_RECORD_AVAILABLE":
      return (
        <Banner tone="review" title="Unverified source available — confirm before clinical use">
          {message ??
            "Only unverified records matched this order. Confirm authenticity directly before making any clinical decision."}
        </Banner>
      );
    case "INSUFFICIENT_CONTEXT":
      return (
        <Banner tone="review" title="More detail needed to check history safely">
          We need more detail to check history safely. Clarify the test or specimen. You can still
          proceed with your clinical order normally.
        </Banner>
      );
    case "NO_MATCH_IN_AUTHORIZED_RECORDS":
      return (
        <Banner tone="info" title="No matching prior results">
          No matching prior results found in authorized records. Proceed with clinical order.
        </Banner>
      );
    case "SERVICE_UNAVAILABLE":
      return (
        <Banner tone="unavailable" title="Intelligence matching unavailable">
          Intelligence matching unavailable. Proceed with manual clinical workflow.
        </Banner>
      );
  }
}
