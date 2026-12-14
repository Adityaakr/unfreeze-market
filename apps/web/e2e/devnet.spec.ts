import { expect, test } from "./fixtures";
import {
  addPriorityFee,
  connectDevnetWallet,
  e2eKeypair,
  installDevnetWallet,
} from "./devnet-wallet";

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

  // The relay only sends a transaction devnet accepts, so the wallet needs SPYx first. A 429 means
  // it was funded in the last few minutes, a 409 that it already holds plenty.
  test.beforeAll(async ({ request }) => {
    const r = await request.post("/api/devnet/faucet", {
      data: { wallet: KP!.publicKey.toBase58() },
    });
    expect([200, 409, 429], await r.text()).toContain(r.status());
  });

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

  test("the relay sends a build the wallet gave a priority fee, not one it changed", async ({
    request,
  }) => {
    const { PublicKey, SystemProgram, Transaction, VersionedTransaction } =
      await import("@solana/web3.js");
    const build = async () =>
      (await (
        await request.post("/api/devnet/open", {
          data: {
            wallet: KP!.publicKey.toBase58(),
            market: "jupiter-lend",
            symbol: "SPYx",
            shares: 0.01,
            borrowUsd: 0,
          },
        })
      ).json()) as { txBase64: string; ticket: string };
    const a = await build();
    const tampered = Transaction.from(Buffer.from(a.txBase64, "base64"));
    tampered.add(
      SystemProgram.transfer({
        fromPubkey: KP!.publicKey,
        toPubkey: new PublicKey("3YkbWehbZ5EXTu9LQFpEByCAW4uw89SoYoo93XBBke9G"),
        lamports: 1_000,
      }),
    );
    tampered.sign(KP!);
    const bad = await request.post("/api/devnet/submit", {
      data: { tx: tampered.serialize().toString("base64"), ticket: a.ticket },
    });
    expect(bad.status()).toBe(403);
    expect(((await bad.json()) as { error: string }).error).toContain("changed the transaction");

    const tx = addPriorityFee(VersionedTransaction.deserialize(Buffer.from(a.txBase64, "base64")));
    expect(tx.message.compiledInstructions.length).toBeGreaterThan(
      VersionedTransaction.deserialize(Buffer.from(a.txBase64, "base64")).message
        .compiledInstructions.length,
    );
    tx.sign([KP!]);
    const ok = await request.post("/api/devnet/submit", {
      data: { tx: Buffer.from(tx.serialize()).toString("base64"), ticket: a.ticket },
    });
    expect(ok.status(), await ok.text()).toBe(200);
  });
});

test.describe("Devnet · open-a-loan pickers", () => {
  test.skip(!DEVNET, "E2E_DEVNET=0");

  test("market cards and the collateral list work from the keyboard", async ({ page }) => {
    await page.goto("/app/portfolio");
    const market = page.getByRole("radiogroup", { name: "Market" });
    await expect(market.getByRole("radio")).toHaveCount(2);
    const kamino = page.getByTestId("devnet-market-kamino-xstocks");
    const jupiter = page.getByTestId("devnet-market-jupiter-lend");
    await expect(kamino).toHaveAttribute("aria-checked", "true");
    await kamino.focus();
    await page.keyboard.press("ArrowRight");
    await expect(jupiter).toHaveAttribute("aria-checked", "true");
    await expect(jupiter).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(kamino).toHaveAttribute("aria-checked", "true");

    const symbol = page.getByTestId("devnet-symbol");
    await expect(symbol).toHaveAttribute("aria-expanded", "false");
    await symbol.focus();
    await page.keyboard.press("Enter");
    const list = page.getByRole("listbox", { name: "Collateral" });
    await expect(list).toBeFocused();
    await expect(list.getByRole("option")).toHaveCount(6);
    await expect(list.getByRole("option", { selected: true })).toContainText("TSLAx");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await expect(symbol).toBeFocused();
    await expect(symbol).toHaveAttribute("data-value", "CRCLx");

    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("n");
    await page.keyboard.press("Enter");
    await expect(symbol).toHaveAttribute("data-value", "NVDAx");
    await page.keyboard.press("Space");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(symbol).toHaveAttribute("data-value", "NVDAx");
    await expect(page.locator("main")).not.toContainText(/NaN|undefined/);
  });
});

