import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { server } from "@/lib/mocks/server";
import { getMockState, resetMockStore, setMockStaff } from "@/lib/mocks/store";
import { DEMO_ACCOUNTS } from "@/lib/mocks/fixtures/seed";
import { setInMemoryAuthToken } from "@/lib/api/client";
import {
  approveAccessRequest,
  createAccessRequest,
  denyAccessRequest,
  getPatientSummary,
  lookupByCardRef,
  reissueCard,
  revokeCard,
  revokeGrant,
} from "@/lib/api/endpoints";
import { AuthProvider, useAuth } from "@/lib/auth/session";
import { ToastProvider } from "@/components/ui";
import DashboardPage from "@/app/(staff)/dashboard/page";
import AuditPage from "@/app/(staff)/audit/page";
import PatientHubPage from "@/app/(staff)/patients/[id]/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/patients/ILR-4829-K2M1",
  useParams: () => ({ id: "ILR-4829-K2M1" }),
  useSearchParams: () => new URLSearchParams(),
}));

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  resetMockStore();
  setInMemoryAuthToken(null);
});
afterAll(() => server.close());

function signInAccount(index: number) {
  const acct = DEMO_ACCOUNTS[index]!;
  const { password: _p, label: _l, ...staff } = acct;
  void _p;
  void _l;
  setMockStaff(staff);
  setInMemoryAuthToken(`mock_tok_${staff.staff_id}`);
  return staff;
}

describe("Access-isolation suite (PRD: zero unauthorized disclosures)", () => {
  it("blocks registration clerk from clinical tabs and forbidden routes (/dashboard, /audit)", async () => {
    signInAccount(2); // Hospital B Clerk
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <AuthProvider>
            <PatientHubPage />
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    );

    expect(
      await screen.findByRole("heading", { name: /Amara Okafor/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /^Visits/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /^Lab results/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /Request test/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/13\.4/)).not.toBeInTheDocument();
    unmount();

    const { unmount: unmountDash } = render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <AuthProvider>
            <DashboardPage />
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    );
    expect(await screen.findByText(/Not available for your role/i)).toBeInTheDocument();
    unmountDash();

    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <AuthProvider>
            <AuditPage />
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    );
    expect(await screen.findByText(/Not available for your role/i)).toBeInTheDocument();
  });

  it("enforces zero clinical disclosure before approval, on denial, on revoke, and clears cache on logout", async () => {
    signInAccount(3); // Hospital B Clinician

    // 1. No grant -> 403
    await expect(getPatientSummary("ILR-4829-K2M1")).rejects.toMatchObject({ status: 403 });

    // 2. Denied grant -> 403
    const req1 = await createAccessRequest({
      patient_id: "ILR-4829-K2M1",
      scope: ["DIAGNOSTIC_RESULTS"],
      purpose: "Diagnostic review",
    });
    await denyAccessRequest(req1.grant_id);
    await expect(getPatientSummary("ILR-4829-K2M1")).rejects.toMatchObject({ status: 403 });

    // 3. Approved grant -> succeeds, then revoked grant -> 403
    const req2 = await createAccessRequest({
      patient_id: "ILR-4829-K2M1",
      scope: ["DIAGNOSTIC_RESULTS"],
      purpose: "Diagnostic review",
    });
    await approveAccessRequest(req2.grant_id, { duration_minutes: 10 });
    const summary = await getPatientSummary("ILR-4829-K2M1");
    expect(summary.results.length).toBeGreaterThan(0);

    await revokeGrant(req2.grant_id);
    await expect(getPatientSummary("ILR-4829-K2M1")).rejects.toMatchObject({ status: 403 });

    // 4. Logout clears React Query cache completely
    const qc = new QueryClient();
    qc.setQueryData(["patient-summary", "ILR-4829-K2M1"], summary);
    expect(qc.getQueryCache().getAll().length).toBeGreaterThan(0);

    function LogoutButton() {
      const { signOut } = useAuth();
      return (
        <button type="button" onClick={() => void signOut()}>
          Trigger logout
        </button>
      );
    }

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <LogoutButton />
        </AuthProvider>
      </QueryClientProvider>
    );

    await user.click(screen.getByRole("button", { name: /Trigger logout/i }));
    await waitFor(() => {
      expect(qc.getQueryCache().getAll()).toHaveLength(0);
    });
  });

  it("revokes old card, rejects old QR scan, and reissues card keeping the same Health ID", async () => {
    signInAccount(0); // Hospital A Clerk
    const oldRef = "crd_syn_active_001";

    const revoked = await revokeCard(oldRef, "Lost card");
    expect(revoked.card_status).toBe("REVOKED");

    const scanRevoked = await lookupByCardRef(oldRef);
    expect(scanRevoked.card_status).toBe("REVOKED");

    const reissued = await reissueCard(oldRef);
    expect(reissued.patient_id).toBe("ILR-4829-K2M1");
    expect(reissued.card_ref).not.toBe(oldRef);
    expect(reissued.card_status).toBe("REISSUED");

    // Old QR still resolves as REVOKED, new QR resolves as REISSUED (active)
    const oldAfterReissue = await lookupByCardRef(oldRef);
    expect(oldAfterReissue.card_status).toBe("REVOKED");
    const newAfterReissue = await lookupByCardRef(reissued.card_ref);
    expect(newAfterReissue.card_status).toBe("REISSUED");
    expect(getMockState().audit.some((e) => e.action === "CARD_REISSUED")).toBe(true);
  });
});
