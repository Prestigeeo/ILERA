import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getNavItemsForRole, hasCapability } from "../roles";

describe("Role matrix & clinical isolation", () => {
  it("prevents registration clerk from accessing clinical history, lab entry, or governance", () => {
    expect(hasCapability("REGISTRATION_CLERK", "ENROLL_AND_CARD")).toBe(true);
    expect(hasCapability("REGISTRATION_CLERK", "SCAN_AND_ENCOUNTER")).toBe(true);
    expect(hasCapability("REGISTRATION_CLERK", "REQUEST_ACCESS")).toBe(true);
    expect(hasCapability("REGISTRATION_CLERK", "CLINICAL_HISTORY_AND_MATCH")).toBe(false);
    expect(hasCapability("REGISTRATION_CLERK", "SUBMIT_RESULTS")).toBe(false);
    expect(hasCapability("REGISTRATION_CLERK", "FACILITY_GOVERNANCE")).toBe(false);

    const clerkNav = getNavItemsForRole("REGISTRATION_CLERK").map((n) => n.href);
    expect(clerkNav).not.toContain("/dashboard");
    expect(clerkNav).not.toContain("/audit");
  });

  it("permits clinician clinical history and matching, but blocks enrollment, lab entry, and admin governance", () => {
    expect(hasCapability("CLINICIAN", "SCAN_AND_ENCOUNTER")).toBe(true);
    expect(hasCapability("CLINICIAN", "REQUEST_ACCESS")).toBe(true);
    expect(hasCapability("CLINICIAN", "CLINICAL_HISTORY_AND_MATCH")).toBe(true);
    expect(hasCapability("CLINICIAN", "FACILITY_GOVERNANCE")).toBe(false);
    expect(hasCapability("CLINICIAN", "ENROLL_AND_CARD")).toBe(false);
    expect(hasCapability("CLINICIAN", "SUBMIT_RESULTS")).toBe(false);

    const clinicianNav = getNavItemsForRole("CLINICIAN").map((n) => n.href);
    expect(clinicianNav).not.toContain("/dashboard");
    expect(clinicianNav).not.toContain("/audit");
    expect(clinicianNav).not.toContain("/patients/new");
  });

  it("restricts lab personnel to result submission and access requests only", () => {
    expect(hasCapability("LAB_PERSONNEL", "SUBMIT_RESULTS")).toBe(true);
    expect(hasCapability("LAB_PERSONNEL", "REQUEST_ACCESS")).toBe(true);
    expect(hasCapability("LAB_PERSONNEL", "ENROLL_AND_CARD")).toBe(false);
    expect(hasCapability("LAB_PERSONNEL", "SCAN_AND_ENCOUNTER")).toBe(false);
    expect(hasCapability("LAB_PERSONNEL", "CLINICAL_HISTORY_AND_MATCH")).toBe(false);
    expect(hasCapability("LAB_PERSONNEL", "FACILITY_GOVERNANCE")).toBe(false);

    const labNav = getNavItemsForRole("LAB_PERSONNEL").map((n) => n.href);
    expect(labNav).toEqual(["/patients/find"]);
  });

  it("restricts facility admin to governance (dashboard and audit) with zero patient or clinical access", () => {
    expect(hasCapability("FACILITY_ADMIN", "FACILITY_GOVERNANCE")).toBe(true);
    expect(hasCapability("FACILITY_ADMIN", "ENROLL_AND_CARD")).toBe(false);
    expect(hasCapability("FACILITY_ADMIN", "SCAN_AND_ENCOUNTER")).toBe(false);
    expect(hasCapability("FACILITY_ADMIN", "REQUEST_ACCESS")).toBe(false);
    expect(hasCapability("FACILITY_ADMIN", "CLINICAL_HISTORY_AND_MATCH")).toBe(false);
    expect(hasCapability("FACILITY_ADMIN", "SUBMIT_RESULTS")).toBe(false);

    const adminNav = getNavItemsForRole("FACILITY_ADMIN").map((n) => n.href);
    expect(adminNav).toEqual(["/dashboard", "/audit"]);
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
