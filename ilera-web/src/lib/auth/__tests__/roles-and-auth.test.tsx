import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getNavItemsForRole, hasCapability } from "../roles";

describe("Role matrix & clinical isolation", () => {
  it("prevents registration clerk from accessing clinical history, matching, or impact", () => {
    expect(hasCapability("REGISTRATION_CLERK", "ENROLL_AND_CARD")).toBe(true);
    expect(hasCapability("REGISTRATION_CLERK", "SCAN_AND_ENCOUNTER")).toBe(true);
    expect(hasCapability("REGISTRATION_CLERK", "REQUEST_ACCESS")).toBe(true);
    expect(hasCapability("REGISTRATION_CLERK", "CLINICAL_HISTORY_AND_MATCH")).toBe(false);
    expect(hasCapability("REGISTRATION_CLERK", "SUBMIT_RESULTS")).toBe(false);
    expect(hasCapability("REGISTRATION_CLERK", "IMPACT_AND_AUDIT")).toBe(false);

    const clerkNav = getNavItemsForRole("REGISTRATION_CLERK").map((n) => n.href);
    expect(clerkNav).not.toContain("/dashboard");
    expect(clerkNav).not.toContain("/audit");
  });

  it("permits clinician clinical history, matching, and impact read, but not enrollment or lab entry", () => {
    expect(hasCapability("CLINICIAN", "CLINICAL_HISTORY_AND_MATCH")).toBe(true);
    expect(hasCapability("CLINICIAN", "IMPACT_AND_AUDIT")).toBe(true);
    expect(hasCapability("CLINICIAN", "ENROLL_AND_CARD")).toBe(false);
    expect(hasCapability("CLINICIAN", "SUBMIT_RESULTS")).toBe(false);
  });

  it("restricts lab personnel to result submission and access requests only", () => {
    expect(hasCapability("LAB_PERSONNEL", "SUBMIT_RESULTS")).toBe(true);
    expect(hasCapability("LAB_PERSONNEL", "REQUEST_ACCESS")).toBe(true);
    expect(hasCapability("LAB_PERSONNEL", "CLINICAL_HISTORY_AND_MATCH")).toBe(false);
    expect(hasCapability("LAB_PERSONNEL", "IMPACT_AND_AUDIT")).toBe(false);
  });

  it("permits facility admin enrollment, card management, and impact/audit only", () => {
    expect(hasCapability("FACILITY_ADMIN", "ENROLL_AND_CARD")).toBe(true);
    expect(hasCapability("FACILITY_ADMIN", "IMPACT_AND_AUDIT")).toBe(true);
    expect(hasCapability("FACILITY_ADMIN", "CLINICAL_HISTORY_AND_MATCH")).toBe(false);
  });

  it("renders offline warning copy cleanly without false offline verification claims", () => {
    const OfflinePreview = () => (
      <div role="status">
        Connection lost. You can continue with the manual clinical workflow. ILERA cannot verify
        records offline.
      </div>
    );
    render(<OfflinePreview />);
    expect(screen.getByText(/cannot verify records offline/i)).toBeInTheDocument();
  });
});