test.describe("Devnet · your own wallet", () => {
  test.skip(!DEVNET || !KP, "E2E_DEVNET_WALLET not set");
  test.skip(({ isMobile }) => isMobile, "one viewport is enough for the signed flow");
  test.setTimeout(300_000);

  test("test funds, open a loan in Portfolio, sign every fix", async ({ page }) => {
    const wallet = await installDevnetWallet(page, KP!);
    await page.goto("/app/portfolio");
    await expect(page.getByRole("heading", { name: "Portfolio", level: 1 })).toBeVisible();
    // One product: no network switch, no replica or demo labels, no wallet of its own.
    await expect(page.getByTestId("network-switch")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(/replica|demo/i);

    await connectDevnetWallet(page.getByTestId("devnet-page"));
    await expect(page.getByTestId("devnet-address")).toHaveAttribute("href", new RegExp(wallet));

    await page.getByTestId("devnet-fund").click();
    await expect(page.getByTestId("devnet-msg").first()).toContainText(/Sent|funded in the last/, {
      timeout: 60_000,
    });

    await page.getByTestId("devnet-market-kamino-xstocks").click();
    await expect(page.getByTestId("devnet-market-kamino-xstocks")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.getByTestId("devnet-symbol").click();
    await page.getByRole("option", { name: /TSLAx/ }).click();
    await expect(page.getByTestId("devnet-symbol")).toHaveAttribute("data-value", "TSLAx");
    await page.getByTestId("devnet-shares").fill("2");
    await page.getByTestId("devnet-open-loan").click();
    await expect(page.getByTestId("devnet-open").getByTestId("devnet-tx")).toBeVisible({
      timeout: 90_000,
    });

    await expect(page).toHaveURL(new RegExp(`/app/portfolio\\?wallet=${wallet}`));
    await expect(page.getByTestId("position-result")).toBeVisible({ timeout: 60_000 });
    const card = page.getByTestId("loan-card").first();
    await expect(card).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("main")).not.toContainText(/replica|NaN/);

    // The wallet stays connected across the app.
    await card.getByTestId("fix-it").click();
    await expect(page).toHaveURL(/\/app\/portfolio\/fix/);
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

  test("opens a Jupiter Lend loan, refreshes, and reads the wallet's cover", async ({ page }) => {
    const wallet = await installDevnetWallet(page, KP!);
    await page.goto("/app/portfolio");
    await connectDevnetWallet(page.getByTestId("devnet-page"));
    await expect(page.getByTestId("devnet-address")).toHaveAttribute("href", new RegExp(wallet));

    await page.getByTestId("devnet-fund").click();
    await expect(page.getByTestId("devnet-msg").first()).toContainText(/Sent|funded in the last/, {
      timeout: 60_000,
    });
    await page.getByRole("button", { name: "Refresh" }).click();

    await page.getByTestId("devnet-market-jupiter-lend").click();
    await expect(page.getByTestId("devnet-market-jupiter-lend")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.getByTestId("devnet-symbol").click();
    await page.getByRole("option", { name: /SPYx/ }).click();
    await expect(page.getByTestId("devnet-symbol")).toHaveAttribute("data-value", "SPYx");
    await page.getByTestId("devnet-shares").fill("1");
    await page.getByTestId("devnet-open-loan").click();
    await expect(page.getByTestId("devnet-open").getByTestId("devnet-tx")).toBeVisible({
      timeout: 90_000,
    });

    await expect(page).toHaveURL(new RegExp(`/app/portfolio\\?wallet=${wallet}`));
    await expect(page.getByTestId("position-result")).toBeVisible({ timeout: 60_000 });
    await expect(
      page
        .getByTestId("loan-card")
        .filter({ hasText: /Jupiter/ })
        .first(),
    ).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("main")).not.toContainText(/replica|NaN/);
    await expect(page.getByText("Your gap cover")).toBeVisible();
    await expect(page.getByText("Reading policies…")).toHaveCount(0, { timeout: 60_000 });
  });

  test("claims a policy once its series has settled", async ({ page, request }) => {
    const r = await request.get(`/api/cover/policies?buyer=${KP!.publicKey.toBase58()}`);
    const { policies = [] } = (await r.json()) as {
      policies?: { claimed: boolean; seriesStatus?: string }[];
    };
    test.skip(
      !policies.some((p) => !p.claimed && p.seriesStatus === "settled"),
      "no settled, unclaimed policy in this wallet",
    );
    await installDevnetWallet(page, KP!);
    await page.goto("/app/portfolio");
    await connectDevnetWallet(page.getByTestId("devnet-page"));
    const list = page.getByTestId("devnet-policies");
    await expect(list).toBeVisible({ timeout: 60_000 });
    await list.getByRole("button", { name: "Claim" }).first().click();
    // The button leaves once the claim lands, and the row reads "claimed $…".
    await expect(list).toContainText(/claimed \$/, { timeout: 90_000 });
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
    await expect(buy.getByTestId("cover-bought")).toContainText("Policy created", {
      timeout: 90_000,
    });
  });
});
