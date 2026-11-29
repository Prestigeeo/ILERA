import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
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
import { HealthCard } from "@/components/card/HealthCard";
import NewPatientPage from "@/app/(staff)/patients/new/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/patients/new",
}));

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  resetMockStore();
  setInMemoryAuthToken(null);
});
afterAll(() => server.close());

function renderWithClerk(ui: React.ReactElement) {
  const clerk = DEMO_ACCOUNTS[0]!;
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

describe("ISO ID-1 HealthCard & Enrollment flows", () => {
  it("renders HealthCard at true 85.6mm x 54mm and encodes only the opaque card_ref in QR", async () => {
    const { container } = render(
      <div>
        <HealthCard
          side="front"
          patientName="Amara Okafor (Synthetic)"
          healthId="ILR-4829-K2M1"
          cardRef="crd_syn_active_001"
          issuerFacility="Hospital A (Synthetic)"
          issuedAt="2026-11-10T00:00:00.000Z"
          cardStatus="ACTIVE"
        />
        <HealthCard
          side="back"
          patientName="Amara Okafor (Synthetic)"
          healthId="ILR-4829-K2M1"
          cardRef="crd_syn_active_001"
          issuerFacility="Hospital A (Synthetic)"
          issuedAt="2026-11-10T00:00:00.000Z"
          cardStatus="ACTIVE"
        />
      </div>
    );

    const front = screen.getByTestId("health-card-front");
    const back = screen.getByTestId("health-card-back");
    expect(front).toHaveStyle({ width: "85.6mm", height: "54mm" });
    expect(back).toHaveStyle({ width: "85.6mm", height: "54mm" });

    const qrEl = container.querySelector("[data-qr-payload]");
    expect(qrEl?.getAttribute("data-qr-payload")).toBe("crd_syn_active_001");
    expect(qrEl?.getAttribute("data-qr-payload")).not.toContain("Amara");
    expect(qrEl?.getAttribute("data-qr-payload")).not.toContain("ILR-4829");

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("blocks future DOB and handles both duplicate 409 review and happy-path enrollment + card issue", async () => {
    const user = userEvent.setup();
    renderWithClerk(<NewPatientPage />);

    const nameInput = await screen.findByLabelText(/Full name/i);
    await user.type(nameInput, "Tunde Adeyemi (Synthetic)");
    await user.type(screen.getByLabelText(/Date of birth/i), "2099-01-01");
    await user.selectOptions(screen.getByLabelText(/^Sex/i), "Male");
    await user.type(screen.getByLabelText(/Phone number/i), "0800-000-0303");
    await user.type(screen.getByLabelText(/Area \/ Address/i), "12 Demo Crescent");
    await user.click(screen.getByRole("button", { name: /^Enroll patient$/i }));

    expect(await screen.findByText(/cannot be in the future/i)).toBeInTheDocument();

    // Trigger 409 duplicate with seeded patient name "Amara Okafor"
    await user.clear(nameInput);
    await user.type(nameInput, "Amara Okafor");
    const dobInput = screen.getByLabelText(/Date of birth/i);
    await user.clear(dobInput);
    await user.type(dobInput, "1988-04-14");
    await user.click(screen.getByRole("button", { name: /^Enroll patient$/i }));

    expect(await screen.findByText(/This patient may already be enrolled/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open existing patient/i })).toBeInTheDocument();

    // Enroll unique synthetic patient & issue card
    await user.click(screen.getByRole("button", { name: /Edit details/i }));
    await user.clear(nameInput);
    await user.type(nameInput, "Sadiq Bello (Synthetic)");
    await user.click(screen.getByRole("button", { name: /^Enroll patient$/i }));

    await waitFor(() => {
      expect(screen.getByTestId("enrolled-health-id")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /^Issue card$/i }));
    expect(await screen.findByTestId("health-card-front")).toBeInTheDocument();
    expect(screen.getByTestId("health-card-back")).toBeInTheDocument();
  });
});
