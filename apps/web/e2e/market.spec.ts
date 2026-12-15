import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures";

const market = JSON.parse(readFileSync(join(__dirname, "../src/data/market.json"), "utf8")) as {
  measured: { loans: { debtUsd: number; books: { debtUsd: number }[] } };
  cited: Record<string, { url: string; checked: string; source: string }>;
  estimates: { year3: Record<string, number> };
};

test.describe("Market and business", () => {
  test("totals add up and every cited figure has a source and a date", () => {
    const { loans } = market.measured;
    const rows = loans.books.reduce((s, b) => s + b.debtUsd, 0);
    expect(Math.abs(rows - loans.debtUsd)).toBeLessThan(1);
    const { totalUsd, ...parts } = market.estimates.year3;
    const sum = Object.values(parts).reduce((a, b) => a + b, 0);
    expect(Math.abs(sum - (totalUsd ?? 0))).toBeLessThan(1);
    for (const c of Object.values(market.cited)) {
      expect(c.url).toMatch(/^https:\/\//);
      expect(c.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.source.length).toBeGreaterThan(5);
    }
  });

  test("shows every loan book, three market sizes and what is not proved", async ({ page }) => {
    await page.goto("/market");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("trade all weekend");
    await expect(page.getByTestId("loan-row")).toHaveCount(market.measured.loans.books.length);
    for (const t of ["TAM", "SAM", "SOM"]) await expect(page.getByTestId("rings")).toContainText(t);
    await expect(page.getByTestId("honest")).toContainText("no customers");
    for (const bad of ["NaN", "undefined", "$0.00"])
      await expect(page.locator("main")).not.toContainText(bad);
    await page
      .getByRole("button", { name: /^\$31|^\$\d+(\.\d)?M$/ })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toContainText("Aave V4, Base");
  });

  test("the landing page links to it", async ({ page }) => {
    await page.goto("/");
    await page
      .locator("#market")
      .getByRole("link", { name: /See the market/ })
      .click();
    await expect(page).toHaveURL(/\/market$/);
  });
});
