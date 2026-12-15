import { expect, test, type Page } from "./fixtures";

const LIVE = process.env.E2E_LIVE !== "0";
const KAMINO = "UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR";
const NEAR_ONE = "Dia6tPTDKpoGhdXUdVcTwf9SCNkGc7MnuDNfShPaq7Da";
const JUP_OWNER = "2JzUVdwUFkrEAkK1XSALjHwuUtiaLpSMXp8XWtcBowQS";

async function setMode(page: Page, mode: "demo" | "live") {
  await page.context().addCookies([
    {
      name: "uf_mode",
      value: mode,
      url: test.info().project.use.baseURL ?? "http://localhost:3200",
    },
  ]);
}

test.describe("Fix · demo mode", () => {
  test.beforeEach(async ({ page }) => setMode(page, "demo"));

  test("picker lists wallets and opens a loan", async ({ page }) => {
    await page.goto("/app/fix");
    await expect(page.getByRole("heading", { name: "Fix", level: 1 })).toBeVisible();
    await page.getByTestId("fix-demo-wallet").filter({ hasText: "NVDAx" }).click();
    await expect(page.getByTestId("fix-loan")).toContainText("NVDAx");
    await expect(page.getByTestId("target-value")).toHaveText("1.25");
  });

  test("three options with amount, cost and health after at both prices", async ({ page }) => {
    await page.goto(`/app/fix?wallet=${KAMINO}`);
    await page.getByRole("button", { name: "2.00" }).click();
    await expect(page.getByTestId("target-value")).toHaveText("2.00");
    const opts = page.getByTestId("fix-option");
    await expect(opts).toHaveCount(3);
    for (const k of ["repay-from-wallet", "repay-with-collateral", "add-collateral"])
      await expect(page.locator(`[data-testid="fix-option"][data-kind="${k}"]`)).toBeVisible();
    const repay = page.locator('[data-testid="fix-option"][data-kind="repay-from-wallet"]');
    await expect(repay.getByTestId("fix-amount")).toContainText("USDC");
    await expect(repay).toContainText("at shadow");
    await expect(repay).toContainText("at band low");
    await expect(repay).toContainText("2.000");
    await repay.getByTestId("fix-amount").getByRole("button").click();
    await expect(page.getByRole("dialog")).toContainText("D − A / H_t");
    await page.keyboard.press("Escape");
    // Demo never builds a transaction.
    await expect(repay.getByTestId("fix-build-button")).toBeDisabled();
    await expect(page.locator("main")).toContainText("Go back to live data");
    await expect(page.locator("main")).not.toContainText("NaN");
  });

  test("healthy loan says nothing to fix and links to cover", async ({ page }) => {
    await page.goto(`/app/fix?wallet=${KAMINO}&target=1.25`);
    await expect(page.getByTestId("fix-not-needed")).toBeVisible();
    await page.getByTestId("fix-cover-link").click();
    await expect(page).toHaveURL(/\/app\/cover\?wallet=/);
    await expect(page.getByTestId("cover-view")).toContainText("Sized for the loan");
  });

  test("loan near 1.0 needs a fix at the default target", async ({ page }) => {
    await page.goto(`/app/fix?wallet=${NEAR_ONE}`);
    await expect(page.getByTestId("fix-options")).toBeVisible();
  });
});

test.describe("Fix · API", () => {
  test("rejects bad input", async ({ request }) => {
    expect((await request.get("/api/fix?wallet=nope&mode=demo")).status()).toBe(400);
    expect((await request.post("/api/fix/build", { data: { wallet: KAMINO } })).status()).toBe(400);
    expect((await request.get("/api/fix/confirm?sig=x")).status()).toBe(400);
  });

  test("signature status answers within its time limit", async ({ request }) => {
    const r = await request.get(`/api/fix/confirm?sig=${"1".repeat(64)}`, { timeout: 12_000 });
    expect([200, 502]).toContain(r.status());
    expect((await r.json()).status).toBe("pending");
  });

  test("demo plan reaches the target at the band low", async ({ request }) => {
    const r = await request.get(`/api/fix?wallet=${KAMINO}&target=1.6&mode=demo`);
    expect(r.ok()).toBeTruthy();
    const j = await r.json();
    expect(j.options).toHaveLength(3);
    for (const o of j.options) expect(o.after.conservative).toBeCloseTo(1.6, 3);
  });
});

test.describe("Fix · live", () => {
  test.skip(!LIVE, "E2E_LIVE=0");
  test.beforeEach(async ({ page }) => setMode(page, "live"));

  test("builds and simulates a repay on mainnet, sign waits for the owner's wallet", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto(`/app/fix?wallet=${JUP_OWNER}&loan=${encodeURIComponent("jup:80:959")}`);
    const repay = page.locator('[data-testid="fix-option"][data-kind="repay-from-wallet"]');
    await expect(repay).toBeVisible({ timeout: 90_000 });
    await repay.getByTestId("fix-build-button").click();
    const sim = page.getByTestId("fix-simulation");
    await expect(sim).toBeVisible({ timeout: 90_000 });
    await expect(sim).toContainText(/Simulation (passed|failed)|would|wallet/i);
    await expect(page.getByTestId("fix-preview")).toContainText("Jupiter Lend");
    await expect(page.getByTestId("fix-sign")).toContainText(
      /Connect the wallet|older|simulation failed/i,
    );
  });
});
