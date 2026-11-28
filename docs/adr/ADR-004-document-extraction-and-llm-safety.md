# ADR-004: Secure Document Extraction and Evidence-Grounded Patient Summaries

**Status:** Accepted for P1 Implementation  
**Date:** 2026-11-28  
**Owner:** Prestige (AI & Intelligence Engineering)

## Context

Module A (document extraction) and Module D (patient summaries) are P1 capabilities in PRD v1.0. Untrusted medical PDFs/images carry parser risks (oversized files, decompression bombs, MIME spoofing) and indirect prompt-injection risks (OWASP LLM01). Generated summaries risk clinical hallucination if unverified LLM text is returned directly.

## Decision

1. **Document Security Sandbox:** Validate magic bytes against declared MIME types, enforce strict file size (`10 MB`) and page count (`20 pages`) limits, reject password-protected/corrupted PDFs cleanly, strip embedded hyperlinks/JS references from extracted text, and scan for prompt-injection patterns (flagging affected documents for mandatory human review).
2. **Lightweight Extraction Pipeline:** Use `PyMuPDF` (`fitz`) for native PDF text/coordinate extraction with `Pillow` image preprocessing (orientation/grayscale/contrast check) and a pluggable OCR engine interface (`TesseractAdapter` if binary available, `HeuristicFallbackOCR` / structured parser for synthetic image tests). Every extracted field carries `page`, `text_span` or `bbox`, `extraction_method`, and `verification_status="unverified"`.
3. **Deterministic-First Grounded Summaries:** Module D builds a versioned evidence bundle and generates a structured deterministic summary with explicit per-claim `evidence_refs` (`record_id`) and separate sections for `missing_information` and `conflicting_information`. An optional `ModelProvider` interface allows a local or approved hosted LLM to synthesize narrative prose *only* over the evidence bundle, followed by a deterministic `ClaimCitationVerifier` that rejects any sentence lacking valid `evidence_refs` or introducing ungrounded numbers/medications and falls back to the deterministic summary on failure.

## Consequences

- Service functions reliably in offline/air-gapped or CPU-only environments without external LLM keys or Tesseract binaries installed, while supporting both when enabled.
- Zero unverified extracted fields enter trusted clinical records automatically.
