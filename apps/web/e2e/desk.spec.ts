import { expect, test, type Page } from "@playwright/test";

const LIVE = process.env.E2E_LIVE !== "0";

async function setMode(page: Page, mode: "demo" | "live") {
  await page.context().addCookies([
    {
      name: "uf_mode",
      value: mode,
      url: test.info().project.use.baseURL ?? "http://localhost:3200",
    },
  ]);
}

function rows(page: Page, isPhone: boolean) {
  return page.getByTestId(isPhone ? "desk-card" : "desk-row");
}

test.describe("Desk · demo mode", () => {
  test.beforeEach(async ({ page }) => setMode(page, "demo"));

  test("one row per collateral asset with both prices, grade and attribution", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/app/desk");
    await expect(page.getByRole("heading", { name: "Markets", level: 1 })).toBeVisible();
    await expect(page.getByTestId("snapshot-note")).toContainText("Recorded snapshot");
    const r = rows(page, isMobile);
    await expect(r.first()).toBeVisible();
    expect(await r.count()).toBeGreaterThanOrEqual(10);
    // The table and the phone cards both carry data-asset; pick the one that is shown.
    const nvda = page.locator(
      `[data-testid="${isMobile ? "desk-card" : "desk-row"}"][data-asset="NVDA"]`,
    );
    await expect(nvda).toContainText("$");
    await expect(nvda).toContainText("%");
    // Logos come from CoinGecko's image CDN (through next/image).
    await expect(nvda.locator('img[src*="coin-images.coingecko.com"]').first()).toBeVisible();
    await expect(
      page.getByLabel("Collateral assets").getByText("Data by CoinGecko API"),
    ).toBeVisible();
    await expect(page.getByTestId("countdown-T1")).toBeVisible();
    await expect(page.getByTestId("countdown-T2")).toBeVisible();
    // No NaN or undefined anywhere.
    await expect(page.locator("main")).not.toContainText("NaN");
    await expect(page.locator("main")).not.toContainText("undefined");
  });

  test("tabs filter by asset class and protocol", async ({ page, isMobile }) => {
    await page.goto("/app/desk");
    await page.getByTestId("tab-etf").click();
    const r = rows(page, isMobile);
    await expect(r.first()).toBeVisible();
    const assets = await r.evaluateAll((els) => els.map((e) => e.getAttribute("data-asset")));
    expect(assets.sort()).toEqual(["QQQ", "SPY"]);
    await page.getByTestId("tab-jupiter").click();
    await expect(
      page.locator(`[data-testid="${isMobile ? "desk-card" : "desk-row"}"][data-asset="TSLA"]`),
    ).toBeVisible();
    await expect(page.locator('[data-asset="MSTR"]')).toHaveCount(0);
  });

  test("status pills carry no leading dot", async ({ page }) => {
    await page.goto("/app/desk");
    await expect(page.getByTestId("desk-group").first()).toBeVisible();
    // A dot is a small round empty span inside a pill; none should exist in main.
    const dots = await page
      .locator("main span.rounded-full:empty, main span.rounded-pill:empty")
      .evaluateAll(
        (els) =>
          els.filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.width <= 8 && r.height <= 8;
          }).length,
      );
    expect(dots).toBe(0);
  });

  test("command palette finds an asset", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard shortcut is desktop");
    await page.goto("/app/desk");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByTestId("command-input").fill("nvidia");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/desk\/NVDA/);
  });

  test("every number opens its drawer", async ({ page, isMobile }) => {
    await page.goto("/app/desk");
    const row = page.locator(
      `[data-testid="${isMobile ? "desk-card" : "desk-row"}"][data-asset="NVDA"]`,
    );
    await row.getByRole("button", { name: /^\$/ }).last().click();
    const dlg = page.getByRole("dialog");
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText("NVDA shadow price");
    await expect(dlg).toContainText("Formula");
    await expect(dlg).toContainText("CoinGecko");
    await page.keyboard.press("Escape");
    await expect(dlg).toBeHidden();
  });

  test("asset detail lists sources with weights and markets", async ({ page }) => {
    await page.goto("/app/desk/NVDA");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("NVDA");
    await expect(page.getByTestId("sources-table")).toBeVisible();
    expect(await page.getByTestId("sources-table").locator("tbody tr").count()).toBeGreaterThan(5);
    await expect(page.getByTestId("asset-markets")).toContainText("xStocks");
    await page
      .getByTestId("sources-table")
      .locator("tbody tr")
      .first()
      .getByRole("button")
      .first()
      .click();
    await expect(page.getByRole("dialog")).toContainText("Share of total weight");
  });

  test("a wallet pasted into the search opens its loans", async ({ page }) => {
    await page.goto("/app/desk");
    await page.getByTestId("desk-filter").fill("UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR");
    await page.getByTestId("desk-open-wallet").click();
    await expect(page).toHaveURL(/\/app\/position\?wallet=/);
    await expect(page.getByTestId("loan-card").first()).toBeVisible();
  });
});

