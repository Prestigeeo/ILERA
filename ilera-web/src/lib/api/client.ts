import { z } from "zod";
import { ApiError, mapHttpError, mapNetworkError } from "./errors";

const DEFAULT_API_BASE = "http://localhost:8000";

let inMemoryBearerToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryBearerToken = token;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryBearerToken;
}

export function registerUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export function getApiBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  return (envUrl && envUrl.trim().length > 0 ? envUrl : DEFAULT_API_BASE).replace(/\/+$/, "");
}

export interface ApiRequestOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  schema?: z.ZodType<T>;
  idempotencyKey?: string;
  signal?: AbortSignal;
  retries?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions<T> = {}
): Promise<T> {
  const {
    method = "GET",
    body,
    headers = {},
    schema,
    idempotencyKey,
    signal,
    retries = method === "GET" ? 2 : 0,
  } = options;

  const url = `${getApiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  const reqHeaders: Record<string, string> = {
    Accept: "application/json",
    ...headers,
  };

  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders["Content-Type"] = "application/json";
  }
  if (inMemoryBearerToken) {
    reqHeaders["Authorization"] = `Bearer ${inMemoryBearerToken}`;
  }
  if (idempotencyKey) {
    reqHeaders["Idempotency-Key"] = idempotencyKey;
  }

  let attempt = 0;

  while (true) {
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        credentials: "include",
        headers: reqHeaders,
        body:
          body === undefined
            ? undefined
            : body instanceof FormData
              ? body
              : JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      if (method === "GET" && attempt < retries) {
        attempt += 1;
        await sleep(250 * Math.pow(2, attempt - 1));
        continue;
      }
      throw mapNetworkError(path);
    }

    let parsedBody: unknown = null;
    const text = await response.text();
    if (text.length > 0) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = null;
      }
    }

    if (!response.ok) {
      if (response.status >= 500 && method === "GET" && attempt < retries) {
        attempt += 1;
        await sleep(250 * Math.pow(2, attempt - 1));
        continue;
      }
      const apiErr = mapHttpError(
        response.status,
        parsedBody && typeof parsedBody === "object"
          ? (parsedBody as Record<string, unknown>)
          : null,
        path
      );
      if (
        response.status === 401 &&
        path !== "/auth/login" &&
        path !== "/auth/me" &&
        !path.startsWith("/patient-auth/") &&
        !path.startsWith("/patient/me/")
      ) {
        inMemoryBearerToken = null;
        onUnauthorizedHandler?.();
      }
      throw apiErr;
    }

    if (!schema) {
      return parsedBody as T;
    }

    const result = schema.safeParse(parsedBody);
    if (!result.success) {
      // Never log the payload — only throw a safe error with endpoint name.
      throw new ApiError({
        status: 502,
        code: "SCHEMA_VALIDATION_ERROR",
        endpoint: path,
        message: `Unexpected response from server (${path}).`,
        isServiceUnavailable: true,
      });
    }

    return result.data;
  }
}
