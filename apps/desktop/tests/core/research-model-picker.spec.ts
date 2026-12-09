import { expect, test } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  launchDesktop,
  launchDesktopByExecutable,
  makeUserDataDir,
  makeWorkspace,
  openSettingsSection,
  getDesktopState,
} from "../helpers/electron-app";
import { openOptionalTemplates } from "../helpers/sidebar-templates";

test("research drafts and template settings offer enabled models before any conversation runs", async () => {
  const profile = await makeUserDataDir(),
    workspace = await makeWorkspace("paper"),
    agentDir = join(profile, "agent");
  await mkdir(agentDir);
  const enabledModels = [
    "openai-codex/gpt-6-astra",
    "openai-codex/gpt-6.1-sol",
    "deepseek/deepseek-flash",
  ];
  await writeFile(
    join(agentDir, "auth.json"),
    JSON.stringify({
      "openai-codex": {
        type: "oauth",
        access: "offline-test",
        refresh: "offline-test",
        expires: Date.now() + 3600000,
      },
      deepseek: { type: "api_key", key: "offline-test" },
    }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({ enabledModels, defaultProvider: "openai-codex", defaultModel: "gpt-6-astra" }),
  );
  const second = await makeWorkspace("other-paper");
  const kb = join(profile, "library");
  await Promise.all([
    mkdir(join(kb, "索引"), { recursive: true }),
    mkdir(join(kb, "溯源"), { recursive: true }),
  ]);
  await writeFile(
    join(kb, "索引", "知识块.jsonl"),
    JSON.stringify({
      id: "method",
      title: "Method",
      text: "Synthetic fixture.",
      required_context_ids: [],
    }),
  );
  await writeFile(join(kb, "溯源", "来源清单.json"), JSON.stringify({ version: "fixture" }));
  const opts = { agentDir, initialWorkspaces: [workspace, second], scrubProviderEnv: true };
  const exe = process.env.LANCER_INSTALLED_EXECUTABLE;
  const app = exe
    ? await launchDesktopByExecutable(exe, profile, opts)
    : await launchDesktop(profile, opts);
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建研究课题", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "配置课题组阶段与模型" });
    const select = editor.getByLabel("默认导师模型", { exact: true });
    const exceptions = editor
      .locator("details")
      .filter({ has: page.locator("summary").filter({ hasText: "按阶段例外设置" }) });
    await expect(exceptions).not.toHaveAttribute("open", "");
    await expect(select.locator("option")).toHaveCount(4);
    const sol = JSON.stringify({ provider: "openai-codex", modelId: "gpt-6.1-sol" });
    await select.selectOption(sol);
    await expect(select).toHaveValue(sol);
    await editor.getByRole("button", { name: "应用推荐配模" }).click();
    await expect(select).toHaveValue(
      JSON.stringify({ provider: "openai-codex", modelId: "gpt-6-astra" }),
    );
    await exceptions.locator("summary").click();
    const override = editor.getByLabel("阶段 1 导师模型", { exact: true });
    await expect(override).toHaveValue("");
    await override.selectOption(sol);
    await editor.getByLabel("阶段 1 导师思考强度", { exact: true }).selectOption("low");
    await editor.getByLabel("课程知识库目录").fill(kb);
    const limit = editor.getByLabel("单次输入上下文上限（Token）", { exact: true });
    const threshold = editor.getByLabel("自动压缩阈值（%）", { exact: true });
    await expect(limit).toHaveValue("128000");
    await limit.fill("64000");
    await threshold.fill("99");
    await editor.getByRole("button", { name: "检查并保存连接与阶段配置" }).click();
    await expect(threshold).toBeFocused();
    expect(
      await threshold.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow),
    ).toBe(true);
    await threshold.fill("65");
    await editor.getByRole("button", { name: "检查并保存连接与阶段配置" }).click();
    await expect(editor).toBeHidden();
    await openOptionalTemplates(page);
    await page.getByRole("button", { name: "设置模板：教育研究课题组" }).click();
    await page.getByRole("button", { name: "配置阶段、角色与模型" }).click();
    await expect(exceptions).not.toHaveAttribute("open", "");
    await exceptions.locator("summary").click();
    await expect(override).toHaveValue(sol);
    await expect(editor.getByLabel("阶段 1 导师思考强度", { exact: true })).toHaveValue("low");
    await expect(editor.getByLabel("阶段 2 导师模型", { exact: true })).toHaveValue("");
    await expect(limit).toHaveValue("64000");
    await expect(threshold).toHaveValue("65");
    await expect(select.locator("option")).toHaveCount(4);
    await expect(select).toHaveValue(
      JSON.stringify({ provider: "openai-codex", modelId: "gpt-6-astra" }),
    );
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await openSettingsSection(page, "Models");
    const account = page.locator('[data-provider-id="openai-codex"]');
    await expect(account.getByRole("button", { name: "Logout", exact: true })).toBeVisible();
    await account.getByRole("button", { name: "Logout", exact: true }).click();
    await expect(account).toHaveCount(0);
    for (const path of [workspace, second]) {
      await expect
        .poll(async () =>
          (await getDesktopState(page)).runtimeByWorkspace[path]?.models.some(
            (m) => m.available && m.providerId === "openai-codex",
          ),
        )
        .toBe(false);
      await expect
        .poll(async () =>
          (await getDesktopState(page)).runtimeByWorkspace[path]?.models.some(
            (m) => m.available && m.providerId === "deepseek",
          ),
        )
        .toBe(true);
    }
    await page.getByRole("button", { name: "Back to app", exact: true }).click();
    await openOptionalTemplates(page);
    await page.getByRole("button", { name: "设置模板：教育研究课题组" }).click();
    await page.getByRole("button", { name: "配置阶段、角色与模型" }).click();
    await editor.getByRole("button", { name: "应用推荐配模" }).click();
    await expect(editor.getByRole("status")).toContainText("保留");
    await expect(select).toHaveValue(
      JSON.stringify({ provider: "openai-codex", modelId: "gpt-6-astra" }),
    );
    await expect(editor.getByLabel("默认资料员模型", { exact: true })).toHaveValue(
      JSON.stringify({ provider: "deepseek", modelId: "deepseek-flash" }),
    );
  } finally {
    await app.close();
  }
});

