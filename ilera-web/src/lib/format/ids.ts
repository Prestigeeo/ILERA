export const HEALTH_ID_REGEX = /^ILR-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function maskPatientId(patientId: string): string {
  if (!patientId) return "ILR-****-****";
  const trimmed = patientId.trim();
  if (trimmed.length <= 4) return "****";
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

export function maskPersonName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return "***";
  return parts
    .map((part) => (part.length <= 1 ? "*" : `${part[0]}${"*".repeat(Math.min(4, part.length - 1))}`))
    .join(" ");
}

export function isValidHealthId(value: string): boolean {
  return HEALTH_ID_REGEX.test(value.trim().toUpperCase());
}

export function normalizeHealthId(value: string): string {
  return value.trim().toUpperCase();
}

export function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
