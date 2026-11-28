# Operational, Incident Response & Rollback Runbook

## 1. Operational Monitoring

- **Liveness:** `GET /health/live` (process alive).
- **Readiness:** `GET /health/ready` (verifies `terminology_catalog.json`, `review_policies.json`, and `impact_coefficients.json` are loaded).
- **Metrics:** `GET /metrics` (Prometheus exposition counters for HTTP requests, terminology abstentions, match statuses, impact events, document extractions, and request latency).
- **Logging:** Structured JSON to `stdout` with `correlation_id`. Sensitive fields (`patient_name`, `result_value`, `clinical_text`, `token`) are automatically redacted.

## 2. Incident Response Procedure (Suspected Unsafe Output or Data Exposure)

1. **Contain Immediately:** If cross-patient disclosure or unsafe clinical matching is suspected, revoke active service JWT signing key / rotate `ILERA_JWT_SECRET` and isolate the service (`docker compose stop ilera-intelligence`).
2. **Preserve Evidence Without Copying PHI:** Capture `X-Correlation-ID`, service version, `policy_version`, `terminology_version`, and structured error/audit metadata. Do not paste patient records into issue trackers.
3. **Triage & Root Cause:** Reproduce against `tests/regression/test_clinical_safety.py` or `tests/security/test_auth_and_isolation.py` using synthetic fixtures.
4. **Notify:** Escalate to all three ILERA workstream owners (and DPO / NDPC under statutory timelines if real patient data were ever involved in production).

## 3. Rollback Procedure

1. Revert to previous pinned Docker image tag (`ilera-intelligence:<previous-tag>`) or git commit.
2. Restore previous versioned reference catalog (`terminology_catalog.json`, `review_policies.json`, `impact_coefficients.json`) if a mapping or coefficient update caused the regression.
3. Disable optional LLM summarization immediately by setting `ILERA_MODEL_PROVIDER=none` (deterministic template mode remains 100% functional).
4. Re-run `pytest` and `/health/ready` before restoring traffic.
