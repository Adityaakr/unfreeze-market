import { expect, test } from "./fixtures";

// Reads the recorder's live API (the forecast, its preview and the minute timeline).
const LIVE = process.env.E2E_LIVE !== "0";

test.describe("Called shot", () => {
  test.skip(!LIVE, "reads the recorder");

  test("status, beats, proof row, the call table and the timeline scrubber", async ({ page }) => {
    await page.goto("/app/called-shot");
    await expect(page.getByRole("heading", { name: "Called shot", level: 1 })).toBeVisible();
    await expect(page.getByTestId("countdown")).toContainText(
      /Forecast locks in|Locking|Reopen in|Reopened|Result/,
    );
    await expect(page.getByTestId("beats").locator("li")).toHaveCount(4);
    // The proof row: before the lock a disabled Stamp; after it the hash, Stamp and the post.
    await expect(page.getByTestId("proof")).toBeVisible();
    const hash = page.getByTestId("forecast-hash");
    if (!(await hash.count())) await expect(page.getByTestId("stamp-disabled")).toBeVisible();
    else {
      await expect(hash).toHaveAttribute("data-sha", /^[0-9a-f]{64}$/);
      await page.getByTestId("post-open").click();
      await expect(page.getByTestId("post-text")).toContainText("sha256");
      await page.keyboard.press("Escape");
    }
    expect(await page.getByTestId("call-row").count()).toBeGreaterThan(3);
    await expect(page.getByTestId("call-table")).not.toContainText("$0.00");
    await expect(page.getByTestId("reopen-chart")).toBeVisible();
    await expect(page.getByTestId("kamino-call")).toContainText("10:00 ET");
    // The record shows the bar it misses, the live result, and labels its example as picked.
    await expect(page.getByTestId("bar-beat")).toContainText("missed");
    await expect(page.getByTestId("bar-band")).toContainText("met");
    await expect(page.getByTestId("track-tonight")).toContainText("Latest call, live");
    await expect(page.getByTestId("past-weekends")).toContainText("picked as an example");
    await expect(page.getByTestId("example-weekend").locator("tbody tr")).toHaveCount(10);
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
