"""Provider-agnostic LLM abstraction with strict disabled/mock support."""

from __future__ import annotations

from typing import Protocol

from ilera_intelligence.core.exceptions import ExternalProviderError


class ModelProvider(Protocol):
    """Protocol for optional narrative synthesis providers."""

    provider_name: str
    model_id: str

    def generate_grounded_narrative(self, *, system_prompt: str, evidence_json: str) -> str:
        """Synthesize a concise narrative strictly from provided JSON evidence."""
        ...


class DisabledModelProvider:
    """Default provider when external LLMs are disabled (deterministic fallback only)."""

    provider_name = "none"
    model_id = "none"

    def generate_grounded_narrative(self, *, system_prompt: str, evidence_json: str) -> str:
        _ = system_prompt, evidence_json
        raise ExternalProviderError(
            code="MODEL_PROVIDER_DISABLED",
            message="External LLM provider is disabled; using deterministic grounded summary.",
        )


class SyntheticSafeMockModelProvider:
    """Deterministic mock provider for testing grounded verification and fallback paths."""

    provider_name = "mock"
    model_id = "mock-grounded-v1"

    def __init__(self, override_text: str | None = None) -> None:
        self._override_text = override_text

    def generate_grounded_narrative(self, *, system_prompt: str, evidence_json: str) -> str:
        _ = system_prompt
        if self._override_text is not None:
            return self._override_text
        import json

        bundle = json.loads(evidence_json)
        items = bundle.get("items", [])
        if not items:
            return "No documented clinical records are available in the authorized evidence bundle."
        clauses = []
        for item in items:
            refs = ", ".join(item.get("evidence_refs", []))
            clauses.append(f"{item['statement']} [ref:{refs}]")
        return " ".join(clauses)
