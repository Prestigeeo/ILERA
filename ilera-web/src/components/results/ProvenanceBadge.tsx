import React from "react";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui";

export interface ProvenanceBadgeProps {
  verificationStatus: "VERIFIED" | "UNVERIFIED";
  source: string;
}

/**
 * Unverified results must never look like verified results:
 * distinct purple tone, dashed border, shield-alert icon, and explicit warning text.
 */
export function ProvenanceBadge({ verificationStatus, source }: ProvenanceBadgeProps) {
  if (verificationStatus === "VERIFIED") {
    return (
      <Badge tone="verified" icon={<CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}>
        Verified by {source}
      </Badge>
    );
  }

  return (
    <Badge tone="unverified" icon={<ShieldAlert className="h-3.5 w-3.5 shrink-0" />}>
      Unverified source. Confirm before clinical use.
    </Badge>
  );
}
