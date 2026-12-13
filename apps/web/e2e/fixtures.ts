import { test as base } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

/**
 * `page.getByTestId` matches visible elements only. While a streamed page reveals, React keeps the
 * server copy in a hidden `<div id="S:0">` for a few hundred ms next to the hydrated one, so a
 * plain test-id locator can resolve to two elements and fail strict mode on fast (recorded) data.
 * `page.locator` gets the same filter for selectors that name a data-testid.
 */
export const test = base.extend({
  page: async ({ page }, provide) => {
    const byTestId = page.getByTestId.bind(page);
    page.getByTestId = (id) => byTestId(id).filter({ visible: true });
    const locator = page.locator.bind(page);
    page.locator = ((selector, options) => {
      const l = locator(selector, options);
      return typeof selector === "string" && selector.includes("data-testid")
        ? l.filter({ visible: true })
        : l;
    }) as typeof page.locator;
    await provide(page);
  },
});
