import type { Role } from "@/types/domain";

export type Capability =
  | "ENROLL_AND_CARD"
  | "SCAN_AND_ENCOUNTER"
  | "REQUEST_ACCESS"
  | "CLINICAL_HISTORY_AND_MATCH"
  | "SUBMIT_RESULTS"
  | "FACILITY_GOVERNANCE";

/**
 * Role capability matrix — mirrored from backend; backend remains the authoritative enforcer.
 *
 * Role boundaries:
 *  FACILITY_ADMIN     → Governance only: dashboard + audit. No patient or clinical access.
 *  CLINICIAN          → Clinical workflows: check-in, patient hub, history, orders, decisions.
 *  REGISTRATION_CLERK → Operational: enroll, check-in, patient hub (demographics grant only).
 *  LAB_PERSONNEL      → Lab only: patient hub (result entry grant only). No other routes.
 */
export const ROLE_MATRIX: Record<Role, Record<Capability, boolean>> = {
  REGISTRATION_CLERK: {
    ENROLL_AND_CARD: true,
    SCAN_AND_ENCOUNTER: true,
    REQUEST_ACCESS: true,
    CLINICAL_HISTORY_AND_MATCH: false,
    SUBMIT_RESULTS: false,
    FACILITY_GOVERNANCE: false,
  },
  CLINICIAN: {
    ENROLL_AND_CARD: false,
    SCAN_AND_ENCOUNTER: true,
    REQUEST_ACCESS: true,
    CLINICAL_HISTORY_AND_MATCH: true,
    SUBMIT_RESULTS: false,
    FACILITY_GOVERNANCE: false,
  },
  LAB_PERSONNEL: {
    ENROLL_AND_CARD: false,
    SCAN_AND_ENCOUNTER: false,
    REQUEST_ACCESS: true,
    CLINICAL_HISTORY_AND_MATCH: false,
    SUBMIT_RESULTS: true,
    FACILITY_GOVERNANCE: false,
  },
  FACILITY_ADMIN: {
    ENROLL_AND_CARD: false,
    SCAN_AND_ENCOUNTER: false,
    REQUEST_ACCESS: false,
    CLINICAL_HISTORY_AND_MATCH: false,
    SUBMIT_RESULTS: false,
    FACILITY_GOVERNANCE: true,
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
  shortLabel: string;
  capability: Capability;
}

export const STAFF_NAV_ITEMS: NavItem[] = [
  { href: "/check-in", label: "Check-in & scan", shortLabel: "Check-in", capability: "SCAN_AND_ENCOUNTER" },
  { href: "/patients/new", label: "Enroll patient", shortLabel: "Enroll", capability: "ENROLL_AND_CARD" },
  { href: "/patients/find", label: "Patient hub", shortLabel: "Patients", capability: "REQUEST_ACCESS" },
  { href: "/dashboard", label: "Dashboard", shortLabel: "Dashboard", capability: "FACILITY_GOVERNANCE" },
  { href: "/audit", label: "Audit trail", shortLabel: "Audit", capability: "FACILITY_GOVERNANCE" },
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
      return "/patients/find";
    case "FACILITY_ADMIN":
      return "/dashboard";
  }
}