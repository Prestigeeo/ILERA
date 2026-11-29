import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.describe("ILERA Frontend End-to-End Demo & Safety Flows", () => {
  test("executes full cross-facility journey, negative paths, and accessibility checks", async ({
    page,
  }) => {
    // 1. Login page accessibility & sign-in as Hospital A Clerk
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /Staff sign in/i })).toBeVisible();

    const loginAxe = await new AxeBuilder({ page }).analyze();
    expect(loginAxe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

    // Invalid login shows generic error without hinting email vs password
    await page.getByLabel(/Work email/i).fill("wrong@ilera.demo");
    await page.getByLabel(/Password/i).fill("badpass");
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    await expect(page.getByText(/Check your email or password/i)).toBeVisible();

    // Quick demo login as Hospital A Clerk
    await page.getByRole("button", { name: /Hospital A · Clerk/i }).click();
    await page.waitForURL("**/check-in");

    // 2. Enroll a new synthetic patient & issue physical card
    await page.goto("/patients/new");
    await page.getByLabel(/Full name/i).fill("Tunde Adeyemi (Synthetic)");
    await page.getByLabel(/Date of birth/i).fill("1990-06-15");
    await page.getByLabel(/^Sex/i).selectOption("Male");
    await page.getByLabel(/Phone number/i).fill("0800-000-0404");
    await page.getByLabel(/Area \/ Address/i).fill("24 Victoria Demo Way");
    await page.getByRole("button", { name: /^Enroll patient$/i }).click();

    await expect(page.getByTestId("enrolled-health-id")).toBeVisible();
    await page.getByRole("button", { name: /^Issue card$/i }).click();
    await expect(page.getByTestId("health-card-front")).toBeVisible();
    await expect(page.getByTestId("health-card-back")).toBeVisible();

    // 3. Hospital B Clerk scans revoked card -> rejected, then active card -> identity only
    await page.getByLabel(/Switch demo facility account/i).selectOption("stf_clerk_b");
    await page.waitForURL("**/check-in");

    await page.getByRole("button", { name: /Scan revoked card/i }).click();
    await expect(page.getByText(/This card has been revoked and cannot be used/i)).toBeVisible();

    await page.getByRole("button", { name: /Scan active card/i }).click();
    await expect(
      page.getByText(/Identity found\. Record access still needs the patient's approval/i)
    ).toBeVisible();

    await page.getByRole("button", { name: /Request access/i }).click();
    await page.waitForURL("**/patients/ILR-4829-K2M1*");

    // Clerk must NEVER see History or Order & match tabs
    await expect(page.getByRole("tab", { name: /^History/i })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /Order & match/i })).toHaveCount(0);

    // 4. Switch to Hospital B Clinician -> request access -> verify locked before approval -> approve via OTP -> match & decide
    await page.getByLabel(/Switch demo facility account/i).selectOption("stf_clinician_b");
    await page.goto("/patients/ILR-4829-K2M1");

    // History tab is locked before patient approval
    await page.getByRole("tab", { name: /^History/i }).click();
    await expect(page.getByText(/Clinical history is locked/i)).toBeVisible();

    // Send access request
    await page.getByRole("tab", { name: /Access & card/i }).click();
    await page.getByRole("button", { name: /Send access request/i }).click();
    await expect(page.getByText(/Waiting for patient approval/i)).toBeVisible();

    // Open patient approval page in same context via href to approve
    const approvalLink = await page
      .getByRole("link", { name: /Open patient approval screen/i })
      .getAttribute("href");
    expect(approvalLink).toBeTruthy();

    const approvePage = await page.context().newPage();
    await approvePage.setViewportSize({ width: 360, height: 780 });
    await approvePage.goto(approvalLink!);
    await expect(approvePage.getByRole("heading", { name: /Record access request/i })).toBeVisible();
    await approvePage.getByRole("button", { name: /Approve for 10 minutes/i }).click();
    await expect(approvePage.getByText(/Access approved for 10 minutes/i)).toBeVisible();
    await approvePage.close();

    // Back on clinician page, reload or wait for poll to show active grant timer
    await page.reload();
    await expect(page.getByText(/Access active/i)).toBeVisible({ timeout: 10_000 });

    // Order CBC -> POTENTIAL_HISTORICAL_MATCH -> Accept prior result with required confirmations
    await page.getByRole("tab", { name: /Order & match/i }).click();
    await page.getByLabel(/Test to order/i).selectOption("58410-2");
    await page.getByLabel(/Clinical indication/i).fill("Routine outpatient review");
    await page.getByRole("button", { name: /^Request test$/i }).click();

    await expect(page.getByText(/Potential historical match found/i)).toBeVisible();
    await page.getByRole("button", { name: /Accept prior result/i }).click();
    await page
      .getByLabel(/Confirm this repeat test would otherwise have been ordered/i)
      .check();
    await page.getByLabel(/New order not performed/i).check();
    await page.getByRole("button", { name: /Save decision/i }).click();
    await expect(page.getByText(/Decision recorded \(read-only\)/i)).toBeVisible();

    // Test SERVICE_UNAVAILABLE fallback still allows clinical workflow
    await page.getByLabel(/Test to order/i).selectOption("SIM-UNAVAILABLE");
    await page.getByRole("button", { name: /^Request test$/i }).click();
    await expect(page.getByText(/Intelligence matching unavailable/i)).toBeVisible();

    // 5. Impact dashboard & Audit trail
    await page.goto("/dashboard");
    await expect(page.getByTestId("confirmed-avoided-count")).toHaveText("1");
    await expect(
      page.getByTestId("metric-card-waste_mass_grams")
    ).toContainText(/Not estimated \(no verified local coefficient\)/i);

    const dashAxe = await new AxeBuilder({ page }).analyze();
    expect(dashAxe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

    await page.goto("/audit");
    await expect(page.getByRole("heading", { name: /Audit trail/i })).toBeVisible();
    await expect(page.getByText("ILR-****K2M1").first()).toBeVisible();
  });
});