test("two ChatGPT sign-ins keep the installation and enabled models across projects", async () => {
  const profile = await makeUserDataDir();
  const agentDir = join(profile, "agent");
  const workspaces = [await makeWorkspace("account-one"), await makeWorkspace("account-two")];
  const selected = ["openai/gpt-6-astra", "deepseek/deepseek-flash"];
  await mkdir(agentDir);
  await writeFile(
    join(agentDir, "auth.json"),
    JSON.stringify({ deepseek: { type: "api_key", key: "test-only" } }),
  );
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ enabledModels: selected }));
  const options = { agentDir, initialWorkspaces: workspaces, scrubProviderEnv: true };
  const exe = process.env.LANCER_INSTALLED_EXECUTABLE;
  const app = exe
    ? await launchDesktopByExecutable(exe, profile, options)
    : await launchDesktop(profile, options);
  try {
    const page = await app.firstWindow();
    // Replace the external consent page and token endpoint only in this isolated app.
    // Pi still registers its loopback listener, validates state and stores the credential.
    await app.electronApp.evaluate(({ shell, dialog }) => {
      const localFetch = globalThis.fetch;
      let signIns = 0;
      shell.openExternal = async (target) => {
        const url = new URL(target);
        if (url.origin !== "https://auth.openai.com")
          throw Error("Unexpected authorization origin");
        const callback = new URL(url.searchParams.get("redirect_uri") ?? "");
        if (callback.origin !== "http://127.0.0.1:1455")
          throw Error("Expected Pi loopback callback");
        callback.searchParams.set("state", url.searchParams.get("state") ?? "");
        callback.searchParams.set("code", "test-consent");
        callback.searchParams.set("client_id", "test-client");
        const result = await localFetch(callback);
        if (!result.ok) throw Error("Loopback callback failed");
      };
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
      globalThis.fetch = async (input) => {
        if (String(input) !== "https://auth.openai.com/api/accounts/oauth/token")
          throw Error("Unexpected network request");
        signIns += 1;
        return Response.json({
          access_token: "offline-account-" + signIns,
          refresh_token: "test-refresh",
          expires_in: 3600,
          id_token: "test-id",
          scope: "chatgpt.tokens.use.direct",
        });
      };
    });
    let installationId: string | undefined;
    for (const account of [1, 2]) {
      await openSettingsSection(page, "Providers");
      const row = page
        .getByTestId("settings-quick-providers")
        .locator('[data-provider-id="openai"]');
      await row.getByRole("button", { name: "Login", exact: true }).click();
      await expect(row.getByRole("button", { name: "Logout", exact: true })).toBeVisible();
      await expect.poll(() => app.electronApp.windows().length).toBe(1);
      const auth = JSON.parse(await readFile(join(agentDir, "auth.json"), "utf8")) as {
        openai: { access: string };
        deepseek: { key: string };
      };
      expect(auth.openai.access).toBe("offline-account-" + account);
      expect(auth.deepseek.key).toBe("test-only");
      const settings = JSON.parse(await readFile(join(agentDir, "settings.json"), "utf8")) as {
        enabledModels: string[];
        deviceId: string;
      };
      expect(settings.enabledModels).toEqual(selected);
      expect(settings.deviceId).toMatch(/^[0-9a-f-]{36}$/i);
      if (installationId) expect(settings.deviceId).toBe(installationId);
      installationId = settings.deviceId;
      for (const path of workspaces) {
        const runtime = (await getDesktopState(page)).runtimeByWorkspace[path];
        expect(runtime?.models.some((m) => m.providerId === "openai" && m.available)).toBe(true);
      }
      if (account === 1) {
        await openSettingsSection(page, "Models");
        const active = page.locator('[data-provider-id="openai"]');
        await active.getByRole("button", { name: "Logout", exact: true }).click();
        await expect(active).toHaveCount(0);
      }
    }
  } finally {
    await app.close();
  }
});
