import { expect, test } from "@playwright/test";

// Reads the recorder's live API (the forecast, its preview and the minute timeline).
const LIVE = process.env.E2E_LIVE !== "0";

test.describe("Called shot", () => {
  test.skip(!LIVE, "reads the recorder");

  test("hash, countdown, timeline scrubber and the per-stock call", async ({ page }) => {
    await page.goto("/app/called-shot");
    await expect(page.getByRole("heading", { name: "Called shot", level: 1 })).toBeVisible();
    await expect(page.getByTestId("countdown")).toBeVisible();
    await expect(page.getByTestId("forecast-hash")).toHaveText(/^[0-9a-f]{64}$/);
    await expect(page.getByTestId("reopen-chart")).toBeVisible();
    const scrub = page.getByTestId("scrubber");
    await scrub.focus();
    await page.keyboard.press("Home");
    await expect(page.getByTestId("play-reopen")).toHaveText("Play");
    await expect(page.locator("main")).toContainText("NVDA");
    await expect(page.locator("main")).not.toContainText("NaN");
    await expect(page.locator("main")).not.toContainText("undefined");
  });

  test("switches the featured stock", async ({ page }) => {
    await page.goto("/app/called-shot?asset=TSLA");
    await expect(page.getByRole("img", { name: /TSLA: shadow price/ })).toBeVisible();
  });

  test("api: the recorder's forecast routes answer", async ({ request }) => {
    const r = await request.get(
      "https://recorder-production-0e34e716.up.railway.app/api/forecast/preview",
    );
    expect(r.ok()).toBe(true);
    const j = await r.json();
    expect(j.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(j.file.loans).toBeNull();
  });
});
