import { expect, test } from "./fixtures";

/** CoinGecko-backed screens and routes. These read CoinGecko live; skip with E2E_LIVE=0. */
test.skip(process.env.E2E_LIVE === "0", "live CoinGecko reads");

test.describe("CoinGecko", () => {
  test("asset page shows RWA, perps, pools, chart, live trades and attribution", async ({
    page,
  }) => {
    await page.goto("/app/asset/TSLAx");
    await expect(page.getByRole("heading", { name: "TSLAx", level: 1 })).toBeVisible();
    await expect(page.getByTestId("cg-kpis")).toContainText("$");
    await expect(page.getByTestId("perps-table").locator("tbody tr").first()).toBeVisible();
    await expect(page.getByTestId("pools-table")).toContainText("TSLAx");
    await expect(page.getByTestId("weekend-chart")).toBeVisible();
    await expect(page.getByTestId("issuers-table")).toContainText("Loan collateral");
    await expect(page.getByTestId("live-badge")).toHaveAttribute("data-status", /ws|rest/, {
      timeout: 45_000,
    });
    await expect(page.getByTestId("live-trades").locator("tbody tr").first()).toContainText("$", {
      timeout: 45_000,
    });
    expect(await page.getByText("Data by CoinGecko API").count()).toBeGreaterThan(3);
    await expect(page.locator("main")).not.toContainText("NaN");
  });

  test("treasury asset shows the treasury card; ticker alias resolves", async ({ page }) => {
    await page.goto("/app/asset/MSTR");
    await expect(page.getByRole("heading", { name: "MSTRx", level: 1 })).toBeVisible();
    await expect(page.getByTestId("treasury")).toContainText("BTC");
  });

  test("markets lists all 13 collateral stocks with CoinGecko logos", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/app/markets");
    await expect(page).toHaveURL(/\/app\/desk$/);
    const id = isMobile ? "desk-card" : "desk-row";
    const rows = page.getByTestId(id);
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBe(13);
    await expect(
      page.locator(
        `[data-testid="${id}"][data-asset="NVDA"] img[src*="coin-images.coingecko.com"]`,
      ),
    ).toBeVisible();
    // 7-day line and 24h volume come from CoinGecko /rwas/markets.
    if (!isMobile) await expect(rows.first()).toContainText("$");
  });

  test("how-we-use page lists endpoints and loads a live sample", async ({ page }) => {
    await page.goto("/app/coingecko");
    await expect(page.getByTestId("cg-catalog").first()).toContainText("/rwas/");
    await page.getByTestId("sample-derivatives").click();
    await expect(page.getByText(/GET \/derivatives\?rwa_ids=tesla/)).toBeVisible();
  });

  test("routes never carry the API key", async ({ request }) => {
    const key = process.env.COINGECKO_API_KEY;
    for (const path of [
      "/api/cg/asset/TSLAx",
      "/api/cg/market",
      "/api/cg/usage",
      "/api/cg/usage?sample=key",
      "/api/cg/logos",
    ]) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      const text = await res.text();
      expect(text).not.toMatch(/x[-_]cg[-_]pro[-_]api[-_]key/i);
      if (key) expect(text.includes(key), path).toBe(false);
    }
    const unknown = await request.get("/api/cg/asset/NOPE");
    expect(unknown.status()).toBe(404);
  });
});
