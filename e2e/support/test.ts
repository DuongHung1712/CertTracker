import { test as base, type Page } from "@playwright/test";

const watched = new WeakSet<Page>();

/**
 * Safety net: closes a product tour whenever one shows up (×, as a person would). The sign-in helpers
 * mark every tour seen first (`markToursSeen`), because a tour that starts while a spec clicks swallows
 * the click before this handler can run; this covers logins made without those helpers.
 */
export async function closeToursWhenShown(page: Page) {
  // The fixture page and the sign-in helpers both call this; one handler per page is enough.
  if (watched.has(page)) return;
  watched.add(page);
  const popover = page.locator(".driver-popover");
  await page.addLocatorHandler(popover, async () => {
    await popover.locator(".driver-popover-close-btn").click();
  });
}

/** Playwright's `test`, with tours closed on the default page. Pages from `browser.newContext()` get it when they sign in (`signIn`, `signInWithPilotPassword`). */
export const test = base.extend({
  // Named `provide`, not `use`: the React hooks lint rule reads `use(...)` as a hook call.
  page: async ({ page }, provide) => {
    await closeToursWhenShown(page);
    await provide(page);
  },
});

export { expect } from "@playwright/test";
