export interface SupabaseConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

export interface IntelligenceConfig {
  baseUrl: string | null;
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  timeoutMs: number;
}

export class SupabaseConfigurationError extends Error {
  readonly code = "SUPABASE_NOT_CONFIGURED";

  constructor(missing: string[]) {
    super(
      `Supabase environment variables are missing: ${missing.join(", ")}. ` +
        "Configure them in ilera-web/.env.local before disabling mock mode."
    );
    this.name = "SupabaseConfigurationError";
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseConfig(): SupabaseConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";

  const missing: string[] = [];
  if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!anonKey) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!serviceRoleKey) missing.push("SUPABASE_SERVICE_ROLE_KEY");

  if (missing.length > 0) {
    throw new SupabaseConfigurationError(missing);
  }

  return { url, anonKey, serviceRoleKey };
}

export function getIntelligenceConfig(): IntelligenceConfig {
  const rawBase = process.env.ILERA_INTELLIGENCE_BASE_URL?.trim() ?? "";
  const parsedTimeout = Number(process.env.ILERA_INTELLIGENCE_TIMEOUT_MS ?? "5000");

  return {
    baseUrl: rawBase.length > 0 ? rawBase.replace(/\/+$/, "") : null,
    jwtSecret:
      process.env.ILERA_JWT_SECRET?.trim() ||
      "dev-only-synthetic-secret-change-in-staging-32bytes",
    jwtIssuer: process.env.ILERA_JWT_ISSUER?.trim() || "ilera-core-backend",
    jwtAudience: process.env.ILERA_JWT_AUDIENCE?.trim() || "ilera-intelligence",
    timeoutMs: Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 5000,
  };
}
