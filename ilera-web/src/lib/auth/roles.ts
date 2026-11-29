import type { Role } from "@/types/domain";

export type Capability =
  | "ENROLL_AND_CARD"
  | "SCAN_AND_ENCOUNTER"
  | "REQUEST_ACCESS"
  | "CLINICAL_HISTORY_AND_MATCH"
  | "SUBMIT_RESULTS"
  | "IMPACT_AND_AUDIT";

/**
 * Agreed UI role matrix (mirror with AY's backend; backend remains the authoritative enforcer).
 */
export const ROLE_MATRIX: Record<Role, Record<Capability, boolean>> = {
  REGISTRATION_CLERK: {
    ENROLL_AND_CARD: true,
    SCAN_AND_ENCOUNTER: true,
    REQUEST_ACCESS: true,
    CLINICAL_HISTORY_AND_MATCH: false,
    SUBMIT_RESULTS: false,
    IMPACT_AND_AUDIT: false,
  },
  CLINICIAN: {
    ENROLL_AND_CARD: false,
    SCAN_AND_ENCOUNTER: true,
    REQUEST_ACCESS: true,
    CLINICAL_HISTORY_AND_MATCH: true,
    SUBMIT_RESULTS: false,
    IMPACT_AND_AUDIT: true,
  },
  LAB_PERSONNEL: {
    ENROLL_AND_CARD: false,
    SCAN_AND_ENCOUNTER: false,
    REQUEST_ACCESS: true,
    CLINICAL_HISTORY_AND_MATCH: false,
    SUBMIT_RESULTS: true,
    IMPACT_AND_AUDIT: false,
  },
  FACILITY_ADMIN: {
    ENROLL_AND_CARD: true,
    SCAN_AND_ENCOUNTER: false,
    REQUEST_ACCESS: false,
    CLINICAL_HISTORY_AND_MATCH: false,
    SUBMIT_RESULTS: false,
    IMPACT_AND_AUDIT: true,
  },
};

export function hasCapability(role: Role | null | undefined, capability: Capability): boolean {
  if (!role) return false;
  return ROLE_MATRIX[role][capability];
}

export function formatRoleLabel(role: Role): string {
  switch (role) {
    case "REGISTRATION_CLERK":
      return "Registration clerk";
    case "CLINICIAN":
      return "Clinician";
    case "LAB_PERSONNEL":
      return "Lab personnel";
    case "FACILITY_ADMIN":
      return "Facility admin";
  }
}

export interface NavItem {
  href: string;
  label: string;
  capability: Capability;
}

export const STAFF_NAV_ITEMS: NavItem[] = [
  { href: "/check-in", label: "Check-in & scan", capability: "SCAN_AND_ENCOUNTER" },
  { href: "/patients/new", label: "Enroll patient", capability: "ENROLL_AND_CARD" },
  { href: "/patients/ILR-4829-K2M1", label: "Patient hub", capability: "REQUEST_ACCESS" },
  { href: "/dashboard", label: "Impact dashboard", capability: "IMPACT_AND_AUDIT" },
  { href: "/audit", label: "Audit trail", capability: "IMPACT_AND_AUDIT" },
];

export function getNavItemsForRole(role: Role): NavItem[] {
  return STAFF_NAV_ITEMS.filter((item) => hasCapability(role, item.capability));
}

export function getDefaultRouteForRole(role: Role): string {
  switch (role) {
    case "REGISTRATION_CLERK":
      return "/check-in";
    case "CLINICIAN":
      return "/check-in";
    case "LAB_PERSONNEL":
      return "/patients/ILR-4829-K2M1";
    case "FACILITY_ADMIN":
      return "/dashboard";
  }
}
