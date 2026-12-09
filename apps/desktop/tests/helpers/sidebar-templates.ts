import type { Page } from "@playwright/test";

export async function openOptionalTemplates(page: Page) {
  const details = page.getByRole("navigation", { name: "新建", exact: true }).locator("details");
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
}
