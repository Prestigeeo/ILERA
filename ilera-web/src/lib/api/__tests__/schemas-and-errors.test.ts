import { describe, expect, it } from "vitest";
import {
  AccessGrantSchema,
  DiagnosticResultSchema,
  ImpactResponseSchema,
  MatchResponseSchema,
  PatientSchema,
  StaffSchema,
} from "../schemas";
import { mapHttpError, mapNetworkError } from "../errors";
import { handlers } from "@/lib/mocks/handlers";
import { DEMO_ACCOUNTS, createSeedPatients, createSeedResults } from "@/lib/mocks/fixtures/seed";
import { computeMockImpact, computeMockMatch } from "@/lib/mocks/store";

describe("Zod response schemas", () => {
  it("accepts valid domain fixtures", () => {
    const patient = createSeedPatients()[0];
    expect(PatientSchema.safeParse(patient).success).toBe(true);

    const result = createSeedResults()[0];
    expect(DiagnosticResultSchema.safeParse(result).success).toBe(true);

    const account = DEMO_ACCOUNTS[0];
    expect(StaffSchema.safeParse(account).success).toBe(true);

    const match = computeMockMatch("ILR-4829-K2M1", "58410-2", "Complete Blood Count", "Routine");
    expect(MatchResponseSchema.safeParse(match).success).toBe(true);

    const impact = computeMockImpact();
    expect(ImpactResponseSchema.safeParse(impact).success).toBe(true);

    const grant = {
      grant_id: "g_1",
      patient_id: "ILR-4829-K2M1",
      facility_id: "fac_hospital_b",
      actor_id: "stf_clinician_b",
      scope: ["DIAGNOSTIC_RESULTS"],
      purpose: "Diagnostic review",
      expires_at: new Date().toISOString(),
      status: "APPROVED",
    };
    expect(AccessGrantSchema.safeParse(grant).success).toBe(true);
  });

  it("rejects malformed payloads for every core schema", () => {
    expect(PatientSchema.safeParse({ patient_id: "" }).success).toBe(false);
    expect(DiagnosticResultSchema.safeParse({ result_id: "r1" }).success).toBe(false);
    expect(StaffSchema.safeParse({ staff_id: "s1", role: "SUPERUSER" }).success).toBe(false);
    expect(
      MatchResponseSchema.safeParse({
        status: "POTENTIAL_HISTORICAL_MATCH",
        candidates: [{ result_id: "r1", review_required: false }],
      }).success
    ).toBe(false);
    expect(
      ImpactResponseSchema.safeParse({
        metrics: [{ key: "k", label: "L", value: "bad", unit: "g", classification: "Unknown" }],
      }).success
    ).toBe(false);
    expect(
      AccessGrantSchema.safeParse({
        grant_id: "g1",
        status: "MAGIC_GRANT",
      }).success
    ).toBe(false);
  });
});

describe("Central HTTP error mapper", () => {
  it("maps 401, 403, 404, 409, 422 and 5xx/network to safe user guidance", () => {
    expect(mapHttpError(401, null, "/auth/me").message).toMatch(/session ended/i);
    expect(mapHttpError(403, null, "/patients/1/summary").message).toMatch(/do not have access/i);
    expect(mapHttpError(404, null, "/patients/resolve").message).toMatch(/could not find/i);
    expect(mapHttpError(409, { code: "DUPLICATE_PATIENT" }, "/patients").message).toMatch(
      /already be enrolled/i
    );
    const err422 = mapHttpError(422, { field_errors: { dob: "Invalid date" } }, "/patients");
    expect(err422.fieldErrors?.dob).toBe("Invalid date");
    expect(mapHttpError(503, null, "/intelligence/match").isServiceUnavailable).toBe(true);
    expect(mapNetworkError("/impact").isServiceUnavailable).toBe(true);
  });
});

describe("MSW handler origin scoping", () => {
  it("never intercepts Next.js frontend routes on localhost:3000", () => {
    const paths = handlers.map((h) => String(h.info.path));
    for (const p of paths) {
      expect(p.startsWith("http://localhost:8000/")).toBe(true);
      expect(p.startsWith("*/")).toBe(false);
    }
  });
});
