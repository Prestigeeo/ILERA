import type { DecisionRecord, DuplicateCandidate } from "@/types/domain";

export type FieldErrors = Record<string, string>;

export interface ApiErrorOptions {
  status: number;
  code: string;
  message: string;
  endpoint?: string;
  fieldErrors?: FieldErrors;
  duplicates?: DuplicateCandidate[];
  existingDecision?: DecisionRecord;
  isServiceUnavailable?: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly endpoint?: string;
  readonly fieldErrors?: FieldErrors;
  readonly duplicates?: DuplicateCandidate[];
  readonly existingDecision?: DecisionRecord;
  readonly isServiceUnavailable: boolean;

  constructor(opts: ApiErrorOptions) {
    super(opts.message);
    this.name = "ApiError";
    this.status = opts.status;
    this.code = opts.code;
    this.endpoint = opts.endpoint;
    this.fieldErrors = opts.fieldErrors;
    this.duplicates = opts.duplicates;
    this.existingDecision = opts.existingDecision;
    this.isServiceUnavailable = Boolean(opts.isServiceUnavailable);
  }
}

interface RawErrorBody {
  code?: string;
  message?: string;
  error?: {
    code?: string;
    message?: string;
  };
  field_errors?: Record<string, string>;
  duplicates?: DuplicateCandidate[];
  existing_decision?: DecisionRecord;
}

export function mapHttpError(
  status: number,
  body: RawErrorBody | null | undefined,
  endpoint: string
): ApiError {
  const code = body?.error?.code ?? body?.code ?? `HTTP_${status}`;

  if (status === 401) {
    return new ApiError({
      status: 401,
      code,
      endpoint,
      message: "Your session ended. Sign in again.",
    });
  }

  if (status === 403) {
    return new ApiError({
      status: 403,
      code,
      endpoint,
      message:
        body?.error?.message ??
        body?.message ??
        "You do not have access to this. Ask the patient to approve access, or contact your facility admin.",
    });
  }

  if (status === 404) {
    return new ApiError({
      status: 404,
      code,
      endpoint,
      message: body?.error?.message ?? body?.message ?? "We could not find that record.",
    });
  }

  if (status === 409) {
    const fallbackMessage =
      code === "ALREADY_DECIDED"
        ? "A decision has already been saved for this order. Review the existing decision below."
        : code === "DUPLICATE_PATIENT"
          ? "This patient may already be enrolled. Review potential matches before creating a new record."
          : "This action conflicts with an existing record. Review the current state and try again.";

    return new ApiError({
      status: 409,
      code,
      endpoint,
      message: body?.error?.message ?? body?.message ?? fallbackMessage,
      duplicates: body?.duplicates,
      existingDecision: body?.existing_decision,
    });
  }

  if (status === 422) {
    return new ApiError({
      status: 422,
      code,
      endpoint,
      message: body?.error?.message ?? body?.message ?? "Check the highlighted form fields.",
      fieldErrors: body?.field_errors,
    });
  }

  return new ApiError({
    status: status >= 500 ? status : 503,
    code: "SERVICE_UNAVAILABLE",
    endpoint,
    message: "Service is currently unavailable. Proceed with the manual clinical workflow.",
    isServiceUnavailable: true,
  });
}

export function mapNetworkError(endpoint: string): ApiError {
  return new ApiError({
    status: 0,
    code: "SERVICE_UNAVAILABLE",
    endpoint,
    message:
      "Connection lost. You can continue with the manual clinical workflow. ILERA cannot verify records offline.",
    isServiceUnavailable: true,
  });
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
