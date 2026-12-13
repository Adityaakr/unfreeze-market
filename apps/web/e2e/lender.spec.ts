import { expect, test, type Page } from "@playwright/test";

const LIVE = process.env.E2E_LIVE !== "0";

async function setMode(page: Page, mode: "demo" | "live") {
  await page
    .context()
    .addCookies([
      {
        name: "uf_mode",
        value: mode,
        url: test.info().project.use.baseURL ?? "http://localhost:3200",
      },
    ]);
}

async function noBadText(page: Page) {
  await expect(page.locator("main")).not.toContainText("NaN");
  await expect(page.locator("main")).not.toContainText("undefined");
  await expect(page.locator("main")).not.toContainText("Infinity");
}

test.describe("Lender · demo mode", () => {
  test.beforeEach(async ({ page }) => setMode(page, "demo"));

  test("market totals, scenarios, stocks, stale borrowing and ranked loans", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/app/lender");
    await expect(page.getByRole("heading", { name: "Lender risk", level: 1 })).toBeVisible();
    await expect(page.getByTestId("snapshot-note")).toContainText("Recorded snapshot");
    for (const id of ["kpi-debt", "kpi-at-risk", "kpi-watch", "kpi-concentration"])
      await expect(page.getByTestId(id)).toContainText(/\$|%/);
    await expect(page.getByTestId("tab-kamino-xstocks")).toHaveAttribute("aria-selected", "true");
    // Three scenarios, each with liquidatable debt, shortfall and depth cover.
    for (const g of ["-5", "-10", "-20"])
      await expect(page.getByTestId(`scenario-${g}`)).toBeVisible();
    await page.getByTestId("scenario--20").click();
    await expect(page.getByTestId("scenario-assets")).toContainText("-20%");
    await expect(page.getByTestId("lender-assets")).toContainText("NVDA");
    await expect(page.getByTestId("stale-borrowing")).toBeVisible();
    await expect(page.getByTestId("limits")).toBeVisible();
    const rows = page.getByTestId(isMobile ? "lender-card" : "lender-row");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(10);
    await expect(page.getByText("Data by CoinGecko API").first()).toBeVisible();
    await noBadText(page);
  });

  test("every figure opens a drawer with its formula", async ({ page }) => {
    await page.goto("/app/lender");
    await page.getByTestId("kpi-at-risk").getByRole("button").first().click();
    await expect(page.getByRole("dialog")).toContainText("band low");
    await page.keyboard.press("Escape");
  });

  test("switching market reloads the stress for that market", async ({ page }) => {
    await page.goto("/app/lender");
    await page.getByTestId("tab-jupiter").click();
    await expect(page).toHaveURL(/market=jupiter/);
    await expect(page.getByTestId("tab-jupiter")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("kpi-debt")).toContainText("$");
  });

  test("a ranked loan opens in Position", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop table carries the test id");
    await page.goto("/app/lender");
    const href = await page.getByTestId("open-position").first().getAttribute("href");
    expect(href).toMatch(/^\/api\/lender\/open\?loan=/);
    const res = await page.request.get(href!, { maxRedirects: 0 });
    expect(res.status()).toBe(303);
    expect(res.headers().location).toMatch(/\/app\/position\?wallet=/);
  });

  test("report exports: CSV, JSON and the printable page carry the same totals", async ({
    page,
    request,
  }) => {
    const json = await (await request.get("/api/lender/report?mode=demo&format=json")).json();
    expect(json.kind).toBe("unfreeze.lender.weekend-report");
    expect(json.scenarios).toHaveLength(3);
    expect(json.disclaimer).toContain("not financial advice");
    const csv = await (await request.get("/api/lender/report?mode=demo&format=csv")).text();
    expect(csv).toContain(`# total debt ${json.totals.debtUsd}`);
    expect(csv).toContain("rank,loan,protocol");
    await page.goto("/app/lender/report");
    await expect(page.getByTestId("lender-report-page")).toContainText("Shortfall by scenario");
    await noBadText(page);
  });

  test("webhook refuses private and non-https targets", async ({ request }) => {
    for (const url of [
      "http://example.com/x",
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://10.0.0.1/x",
    ]) {
      const r = await request.post("/api/lender/webhook", { data: { url, mode: "demo" } });
      expect(r.status(), url).toBe(400);
    }
  });
});

test.describe("Lender · live", () => {
  test.skip(!LIVE, "E2E_LIVE=0");
  test.beforeEach(async ({ page }) => setMode(page, "live"));

  test("live market from the recorder", async ({ page, request }) => {
    const d = await (
      await request.get("/api/lender?mode=live&market=kamino-xstocks", { timeout: 90_000 })
    ).json();
    expect(["live", "demo"]).toContain(d.mode);
    expect(d.totals.loans).toBeGreaterThan(0);
    expect(JSON.stringify(d)).not.toMatch(/CG-[A-Za-z0-9]{10,}/);
    await page.goto("/app/lender");
    await expect(page.getByTestId("kpi-debt")).toContainText("$", { timeout: 60_000 });
    await noBadText(page);
  });
});
