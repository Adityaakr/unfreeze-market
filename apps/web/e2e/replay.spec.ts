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
}

test.describe("Replay · past weekends", () => {
  test.beforeEach(async ({ page }) => setMode(page, "demo"));

  test("Nov 7-8 first: chart, stepper, loans at both prices, unfreeze, script links", async ({
    page,
  }) => {
    await page.goto("/app/replay");
    await expect(page.getByRole("heading", { name: "Replay", level: 1 })).toBeVisible();
    await expect(page.getByTestId("tab-2026-11-07-drop")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("timeline").locator("svg")).toBeVisible();
    const before = await page.getByTestId("stepper-time").innerText();
    await page.getByTestId("stepper-next").click();
    await expect(page.getByTestId("stepper-time")).not.toHaveText(before);
    await expect(page.getByTestId("replay-loan").first()).toBeVisible();
    await expect(page.getByTestId("unfreeze-market").first()).toContainText("Step");
    await expect(page.getByTestId("unfreeze-loans")).toContainText("n =");
    const links = page.getByTestId("script-links").first().locator("a");
    await expect(links.first()).toHaveAttribute("href", /research\/scripts\/replay\.ts$/);
    await expect(page.getByText("Data by CoinGecko API").first()).toBeVisible();
    await noBadText(page);
  });

  test("the other two weekends", async ({ page }) => {
    for (const id of ["2026-11-14-rally", "2026-11-23-preopen"]) {
      await page.goto(`/app/replay?event=${id}`);
      await expect(page.getByTestId(`tab-${id}`)).toHaveAttribute("aria-selected", "true");
      await expect(page.getByTestId("replay-draws")).toBeVisible();
      await noBadText(page);
    }
    await expect(page.getByTestId("replay-priced")).toContainText("Five-minute move");
  });

  test("this weekend in demo mode", async ({ page }) => {
    await page.goto("/app/replay?event=live");
    await expect(page.getByTestId("replay-live")).toBeVisible();
    await expect(page.getByTestId("live-checkpoints")).toContainText("T1");
    await noBadText(page);
  });

  test("API serves every event with its script", async ({ request }) => {
    const idx = await (await request.get("/api/replay")).json();
    expect(idx.events.map((e: { id: string }) => e.id)).toEqual([
      "2026-11-07-drop",
      "2026-11-14-rally",
      "2026-11-23-preopen",
    ]);
    const ev = await (await request.get("/api/replay/2026-11-07-drop")).json();
    expect(ev.script).toBe("research/scripts/replay.ts");
    expect(ev.timeline.length).toBeGreaterThan(500);
  });
});

test.describe("Replay · live", () => {
  test.skip(!LIVE, "E2E_LIVE=0");
  test("this weekend from the recorder", async ({ request }) => {
    const r = await (
      await request.get("/api/replay/live?mode=live&asset=NVDA", { timeout: 90_000 })
    ).json();
    expect(r.asset).toBe("NVDA");
    expect(r.timeline.length).toBeGreaterThan(1);
    expect(r.checkpoints).toHaveLength(2);
  });
});