test.describe("Position · demo mode", () => {
  test.beforeEach(async ({ page }) => setMode(page, "demo"));

  test("loan projection: health, ladder, odds with sample size, cost, rule, fix", async ({
    page,
  }) => {
    await page.goto("/app/position?wallet=54JMujhRfdfFq7ixFu6S4LTcThihaxoz6yPzWF8MgJ4Y");
    const card = page.getByTestId("loan-card").first();
    await expect(card).toBeVisible();
    await expect(card).toContainText("Health now");
    await expect(card).toContainText("Health at shadow");
    await expect(card).toContainText("Conservative");
    await expect(card.getByTestId("price-ladder").first()).toBeVisible();
    await expect(card.getByTestId("prob-T1")).toContainText(/n=[\d,]+/);
    await expect(card.getByTestId("prob-T2")).toContainText(/n=[\d,]+/);
    await expect(card).toContainText("Cost if liquidated");
    await expect(card.getByTestId("act-verdict")).toBeVisible();
    await expect(card.getByTestId("fix-it")).toHaveAttribute("href", /\/app\/fix\?wallet=.+&loan=/);
    await expect(card).toContainText("Data by CoinGecko API");
    await card.getByTestId("prob-T2").getByRole("button").click();
    await expect(page.getByRole("dialog")).toContainText("z*");
    await page.keyboard.press("Escape");
    await expect(page.locator("main")).not.toContainText("NaN");
  });

  test("paste a wallet that is not recorded explains demo limits", async ({ page }) => {
    await page.goto("/app/position");
    await page.getByTestId("wallet-input").fill("11111111111111111111111111111111");
    await page.getByTestId("wallet-submit").click();
    await expect(page.getByTestId("position-error")).toContainText("switch to live");
  });

  test("rejects a bad address", async ({ page }) => {
    await page.goto("/app/position");
    await page.getByTestId("wallet-input").fill("not-an-address");
    await page.getByTestId("wallet-submit").click();
    await expect(page.getByText("That is not a Solana address.")).toBeVisible();
  });
});

test.describe("Live mode", () => {
  test.skip(!LIVE, "E2E_LIVE=0");
  test.beforeEach(async ({ page }) => setMode(page, "live"));

  test("desk reads live data", async ({ page, isMobile }) => {
    await page.goto("/app/desk");
    await expect(page.getByTestId("snapshot-note")).toHaveCount(0);
    await expect(rows(page, isMobile).first()).toBeVisible();
    await expect(page.locator("main")).not.toContainText("Showing the recorded snapshot");
    await expect(page.getByText(/auto-refresh 60s/)).toBeVisible();
  });

  test("api never exposes the CoinGecko key", async ({ request }) => {
    const r = await request.get("/api/desk?mode=live");
    expect(r.ok()).toBeTruthy();
    const body = await r.text();
    expect(body).not.toMatch(/CG-[A-Za-z0-9]{20,}/);
    expect(body).not.toContain("x-cg-pro-api-key");
  });

  test("position reads a real wallet from chain", async ({ page }) => {
    await page.goto("/app/position?wallet=UnsfpGYSj9aBBtvE4Bvn7XHMmv8C258rJr28pKuuSYR");
    const ok = page.getByTestId("loan-card").first();
    const empty = page.getByTestId("position-empty");
    await expect(ok.or(empty)).toBeVisible({ timeout: 80_000 });
    if (await ok.isVisible()) {
      await expect(ok).toContainText("NVDAx");
      await expect(ok.getByTestId("prob-T2")).toContainText(/n=/);
    }
  });

  test("a recorded snapshot says so and links back to live", async ({ page }) => {
    await page.goto("/app/desk?mode=demo");
    await expect(page.getByTestId("snapshot-note")).toContainText("Recorded snapshot");
    await page.getByTestId("mode-live").click();
    await expect(page.getByTestId("snapshot-note")).toHaveCount(0);
  });
});
