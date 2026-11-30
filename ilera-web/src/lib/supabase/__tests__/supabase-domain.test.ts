import { describe, expect, it } from "vitest";
import { computeDeterministicMatch } from "../domain";
import { mintIntelligenceJwt } from "../intelligence";
import type { DiagnosticResult, Staff } from "@/types/domain";

const SAMPLE_STAFF: Staff = {
  staff_id: "stf_clinician_b",
  name: "Dr. Ngozi Eze (Synthetic)",
  email: "clinician.b@ilera.demo",
  role: "CLINICIAN",
  facility_id: "fac_hospital_b",
  facility_name: "Hospital B — Lagos Island General Annex (Synthetic)",
};

const SAMPLE_RESULTS: DiagnosticResult[] = [
  {
    result_id: "res_syn_fbc_001",
    patient_id: "ILR-4829-K2M1",
    test_code: "58410-2",
    display_name: "Full Blood Count (FBC)",
    date: new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10),
    value: "13.4",
    unit: "g/dL",
    specimen: "whole blood",
    source: "Hospital A",
    verification_status: "VERIFIED",
  },
  {
    result_id: "res_syn_hbsag_003",
    patient_id: "ILR-4829-K2M1",
    test_code: "5196-1",
    display_name: "Hepatitis B Surface Antigen (HBsAg)",
    date: new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10),
    value: "Non-reactive",
    unit: "qualitative",
    specimen: "serum or plasma",
    source: "Patient upload",
    verification_status: "UNVERIFIED",
  },
];

describe("Supabase domain & intelligence helpers", () => {
  it("computes POTENTIAL_HISTORICAL_MATCH for a recent verified FBC result", () => {
    const res = computeDeterministicMatch(
      SAMPLE_RESULTS,
      "58410-2",
      "Complete Blood Count (CBC / FBC)",
      "Routine check"
    );
    expect(res.status).toBe("POTENTIAL_HISTORICAL_MATCH");
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates[0]?.review_required).toBe(true);
    expect(res.candidates[0]?.match_type).toBe("ALIAS");
  });

  it("abstains with INSUFFICIENT_CONTEXT on ambiguous shorthand 'BS'", () => {
    const res = computeDeterministicMatch(SAMPLE_RESULTS, "AMBIGUOUS-BS", "BS");
    expect(res.status).toBe("INSUFFICIENT_CONTEXT");
    expect(res.candidates).toHaveLength(0);
  });

  it("returns UNVERIFIED_RECORD_AVAILABLE when only unverified results match", () => {
    const res = computeDeterministicMatch(SAMPLE_RESULTS, "5196-1", "HBsAg");
    expect(res.status).toBe("UNVERIFIED_RECORD_AVAILABLE");
    expect(res.candidates[0]?.verification_status).toBe("UNVERIFIED");
  });

  it("mints a valid HS256 service JWT with expected claims for ilera-intelligence", () => {
    const token = mintIntelligenceJwt({
      staff: SAMPLE_STAFF,
      scope: ["clinical:read", "intelligence:match"],
      patientRef: "ILR-4829-K2M1",
      grantId: "req_test_001",
    });

    const parts = token.split(".");
    expect(parts).toHaveLength(3);
    const payloadJson = Buffer.from(parts[1] ?? "", "base64url").toString("utf8");
    const payload = JSON.parse(payloadJson) as Record<string, unknown>;

    expect(payload.iss).toBe("ilera-core-backend");
    expect(payload.aud).toBe("ilera-intelligence");
    expect(payload.actor_id).toBe("stf_clinician_b");
    expect(payload.role).toBe("clinician");
    expect(payload.patient_ref).toBe("ILR-4829-K2M1");
    expect(payload.grant_id).toBe("req_test_001");
    expect(payload.scope).toEqual(["clinical:read", "intelligence:match"]);
  });
});
