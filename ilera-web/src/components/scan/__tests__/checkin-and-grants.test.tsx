import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { server } from "@/lib/mocks/server";
import { resetMockStore, setMockStaff } from "@/lib/mocks/store";
import { DEMO_ACCOUNTS } from "@/lib/mocks/fixtures/seed";
import { setInMemoryAuthToken } from "@/lib/api/client";
import { AuthProvider } from "@/lib/auth/session";
import { ToastProvider } from "@/components/ui";
import CheckInPage from "@/app/(staff)/check-in/page";
import { computeRemainingSeconds } from "@/components/access/GrantTimer";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/check-in",
}));

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  resetMockStore();
  setInMemoryAuthToken(null);
});
afterAll(() => server.close());

function renderAsClerkB(ui: React.ReactElement) {
  const clerk = DEMO_ACCOUNTS[2]!;
  const { password: _p, label: _l, ...staff } = clerk;
  void _p;
  void _l;
  setMockStaff(staff);
  setInMemoryAuthToken(`mock_tok_${staff.staff_id}`);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <AuthProvider>{ui}</AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe("Check-in scan isolation, revoked card, and grant countdown", () => {
  it("shows minimum identity only on manual lookup and fires ZERO clinical summary calls", async () => {
    const user = userEvent.setup();
    let clinicalSummaryCalled = false;
    server.use(
      http.get("*/patients/:id/summary", () => {
        clinicalSummaryCalled = true;
        return HttpResponse.json({ code: "SHOULD_NOT_BE_CALLED" }, { status: 500 });
      })
    );

    renderAsClerkB(<CheckInPage />);
    const input = await screen.findByLabelText(/Health ID/i);
    await user.type(input, "ILR-4829-K2M1");
    await user.click(screen.getByRole("button", { name: /Look up patient/i }));

    expect(
      await screen.findByText(/Identity found\. Record access still needs the patient's approval/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Amara Okafor/i)).toBeInTheDocument();
    expect(clinicalSummaryCalled).toBe(false);
  });

  it("shows red revoked banner and blocks progression for revoked card", async () => {
    const user = userEvent.setup();
    renderAsClerkB(<CheckInPage />);

    const input = await screen.findByLabelText(/Health ID/i);
    await user.type(input, "ILR-7391-P4N8");
    await user.click(screen.getByRole("button", { name: /Look up patient/i }));

    expect(
      await screen.findByText(/This card has been revoked and cannot be used/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Request access/i })).not.toBeInTheDocument();
  });

  it("shows not-found guidance for unknown Health ID", async () => {
    const user = userEvent.setup();
    renderAsClerkB(<CheckInPage />);

    const input = await screen.findByLabelText(/Health ID/i);
    await user.type(input, "ILR-9999-ZZZZ");
    await user.click(screen.getByRole("button", { name: /Look up patient/i }));

    await waitFor(() => {
      expect(screen.getByText(/Card not recognised\. Try manual ID entry/i)).toBeInTheDocument();
    });
  });

  it("computes GrantTimer remaining seconds accurately with server time offset", () => {
    const now = 1_700_000_000_000;
    const expires = new Date(now + 600_000).toISOString();
    expect(computeRemainingSeconds(expires, 0, now)).toBe(600);
    // Server is 30 seconds ahead of local clock -> 570 seconds left
    expect(computeRemainingSeconds(expires, 30_000, now)).toBe(570);
    // Expired
    expect(computeRemainingSeconds(new Date(now - 5000).toISOString(), 0, now)).toBe(0);
  });
});
