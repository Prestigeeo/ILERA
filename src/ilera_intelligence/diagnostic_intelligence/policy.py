"""Versioned review policy loader and evaluator."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class CategoryReviewPolicy:
    """Explicit, versioned review policy for a diagnostic category."""

    policy_id: str
    applicable_category: str
    exclude_record_statuses: tuple[str, ...]
    allow_unverified_as_verified: bool
    reference_recency_notice_days: int
    evidence_source: str


class ReviewPolicyEngine:
    """Loads and applies versioned clinical review policies (synthetic demo policies)."""

    def __init__(self, policy_path: Path) -> None:
        raw = json.loads(policy_path.read_text(encoding="utf-8"))
        self.version: str = raw["version"]
        self.approval_state: str = raw["approval_state"]
        self._policies: dict[str, CategoryReviewPolicy] = {}

        for item in raw["policies"]:
            pol = CategoryReviewPolicy(
                policy_id=item["policy_id"],
                applicable_category=item["applicable_category"],
                exclude_record_statuses=tuple(item.get("exclude_record_statuses", [])),
                allow_unverified_as_verified=bool(item.get("allow_unverified_as_verified", False)),
                reference_recency_notice_days=int(item.get("reference_recency_notice_days", 14)),
                evidence_source=item["evidence_source"],
            )
            self._policies[pol.applicable_category] = pol

    def get_policy(self, diagnostic_category: str | None) -> CategoryReviewPolicy:
        """Return category-specific policy or conservative default."""
        if diagnostic_category and diagnostic_category in self._policies:
            return self._policies[diagnostic_category]
        return self._policies["default"]
