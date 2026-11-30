import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { axe } from "jest-axe";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { server } from "@/lib/mocks/server";
import { resetMockStore, setMockStaff } from "@/lib/mocks/store";
import { DEMO_ACCOUNTS } from "@/lib/mocks/fixtures/seed";
import { setInMemoryAuthToken } from "@/lib/api/client";
import { AuthProvider } from "@/lib/auth/session";
import { ToastProvider } from "@/components/ui";
import DashboardPage from "@/app/(staff)/dashboard/page";
import AuditPage from "@/app/(staff)/audit/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/dashboard",
}));

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  resetMockStore();
  setInMemoryAuthToken(null);
});
afterAll(() => server.close());

function renderAsAdmin(ui: React.ReactElement) {
  const admin = DEMO_ACCOUNTS[4]!;
  const { password: _p, label: _l, ...staff } = admin;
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

describe("Facility Operations Dashboard & Audit Trail", () => {
  it("renders operational safety counts without SDG 12 or unavailable placeholder cards, and opens calculation drawer", async () => {
    const user = userEvent.setup();
    const { container } = renderAsAdmin(<DashboardPage />);

    expect(
      await screen.findByRole("heading", { name: /Facility Operations Dashboard/i })
    ).toBeInTheDocument();

    // SDG 12 environmental and unavailable placeholder cards must not appear on admin dashboard
    expect(screen.queryByTestId("metric-card-waste_mass_grams")).not.toBeInTheDocument();
    expect(screen.queryByTestId("metric-card-electricity_kwh")).not.toBeInTheDocument();
    expect(screen.queryByTestId("metric-card-co2e_avoided")).not.toBeInTheDocument();

    // Side-by-side safety counts
    expect(screen.getByTestId("confirmed-avoided-count")).toBeInTheDocument();
    expect(screen.getByTestId("clinically-necessary-count")).toBeInTheDocument();
    expect(screen.getByTestId("clinician-override-count")).toBeInTheDocument();

    // Open "How this is calculated" drawer on operational metric card
    const calcButtons = screen.getAllByRole("button", { name: /How this is calculated/i });
    await user.click(calcButtons[0]!);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Close$/i }));

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("renders Audit Trail with masked patient IDs and zero clinical result values", async () => {
    const { container } = renderAsAdmin(<AuditPage />);

    expect(await screen.findByRole("heading", { name: /Audit trail/i })).toBeInTheDocument();
    expect(await screen.findAllByText("ILR-****K2M1")).not.toHaveLength(0);
    // Clinical result values like 13.4 g/dL must NEVER appear in audit trail
    expect(screen.queryByText(/13\.4/)).not.toBeInTheDocument();

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
