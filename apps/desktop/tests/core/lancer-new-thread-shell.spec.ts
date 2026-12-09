import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  clickSession,
  createNamedThread,
  getDesktopState,
  launchDesktop,
  launchDesktopByExecutable,
  makeUserDataDir,
  makeWorkspace,
  openNewThread,
} from "../helpers/electron-app";

test("new conversations keep the Lancer shell through navigation and restart", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("lancer-shell");
  await writeFile(
    join(userDataDir, "ui-state.json"),
    JSON.stringify({ themeMode: "light", language: "en" }),
  );
  const first = await launchDesktop(userDataDir, { initialWorkspaces: [workspacePath] });
  try {
    const page = await first.firstWindow();
    await openNewThread(page);
    await expect(page.getByTestId("lancer-process-surface")).toBeVisible();
    await expect(page.locator(".shell")).toHaveCount(0);
    await expect(page.getByTestId("new-thread-composer")).toBeFocused();
    // Seed an existing conversation without contacting a provider; navigation remains UI-driven.
    await createNamedThread(page, "Keep existing conversation");
    await page.getByTestId("composer").fill("Keep this unsent draft");
    await openNewThread(page);
    await expect(page.getByTestId("lancer-process-surface")).toBeVisible();
    await expect(page.getByTestId("session-trajectory-panel")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "新建" })).toBeVisible();
    await expect(page.locator(".shell")).toHaveCount(0);
    await expect(page.getByTestId("new-thread-composer")).toHaveValue("");
    await page.getByTestId("new-thread-composer").fill("A separate new conversation");
    await page.screenshot({ path: test.info().outputPath("new-thread-lancer.png") });
    await clickSession(page, "Keep existing conversation");
    await expect(page.getByTestId("composer")).toHaveValue("Keep this unsent draft");
    await openNewThread(page);
    await expect.poll(async () => (await getDesktopState(page)).activeView).toBe("new-thread");
  } finally {
    await first.close();
  }
  const second = await launchDesktop(userDataDir);
  try {
    const page = await second.firstWindow();
    await expect(page.getByTestId("new-thread-composer")).toBeVisible();
    await expect(page.getByTestId("lancer-process-surface")).toBeVisible();
    await expect(page.locator(".shell")).toHaveCount(0);
    await clickSession(page, "Keep existing conversation");
    await expect(page.getByTestId("composer")).toHaveValue("Keep this unsent draft");
  } finally {
    await second.close();
  }
});

