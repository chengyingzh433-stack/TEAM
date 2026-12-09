import type { Locator } from "@playwright/test";

export async function setResearchMemberBudget(editor: Locator, amount: string) {
  const details = editor.locator("details").filter({
    has: editor.page().locator("summary").filter({ hasText: "特殊情况：累计 Token 限额" }),
  });
  if ((await details.getAttribute("open")) === null)
    await details.locator("summary").first().click();
  await details.getByRole("checkbox").check();
  await details.getByLabel("成员 Token 上限", { exact: true }).fill(amount);
}
