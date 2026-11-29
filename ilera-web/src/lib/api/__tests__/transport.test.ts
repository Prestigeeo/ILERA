import { afterAll, beforeAll, expect, it } from "vitest";
import { server } from "@/lib/mocks/server";
import { getApiBaseUrl } from "@/lib/api/client";

beforeAll(() => server.listen());
afterAll(() => server.close());

it("intercepts unauthenticated API requests with an HTTP response", async () => {
  const response = await fetch(`${getApiBaseUrl()}/auth/me`);
  expect(response.status).toBe(401);
});