test("projects with and without a chosen folder keep conversations separate after restart", async () => {
  const profile = await makeUserDataDir();
  const folder = await makeWorkspace("linked-project");
  const executable = process.env.LANCER_INSTALLED_EXECUTABLE;
  const launch = () =>
    executable
      ? launchDesktopByExecutable(executable, profile, {
          scrubProviderEnv: true,
          envOverrides: { PI_APP_TEST_MODE: undefined },
        })
      : launchDesktop(profile);
  let harness = await launch();
  try {
    let page = await harness.firstWindow();
    await page.getByRole("button", { name: "新建项目", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "新建项目", exact: true });
    const submit = dialog.getByRole("button", { name: "创建项目", exact: true });
    const cancel = dialog.getByRole("button", { name: "取消", exact: true });
    const folderButton = dialog.getByRole("button", { name: "选择已有文件夹…", exact: true });
    await expect(submit).toBeDisabled();
    await expect(folderButton).toBeEnabled();
    for (const button of [cancel, folderButton, submit]) {
      await expect(button).toHaveCSS("border-top-style", "solid");
      await expect(button).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    await cancel.click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "新建项目", exact: true }).click();
    await page.getByLabel("项目名称").fill("无文件夹项目");
    await expect(submit).toBeEnabled();
    const secondaryFill = await cancel.evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect(submit).not.toHaveCSS("background-color", secondaryFill);
    await dialog.screenshot({ path: test.info().outputPath("project-dialog.png") });
    await submit.click();
    const local = page.getByRole("region", { name: "无文件夹项目", exact: true });
    await expect(local).toBeVisible();
    await createNamedThread(page, "Managed conversation");
    await expect(local.getByText("Managed conversation", { exact: true })).toBeVisible();
    await harness.electronApp.evaluate(({ dialog }, path) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = async () => {
        dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [path] };
      };
    }, folder);
    await page.getByRole("button", { name: "新建项目", exact: true }).click();
    await page.getByRole("button", { name: "选择已有文件夹…" }).click();
    await expect.poll(async () => (await getDesktopState(page)).selectedWorkspaceId).toBe(folder);
    await createNamedThread(page, "Folder conversation");
    const linked = page.locator(".team-project").filter({ hasText: "Folder conversation" });
    await expect(linked).toBeVisible();
    await expect(linked.getByText("Managed conversation", { exact: true })).toHaveCount(0);
    await harness.close();
    harness = await launch();
    page = await harness.firstWindow();
    await page
      .getByRole("region", { name: "无文件夹项目" })
      .getByText("Managed conversation", { exact: true })
      .click();
    await expect
      .poll(async () => (await getDesktopState(page)).selectedWorkspaceId)
      .not.toBe(folder);
    await expect(page.getByLabel("会话所属助手")).toHaveCount(0);
    const linkedProject = page.locator(".team-project").filter({ hasText: "Folder conversation" });
    await linkedProject.getByRole("button", { name: /中新建对话$/ }).click();
    await expect(page.getByTestId("new-thread-composer")).toBeVisible();
    await expect(page.locator("select.new-thread__workspace")).toHaveValue(folder);
    const starts = page.getByRole("navigation", { name: "新建", exact: true });
    const chat = starts.getByRole("button", { name: "新建对话", exact: true });
    const study = starts.getByRole("button", { name: "新建研究课题", exact: true });
    const cyz = starts.getByRole("button", { name: "CYZ 论文工作台", exact: true });
    await expect(chat).toBeVisible();
    await expect(study).toBeVisible();
    await expect(cyz).toBeHidden();
    await starts.locator("summary").click();
    await expect(
      starts.getByRole("button", { name: /论文查询|GitHub 研究|(?:Lancer|TEAM) 自举/ }),
    ).toHaveCount(0);
    const team = starts.getByRole("button", { name: "教育研究课题组", exact: true });
    await expect(team).toBeVisible();
    for (const card of [team, cyz]) {
      await expect(card.locator("..")).toHaveCSS("border-top-style", "solid");
      await expect(card.locator("..")).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    await starts.screenshot({ path: test.info().outputPath("template-cards.png") });
    await starts.getByRole("button", { name: "设置模板：教育研究课题组", exact: true }).click();
    const manager = page.getByRole("dialog", { name: "管理模块", exact: true });
    await expect(manager.getByLabel("选择模块")).toHaveValue("edu-research-group");
    await manager.getByRole("button", { name: "关闭", exact: true }).click();
    await team.click();
    const panel = page.getByRole("region", { name: "教育研究课题组", exact: true });
    await expect(panel).toBeVisible();
    const editor = page.getByRole("dialog", { name: "配置课题组阶段与模型" });
    if (await editor.isVisible()) await page.keyboard.press("Escape");
    await starts.locator("summary").click();
    await cyz.click();
    const preview = page.locator(".module-workflow-preview");
    await expect(preview).toContainText("CYZ 论文工作台");
    await preview.locator("summary").click();
    await expect(preview.getByRole("listitem")).toHaveCount(9);
    await study.click();
    await expect(panel).toBeVisible();
    if (await editor.isVisible()) await page.keyboard.press("Escape");
    await chat.click();
    await expect(panel).toHaveCount(0);
    await expect(preview).toHaveCount(0);
    await expect(page.getByTestId("new-thread-composer")).toBeVisible();
    await expect(page.locator("select.new-thread__workspace")).toHaveValue(folder);
    await expect(linkedProject.getByText("Folder conversation", { exact: true })).toBeVisible();
  } finally {
    await harness.close();
  }
});
