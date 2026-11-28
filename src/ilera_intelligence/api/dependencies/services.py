"""Singleton service registry and FastAPI dependency providers."""

from __future__ import annotations

from functools import lru_cache

from ilera_intelligence.core.config import Settings, get_settings
from ilera_intelligence.diagnostic_intelligence.candidate_generator import DiagnosticCandidateEngine
from ilera_intelligence.diagnostic_intelligence.policy import ReviewPolicyEngine
from ilera_intelligence.document_intelligence.extraction import DocumentExtractor
from ilera_intelligence.impact.calculator import ImpactCalculator
from ilera_intelligence.impact.coefficients import ImpactCoefficientRegistry
from ilera_intelligence.integrations.model_provider import (
    DisabledModelProvider,
    ModelProvider,
    SyntheticSafeMockModelProvider,
)
from ilera_intelligence.patient_summary.builder import PatientSummaryBuilder
from ilera_intelligence.terminology.normalizer import TerminologyNormalizer
from ilera_intelligence.terminology.terminology_store import TerminologyStore


class ServiceContainer:
    """Holds initialized stateless engines and reference registries."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.terminology_store = TerminologyStore(settings.reference_dir / "terminology_catalog.json")
        self.normalizer = TerminologyNormalizer(self.terminology_store)
        self.policy_engine = ReviewPolicyEngine(settings.reference_dir / "review_policies.json")
        self.matcher = DiagnosticCandidateEngine(
            store=self.terminology_store,
            normalizer=self.normalizer,
            policy_engine=self.policy_engine,
        )
        self.impact_registry = ImpactCoefficientRegistry(settings.reference_dir / "impact_coefficients.json")
        self.impact_calculator = ImpactCalculator(
            registry=self.impact_registry,
            normalizer=self.normalizer,
        )
        self.document_extractor = DocumentExtractor(
            settings=settings,
            normalizer=self.normalizer,
        )
        provider: ModelProvider = (
            SyntheticSafeMockModelProvider() if settings.model_provider == "mock" else DisabledModelProvider()
        )
        self.summary_builder = PatientSummaryBuilder(model_provider=provider)


@lru_cache(maxsize=1)
def get_container() -> ServiceContainer:
    """Return cached service container."""
    return ServiceContainer(get_settings())
