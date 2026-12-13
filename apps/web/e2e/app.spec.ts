import { expect, test } from "@playwright/test";

/** One product: few destinations, old routes redirect, no network switch in the shell. */
test.describe("App · information architecture", () => {
  test("the nav lists the destinations and nothing internal", async ({ page, isMobile }) => {
    await page.goto("/app/lender");
    const nav = page.getByRole("navigation", { name: "App screens" }).filter({ visible: true });
    for (const name of ["Markets", "Lender risk", "Portfolio", "Cover", "Replay", "Alerts"])
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: /devnet/i })).toHaveCount(0);
    await expect(page.getByTestId("network-switch")).toHaveCount(0);
    if (!isMobile) await expect(page.getByTestId("topbar-connect")).toBeVisible();
  });

  test("old routes land on their new home", async ({ page }) => {
    await page.goto("/app/markets");
    await expect(page).toHaveURL(/\/app\/desk$/);
    await page.goto("/app/devnet");
    await expect(page).toHaveURL(/\/app\/portfolio$/);
    const w = "E3a8LvXqMzWKLJVxnLrRS9FJ2xcFJTn2NXf4v73FcL9P";
    await page.goto(`/app/position?net=devnet&wallet=${w}`);
    await expect(page).toHaveURL(new RegExp(`/app/portfolio\\?(.*&)?wallet=${w}`));
    await page.goto(`/app/devnet/fix?wallet=${w}`);
    await expect(page).toHaveURL(new RegExp(`/app/portfolio/fix\\?wallet=${w}`));
  });

  test("portfolio asks for a wallet and never says replica or demo", async ({ page }) => {
    await page.goto("/app/portfolio");
    await expect(page.getByRole("heading", { name: "Portfolio", level: 1 })).toBeVisible();
    await expect(page.getByTestId("devnet-page").or(page.getByTestId("devnet-error"))).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("main")).not.toContainText(/replica|demo/i);
  });
});
