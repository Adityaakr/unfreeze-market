import { expect, test } from "@playwright/test";
import { connectDevnetWallet, e2eKeypair, installDevnetWallet } from "./devnet-wallet";

/**
 * The devnet replica, end to end in a browser, with a user's own wallet: a Wallet Standard wallet
 * (registered by the test, signing in Node) connects, takes replica tokens from the faucet, opens a
 * replica loan, sees it on Position through the engine and signs all three fixes; with cover
 * secrets on the server it also buys gap cover. Every action is a real devnet transaction.
 * Needs devnet, REPLICA_KEEPER_SECRET on the server, and E2E_DEVNET_WALLET (a keypair file of a
 * devnet wallet holding a little SOL) for the signed flows. Skip all with E2E_DEVNET=0.
 */
const DEVNET = process.env.E2E_DEVNET !== "0" && process.env.E2E_LIVE !== "0";
const KP = e2eKeypair();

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
  });

  test("relay refuses what it did not build, and no key leaks", async ({ request }) => {
    expect((await request.post("/api/devnet/submit", { data: {} })).status()).toBe(400);
    expect((await request.post("/api/devnet/submit", { data: { tx: "AAAA" } })).status()).toBe(400);
    expect((await request.post("/api/devnet/faucet", { data: { wallet: "nope" } })).status()).toBe(
      400,
    );
    expect((await request.post("/api/devnet/fix", { data: { kind: "steal" } })).status()).toBe(400);
    const text = await (await request.get("/api/devnet/status")).text();
    expect(text).not.toMatch(/REPLICA_KEEPER_SECRET|\[\d+(,\d+){60,}\]/);
  });

  test("a healthy loan cannot be liquidated", async ({ request }) => {
    const d = (await (await request.get("/api/devnet/status")).json()) as {
      positions: { obligation: string; health: number | null }[];
    };
    const healthy = d.positions.find((p) => p.health !== null && p.health > 1.2)!;
    const r = await request.post("/api/devnet/liquidate", {
      data: {
        wallet: "E3a8LvXqMzWKLJVxnLrRS9FJ2xcFJTn2NXf4v73FcL9P",
        obligation: healthy.obligation,
      },
    });
    expect(r.status()).toBe(409);
    expect(((await r.json()) as { error: string }).error).toContain("healthy");
  });
});

test.describe("Devnet · relay tickets", () => {
  test.skip(!DEVNET || !KP, "E2E_DEVNET_WALLET not set");

  test("a signed transaction needs the ticket of its own build", async ({ request }) => {
    const { VersionedTransaction } = await import("@solana/web3.js");
    const build = async (shares: number) =>
      (await (
        await request.post("/api/devnet/open", {
          data: {
            wallet: KP!.publicKey.toBase58(),
            market: "jupiter-lend",
            symbol: "SPYx",
            shares,
            borrowUsd: 0,
          },
        })
      ).json()) as { txBase64: string; ticket: string };
    const a = await build(0.01);
    const b = await build(0.02);
    const tx = VersionedTransaction.deserialize(Buffer.from(a.txBase64, "base64"));
    tx.sign([KP!]);
    const signed = Buffer.from(tx.serialize()).toString("base64");
    expect((await request.post("/api/devnet/submit", { data: { tx: signed } })).status()).toBe(400);
    expect(
      (
        await request.post("/api/devnet/submit", { data: { tx: signed, ticket: b.ticket } })
      ).status(),
    ).toBe(403);
  });
});

test.describe("Devnet · your own wallet", () => {
  test.skip(!DEVNET || !KP, "E2E_DEVNET_WALLET not set");
  test.skip(({ isMobile }) => isMobile, "one viewport is enough for the signed flow");
  test.setTimeout(300_000);

  test("faucet, open a replica loan, see it on Position, sign every fix", async ({ page }) => {
    const wallet = await installDevnetWallet(page, KP!);
    await page.goto("/app/devnet");
    await expect(page.getByRole("heading", { name: "Devnet live", level: 1 })).toBeVisible();
    await expect(page.getByTestId("devnet-feeds-kamino-xstocks")).toContainText("TSLAx");
    await expect(page.getByTestId("network-switch").locator('[data-net="devnet"]')).toHaveAttribute(
      "aria-checked",
      "true",
    );
    // The app offers no wallet of its own: only wallets the browser has.
    await expect(page.getByText("demo wallet", { exact: false })).toHaveCount(0);

    await connectDevnetWallet(page.getByTestId("devnet-page"));
    await expect(page.getByTestId("devnet-address")).toHaveAttribute("href", new RegExp(wallet));

    await page.getByTestId("devnet-fund").click();
    await expect(page.getByTestId("devnet-msg").first()).toContainText(/Sent|funded in the last/, {
      timeout: 60_000,
    });

    await page.getByTestId("devnet-market").selectOption("kamino-xstocks");
    await page.getByTestId("devnet-symbol").selectOption("TSLAx");
    await page.getByTestId("devnet-shares").fill("2");
    await page.getByTestId("devnet-open-loan").click();
    await expect(page.getByTestId("devnet-open").getByTestId("devnet-tx")).toBeVisible({
      timeout: 90_000,
    });

    await page.getByTestId("devnet-open-position").click();
    await expect(page).toHaveURL(new RegExp(`/app/position\\?net=devnet&wallet=${wallet}`));
    await expect(page.getByTestId("position-result")).toBeVisible({ timeout: 60_000 });
    const card = page.getByTestId("loan-card").first();
    await expect(card).toContainText("replica");
    await expect(page.locator("main")).not.toContainText("NaN");

    await card.getByTestId("fix-it").click();
    await expect(page).toHaveURL(/\/app\/devnet\/fix/);
    await connectDevnetWallet(page.getByTestId("devnet-fix"));
    for (const [kind, amount] of [
      ["repay-from-wallet", "25"],
      ["add-collateral", "0.5"],
      ["repay-with-collateral", "0.25"],
    ] as const) {
      const box = page.getByTestId(`devnet-fix-${kind}`);
      await box.getByRole("textbox").fill(amount);
      await box.getByTestId(`devnet-sign-${kind}`).click();
      await expect(box.getByTestId("devnet-tx")).toBeVisible({ timeout: 90_000 });
    }
  });

  test("buys gap cover with the same wallet", async ({ page }) => {
    test.skip(process.env.E2E_DEVNET_COVER !== "1", "E2E_DEVNET_COVER=1 (needs the cover secrets)");
    await installDevnetWallet(page, KP!);
    await page.context().addCookies([
      {
        name: "uf_mode",
        value: "live",
        url: test.info().project.use.baseURL ?? "http://localhost:3200",
      },
    ]);
    await page.goto("/app/cover");
    const buy = page.getByTestId("cover-buy");
    await connectDevnetWallet(buy);
    await buy.getByTestId("cover-faucet").click();
    await expect(buy.getByTestId("cover-buy-msg")).toContainText(/Sent|already|minutes/, {
      timeout: 60_000,
    });
    await buy.getByTestId("cover-buy-button").click();
    await expect(buy.getByTestId("cover-bought")).toContainText("Policy created on devnet", {
      timeout: 90_000,
    });
  });
});
