# Physical Health Card Verification Log (`docs/CARD_TEST.md`)

**Specification:** ISO/IEC 7810 ID-1 (`85.6 mm × 54.0 mm`), print sheet on A4 (`@page { size: A4; margin: 10mm }`) with crop marks and `print-color-adjust: exact`.  
**QR Payload Policy:** Opaque `card_ref` only (e.g., `crd_syn_...`). Zero clinical data, zero demographics, zero reusable credentials.

## Automated & Browser Verification

| Check | Status | Notes |
| :--- | :--- | :--- |
| CSS dimensions (`85.6mm × 54mm`) | Verified in code & DOM tests | `HealthCard` uses explicit `w-[85.6mm] h-[54mm]` on front and back faces |
| QR error correction level | Verified (`level="M"`) | `qrcode.react` `QRCodeSVG` rendered at `24mm × 24mm` (`>22mm` min) on high-contrast white quiet-zone block |
| QR payload inspection | Verified in unit + E2E tests | Encodes only `card.card_ref` (no name, DOB, token, or clinical data) |
| Greyscale contrast legibility | Verified | Deep `#0E2F2A` face + `#FFFFFF` text + crisp `#000000` on `#FFFFFF` QR block maintain >12:1 luminance contrast |
| Print stylesheet isolation | Verified | `.no-print` hides navigation, toolbars, and chrome; `@page` enforces A4 10 mm margins + crop marks |

## Mandatory Physical Print Checklist (Before Hackathon Demo)

- [ ] Print `/card/[patientId]/print` on A4 paper at **100% scale** ("Actual size", disable "Fit to page")
- [ ] Measure cut card with physical ruler: **85.6 mm width × 54.0 mm height** (±0.5 mm)
- [ ] Scan printed back QR with a smartphone camera from 20–30 cm
- [ ] Scan printed back QR with ILERA `/check-in` camera scanner over HTTPS from 20–30 cm
- [ ] Record printer model, date, and observed scan distance below:

> *Pending physical print test by Taiwo prior to live demo.*
