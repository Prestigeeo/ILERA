# ADR-003: Deterministic Sustainability Impact Accounting and Coefficient Provenance

**Status:** Accepted for MVP Implementation  
**Date:** 2026-11-28  
**Owner:** Prestige (AI & Intelligence Engineering)

## Context

SDG 12 alignment requires measuring avoided resource waste honestly. A common failure mode in hackathon prototypes is counting every historical match alert as a "saved test," double-counting repeated webhook calls, or inventing carbon/waste numbers without sources.

## Decision

1. **Strict Eligibility Gate:** An avoided repeat diagnostic test is counted *only* when a validated clinician decision event satisfies all five rules:
   - `outcome == "REUSED_PRIOR_RESULT"`
   - `otherwise_planned is True` (clinician confirms the repeat test would otherwise have been ordered)
   - `repeat_order_performed is False`
   - Referenced `decision_event_id` has not already been processed (idempotent)
   - Event has not been reversed (`REVERSED` status subtracts previously credited impact).
2. **Evidence Classification:** Every numeric metric in responses is explicitly tagged as `Observed` (counts of reviewed/avoided/repeated tests), `Estimated` (using documented LCA coefficients or synthetic proxy prices), `Simulated` (synthetic hackathon demo baseline comparisons), or `Unavailable` (no credible coefficient exists—never returns `0` disguised as a true measurement).
3. **Sourced Coefficients Only:** Carbon/consumable factors for FBC (`116 g CO2e`, 95% CI `101–135 g`, 63% phlebotomy consumables), U&E/Basic Metabolic (`99 g CO2e`), and Coagulation (`82 g CO2e`) are grounded in McAlister et al. (2020, MJA). Where per-test electricity kWh, Nigerian test prices, or exact waste mass in grams are not sourced from a verified Nigerian facility dataset, prices are labeled `Estimated (synthetic proxy)` and unverified metrics return `Unavailable`.
4. **Gross vs. Net Transparency:** Reports gross avoided test resources alongside an explicit qualitative/estimated note acknowledging digital infrastructure and physical card footprint (no net carbon neutrality claims).

## Consequences

- Complete auditability from aggregated metrics back to individual `decision_event_id`s.
- Clinically necessary repeat tests increment `clinically_necessary_repeats` and contribute **zero** avoided-test savings, preventing perverse incentives.
