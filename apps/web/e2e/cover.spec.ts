import { expect, test, type Page } from "./fixtures";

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

test.describe("Cover · demo mode", () => {
  test.beforeEach(async ({ page }) => setMode(page, "demo"));

  test("quote, payout curve, gap distribution, largest drops, trust note", async ({ page }) => {
    await page.goto("/app/cover");
    await expect(page.getByRole("heading", { name: "Cover", level: 1 })).toBeVisible();
    await expect(page.getByTestId("cover-premium")).toContainText("$");
    await expect(page.getByTestId("cover-prob")).toContainText("%");
    await expect(page.getByTestId("payout-curve")).toBeVisible();
    await expect(page.getByTestId("gap-histogram")).toContainText("weekends");
    await expect(page.getByTestId("cover-largest").locator("li")).toHaveCount(3);
    await expect(page.getByTestId("cover-trust")).toContainText("settler key");
    await expect(page.getByTestId("cover-demo-note")).toBeVisible();
    await expect(page.locator("main")).not.toContainText("NaN");
  });

  test("changing stock and strike re-prices", async ({ page }) => {
    await page.goto("/app/cover");
    const before = await page.getByTestId("cover-premium").textContent();
    await page.getByTestId("cover-stock-TSLA").click();
    await expect(page.getByTestId("cover-premium")).not.toHaveText(before ?? "", {
      timeout: 15_000,
    });
    await expect(page.getByTestId("gap-histogram")).toBeVisible();
    const tsla = await page.getByTestId("cover-premium").textContent();
    await page.getByTestId("cover-strike").fill("200");
    await expect(page.getByTestId("cover-strike-value")).toHaveText("2.00%");
    await expect(page.getByTestId("cover-premium")).not.toHaveText(tsla ?? "", { timeout: 15_000 });
  });

  test("premium opens its formula drawer", async ({ page }) => {
    await page.goto("/app/cover");
    await page.getByTestId("cover-premium").click();
    await expect(page.getByRole("dialog")).toContainText("fair + λ × stress");
  });
});

test.describe("Cover · API", () => {
  test("rejects bad terms and never leaks a key", async ({ request }) => {
    expect((await request.get("/api/cover?stock=ZZZ&mode=demo")).status()).toBe(400);
    expect((await request.get("/api/cover?strike=6000&mode=demo")).status()).toBe(400);
    expect(
      (await request.post("/api/cover/quote", { data: { stock: "NVDA", buyer: "nope" } })).status(),
    ).toBe(400);
    const r = await request.get("/api/cover?mode=demo");
    const text = await r.text();
    expect(text).not.toMatch(/QUOTE_SIGNER|FAUCET_SECRET|CG-[A-Za-z0-9]{10,}/);
  });
});

test.describe("Cover · live devnet", () => {
  test.skip(!LIVE, "E2E_LIVE=0");

  test("live quote reads the devnet pool and series", async ({ request }) => {
    const r = await request.get(
      "/api/cover?stock=NVDA&strike=500&width=1000&notional=1000&mode=live",
      { timeout: 60_000 },
    );
    expect(r.ok()).toBeTruthy();
    const j = await r.json();
    expect(j.mode).toBe("live");
    expect(j.pool.capitalUsd).toBeGreaterThan(0);
    expect(j.pricing.premiumUsd).toBeGreaterThan(0);
  });

  test("signed quote and unsigned buy_cover transaction for a buyer", async ({ request }) => {
    const r = await request.post("/api/cover/quote", {
      data: {
        stock: "NVDA",
        strike: 500,
        width: 1000,
        notional: 1000,
        buyer: "A6psJNQHMRZeJKrb33FpR6Po9K3QUwmnXjkwZMZMJP9g",
      },
      timeout: 60_000,
    });
    const j = await r.json();
    test.skip(r.status() === 409, `no series on sale: ${j.error}`);
    expect(r.ok(), JSON.stringify(j)).toBeTruthy();
    expect(j.quote.signer).toBe("BVddnFwH1m3i4otRqVZRXWoY8qLf4p6S6ShPjypy7PR3");
    expect(j.txBase64.length).toBeGreaterThan(200);
  });
});
