import { expect, test } from "@playwright/test";

/**
 * The devnet replica, end to end in a browser: a fresh demo wallet, demo funds, open a replica
 * loan with a real signed devnet transaction, see it on Position through the engine, and fix it
 * with a second signed transaction. Needs devnet and, for the faucet, REPLICA_KEEPER_SECRET on the
 * server. Skip with E2E_DEVNET=0.
 */
const DEVNET = process.env.E2E_DEVNET !== "0" && process.env.E2E_LIVE !== "0";

test.describe("Devnet · API", () => {
  test.skip(!DEVNET, "E2E_DEVNET=0");

  test("status reads the replica markets and seeded loans", async ({ request }) => {
    const r = await request.get("/api/devnet/status");
    expect(r.status()).toBe(200);
    const d = (await r.json()) as {
      markets: { key: string; feeds: { pricePerShare: number; open: boolean }[] }[];
      positions: { health: number | null }[];
    };
    expect(d.markets.map((m) => m.key).sort()).toEqual(["jupiter-lend", "kamino-xstocks"]);
    for (const m of d.markets) for (const f of m.feeds) expect(f.pricePerShare).toBeGreaterThan(0);
    expect(d.positions.length).toBeGreaterThanOrEqual(10);
    expect(d.positions.some((p) => p.health !== null && p.health < 1.1)).toBe(true);
  });

  test("relay refuses what it should not send, and no key leaks", async ({ request }) => {
    expect((await request.post("/api/devnet/submit", { data: {} })).status()).toBe(400);
    expect((await request.post("/api/devnet/submit", { data: { tx: "AAAA" } })).status()).toBe(400);
    expect((await request.post("/api/devnet/faucet", { data: { wallet: "nope" } })).status()).toBe(
      400,
    );
    expect((await request.post("/api/devnet/fix", { data: { kind: "steal" } })).status()).toBe(400);
    const text = await (await request.get("/api/devnet/status")).text();
    expect(text).not.toMatch(/REPLICA_KEEPER_SECRET|\[\d+(,\d+){60,}\]/);
  });
});

test.describe("Devnet · demo wallet flow", () => {
  test.skip(!DEVNET, "E2E_DEVNET=0");
  test.skip(({ isMobile }) => isMobile, "one viewport is enough for the signed flow");
  test.setTimeout(240_000);

  test("open a replica loan, see it on Position, fix it", async ({ page }) => {
    await page.goto("/app/devnet");
    await expect(page.getByRole("heading", { name: "Devnet live", level: 1 })).toBeVisible();
    await expect(page.getByTestId("devnet-feeds-kamino-xstocks")).toContainText("TSLAx");
    await expect(page.getByTestId("devnet-replicas")).toBeVisible();
    await expect(page.getByTestId("network-switch").locator('[data-net="devnet"]')).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await page.getByTestId("devnet-demo-wallet").click();
    await expect(page.getByTestId("devnet-wallet")).toBeVisible();
    const wallet = await page
      .getByTestId("devnet-address")
      .getAttribute("href")
      .then((h) => h!.split("/address/")[1]!.split("?")[0]!);

    await page.getByTestId("devnet-fund").click();
    await expect(page.getByTestId("devnet-msg").first()).toContainText("Funded", {
      timeout: 60_000,
    });

    await page.getByTestId("devnet-market").selectOption("kamino-xstocks");
    await page.getByTestId("devnet-symbol").selectOption("TSLAx");
    await page.getByTestId("devnet-shares").fill("5");
    await page.getByTestId("devnet-build-open").click();
    await expect(page.getByTestId("devnet-sim")).toContainText("Simulation passed", {
      timeout: 60_000,
    });
    await page.getByTestId("devnet-sign-open").click();
    await expect(page.getByTestId("devnet-tx").first()).toBeVisible({ timeout: 90_000 });

    await page.getByTestId("devnet-open-position").click();
    await expect(page).toHaveURL(new RegExp(`/app/position\\?net=devnet&wallet=${wallet}`));
    await expect(page.getByTestId("position-result")).toBeVisible({ timeout: 60_000 });
    const card = page.getByTestId("loan-card").first();
    await expect(card).toContainText("TSLAx");
    await expect(card).toContainText("replica");
    await expect(page.locator("main")).not.toContainText("NaN");

    await card.getByTestId("fix-it").click();
    await expect(page).toHaveURL(/\/app\/devnet\/fix/);
    const repay = page.getByTestId("devnet-fix-repay-from-wallet");
    await repay.getByRole("textbox").fill("50");
    await repay.getByRole("button", { name: "Build and simulate" }).click();
    await expect(repay.getByTestId("devnet-sim")).toContainText("Simulation passed", {
      timeout: 60_000,
    });
    await repay.getByTestId("devnet-sign-repay-from-wallet").click();
    await expect(repay.getByTestId("devnet-tx")).toBeVisible({ timeout: 90_000 });

    for (const [kind, amount] of [
      ["add-collateral", "0.5"],
      ["repay-with-collateral", "0.25"],
    ] as const) {
      const box = page.getByTestId(`devnet-fix-${kind}`);
      await box.getByRole("textbox").fill(amount);
      await box.getByRole("button", { name: "Build and simulate" }).click();
      await expect(box.getByTestId("devnet-sim")).toContainText("Simulation passed", {
        timeout: 60_000,
      });
      await box.getByTestId(`devnet-sign-${kind}`).click();
      await expect(box.getByTestId("devnet-tx")).toBeVisible({ timeout: 90_000 });
    }
  });
});

test.describe("Devnet · cover with the demo wallet", () => {
  // Needs QUOTE_SIGNER_SECRET and COVER_FAUCET_SECRET on the server (production has them).
  test.skip(!DEVNET || process.env.E2E_DEVNET_COVER !== "1", "E2E_DEVNET_COVER=1 to run");
  test.skip(({ isMobile }) => isMobile, "one viewport is enough for the signed flow");
  test.setTimeout(180_000);

  test("the demo wallet buys a gap-cover policy on devnet", async ({ page }) => {
    await page.context().addCookies([
      {
        name: "uf_mode",
        value: "live",
        url: test.info().project.use.baseURL ?? "http://localhost:3200",
      },
    ]);
    await page.goto("/app/cover");
    const buy = page.getByTestId("cover-buy");
    await buy.getByRole("button", { name: "Connect wallet" }).click();
    await buy.getByRole("menuitem", { name: "Unfreeze demo wallet (devnet)" }).click();
    await buy.getByTestId("cover-faucet").click();
    await expect(buy.getByTestId("cover-buy-msg")).toContainText("Sent", { timeout: 60_000 });
    await buy.getByTestId("cover-buy-button").click();
    await expect(buy.getByTestId("cover-bought")).toContainText("Policy created on devnet", {
      timeout: 90_000,
    });
  });
});
