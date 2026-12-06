import type { Page } from "@playwright/test";

/** Opens the unified "Export" dropdown menu before clicking an export menuitem ("Export CSV" or "Export Excel"). */
export async function openExportMenu(page: Page) {
  await page.getByRole("button", { name: "Export" }).click();
}
