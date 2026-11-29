import React from "react";
import { Calculator, CheckCircle2, FlaskConical, HelpCircle } from "lucide-react";
import { Badge } from "@/components/ui";
import type { EvidenceClass } from "@/types/domain";

export function EvidenceBadge({ classification }: { classification: EvidenceClass }) {
  switch (classification) {
    case "Observed":
      return (
        <Badge tone="verified" icon={<CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}>
          Observed
        </Badge>
      );
    case "Estimated":
      return (
        <Badge tone="review" icon={<Calculator className="h-3.5 w-3.5 shrink-0" />}>
          Estimated
        </Badge>
      );
    case "Simulated":
      return (
        <Badge tone="neutral" icon={<FlaskConical className="h-3.5 w-3.5 shrink-0" />}>
          Simulated
        </Badge>
      );
    case "Unavailable":
      return (
        <Badge tone="unverified" icon={<HelpCircle className="h-3.5 w-3.5 shrink-0" />}>
          Unavailable
        </Badge>
      );
  }
}
