# Security Policy — ILERA Intelligence Service

## Reporting Vulnerabilities

Do not file public GitHub issues for security vulnerabilities or suspected patient-data exposure. Contact the ILERA engineering team privately with reproduction steps, affected component, and impact assessment.

## Synthetic-Data-Only Guardrail

- `ILERA_SYNTHETIC_ONLY=true` is enabled by default for hackathon and staging builds.
- Never commit real patient medical records, real clinical PDFs, or production secrets into this repository.
- Never transmit real patient data to external model providers without formal institutional approval, NDPA 2023 Data Protection Impact Assessment (DPIA), and executed subprocessor agreements.
