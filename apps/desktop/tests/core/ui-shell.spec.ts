import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import {
  launchDesktop,
  makeUserDataDir,
  seedAgentDir,
  seedLancerScreenshotUiPrefs,
  selectSession,
  waitForSelectedSessionReady,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";
import { makeLancerScreenshotFixture } from "../helpers/lancer-screenshot-fixture";

test("module management, project navigation and draft navigation retain the three-pane shell", async () => {
  test.setTimeout(90_000);
  const output = resolve(process.env.LANCER_SHELL_OUTPUT ?? test.info().outputPath("shell"));
  await mkdir(output, { recursive: true });
  const profile = await makeUserDataDir();
  await seedLancerScreenshotUiPrefs(profile);
  const agentDir = join(profile, "agent");
  // Synthetic local credentials enable the model chrome; this test sends no prompts.
  await seedAgentDir(agentDir, { withOpenAiAuth: true });
  const { fixture, workspacePath, initialWorkspaces } = await makeLancerScreenshotFixture(
    agentDir,
    profile,
  );
  const harness = await launchDesktop(profile, {
    agentDir,
    initialWorkspaces,
    scrubProviderEnv: true,
  });
  const appProcess = harness.electronApp.process();
  try {
    const page = await harness.firstWindow();
    await harness.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900),
    );
    await waitForWorkspaceByPath(page, workspacePath);
    const modules = page.getByRole("navigation", { name: "新建" });
    // The process shell mounts only after a session is selected. The opened
    // workspace is sometimes a worktree with no session of its own.
    if (!(await modules.isVisible())) {
      await selectSession(page, fixture.title);
    }
    await selectSession(page, fixture.title);
    await waitForSelectedSessionReady(page, fixture);
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await expect(modules.locator(":scope > button")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "新建对话", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "新建研究课题", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "搜索会话", exact: true })).toHaveCount(0);
    const tree = page.getByTestId("process-tree");
    const sidebarBox = (await page.locator(".shell-sidebar").boundingBox())!;
    const conversationBox = (await page.locator(".main").boundingBox())!;
    const treeBox = (await page.getByTestId("session-trajectory-panel").boundingBox())!;
    expect(conversationBox.x).toBeGreaterThanOrEqual(sidebarBox.x + sidebarBox.width);
    expect(treeBox.x).toBeGreaterThanOrEqual(conversationBox.x + conversationBox.width - 1);
    const composer = page.getByTestId("composer");
    await composer.fill("保留的未发送草稿");
    const sibling = fixture.siblingSessions[0]!;
    const projectRows = await page.getByTestId("process-session-row").count();
    await selectSession(page, sibling.title);
    await expect(page.getByTestId("process-session-row")).toHaveCount(projectRows);
    await expect(composer).not.toHaveValue("保留的未发送草稿");
    await selectSession(page, fixture.title);
    await expect(composer).toHaveValue("保留的未发送草稿");
    // A real saved node routes to its conversation and module without losing the draft.
    await tree.locator(`[data-event-lane="lane:${sibling.sessionId}"]`).first().click();
    await waitForSelectedSessionReady(page, sibling);
    await expect(page.locator(".session-row--active")).toHaveAttribute(
      "data-session-id",
      sibling.sessionId,
    );
    await selectSession(page, fixture.title);
    await expect(composer).toHaveValue("保留的未发送草稿");
    await page.screenshot({ path: join(output, "shell-native.png") });
    await writeFile(
      join(output, "verification.json"),
      JSON.stringify(
        {
          proof: "fixture-backed visible Electron; no external provider requests",
          profile,
          pid: appProcess.pid,
          primaryActions: await modules.locator(":scope > button").count(),
          projects: await page.locator(".team-project").count(),

          treeWidth: treeBox.width,
          search: "removed by product design",
          draftIsolation: "passed",
          treeNavigation: "passed",
        },
        null,
        2,
      ),
    );
  } finally {
    await harness.close();
    await writeFile(
      join(output, "cleanup.json"),
      JSON.stringify({ pid: appProcess.pid, exitCode: appProcess.exitCode }),
    );
  }
});
