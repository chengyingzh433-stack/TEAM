import { zipSync, strToU8 } from "fflate";
import { selectResearchTaskModel } from "../../electron/research-group/research-execution-policy";
import { openOptionalTemplates } from "../helpers/sidebar-templates";
import { expect, test } from "@playwright/test";
import { mkdir, writeFile, readFile, rename, symlink } from "node:fs/promises";
import { join } from "node:path";
import {
  getDesktopState,
  dropFilesOnComposer,
  stubNextOpenDialog,
  launchDesktop,
  launchDesktopByExecutable,
  makeUserDataDir,
  makeWorkspace,
  openNewThread,
  seedAgentDir,
  writeProjectExtension,
} from "../helpers/electron-app";

test("independent research mode connects a local library, opens four native sessions, pauses all and restores without replay", async () => {
  test.setTimeout(120_000);
  const profile = await makeUserDataDir("research-ui-"),
    workspace = await makeWorkspace("research-ui"),
    agentDir = join(profile, "agent"),
    kb = join(profile, "course-fixture");
  const paper = join(profile, "开题 报告.docx"),
    probe = join(profile, "attachment-check.jsonl");
  const body = "仅在按需读取后应看到的文档正文";
  await writeFile(
    paper,
    zipSync({
      "word/document.xml": strToU8(
        '<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>' +
          body +
          "</w:t></w:r></w:p></w:body></w:document>",
      ),
    }),
  );
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await Promise.all([
    mkdir(join(kb, "索引"), { recursive: true }),
    mkdir(join(kb, "溯源"), { recursive: true }),
  ]);
  await writeFile(
    join(kb, "索引", "知识块.jsonl"),
    JSON.stringify({
      id: "UI-METHOD",
      title: "研究问题与证据",
      text: "合成的界面测试资料，不包含真实课程。",
      required_context_ids: [],
    }),
  );
  await writeFile(join(kb, "溯源", "来源清单.json"), JSON.stringify({ version: "ui-fixture" }));
  await writeFile(
    join(profile, "ui-state.json"),
    JSON.stringify({ language: "en", themeMode: "light", toolPermissionMode: "full-access" }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "team-fixture",
      defaultModel: "gpt-6.1-sol",
      enabledModels: [
        "team-fixture/gpt-6-astra",
        "team-fixture/gpt-6.1-sol",
        "team-fixture/deepseek-flash",
      ],
      compaction: { enabled: false },
    }),
  );
  await writeProjectExtension(
    workspace,
    "team-fixture.ts",
    `
import { appendFileSync } from "node:fs";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
export default function(pi) {
  pi.registerProvider("team-fixture", { baseUrl: "http://127.0.0.1:9/unused", apiKey: "LOCAL_FIXTURE", api: "team-fixture", models: ["gpt-6-astra","gpt-6.1-sol","deepseek-flash"].map(id=>({id,name:id,reasoning:true,input:["text"],contextWindow:128000,maxTokens:4096,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}})),
    streamSimple(model, context, options) {
      const stream = createAssistantMessageEventStream();
      const message = { role:"assistant",content:[{type:"text",text:"独立会话正在处理界面测试任务。"}],api:model.api,provider:model.provider,model:model.id,usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:"stop",timestamp:Date.now() };
      const firstInput = context.messages.filter(m=>m.role==="user").map(m=>typeof m.content==="string"?m.content:m.content.map(c=>c.text||"").join("")).join("\\n");
      if(firstInput.includes("ROLE_NEXT_INPUT_PROOF")) appendFileSync(${JSON.stringify(probe)},JSON.stringify({roleOverrideModel:model.id})+"\\n");
      const attachmentLine = firstInput.split("\\n").find(l=>l.startsWith('{"attachmentId":') && l.includes("开题 报告.docx"));
      const result = context.messages.find(m=>m.role==="toolResult" && m.toolName==="research_group" && m.toolCallId==="read-user-file");
      if (attachmentLine && !result && firstInput.includes("请按需要核对附件")) {
        const {attachmentId}=JSON.parse(attachmentLine);
        appendFileSync(${JSON.stringify(probe)}, JSON.stringify({path:attachmentLine.includes("开题 报告.docx"),eager:firstInput.includes(${JSON.stringify(body)})})+"\\n");
        message.content=[{type:"toolCall",id:"read-user-file",name:"research_group",arguments:{operation:"attachment-read",attachmentId}}];message.stopReason="toolUse";
        stream.push({type:"start",partial:{...message,content:[]}});stream.push({type:"done",reason:"toolUse",message});return stream;
      }
      if(result) appendFileSync(${JSON.stringify(probe)},JSON.stringify({read:JSON.stringify(result.content).includes(${JSON.stringify(body)})})+"\\n");
      let done=false;
      const finish = () => { if(done)return;done=true;clearTimeout(timer);stream.push({type:"done",reason:"stop",message}); };
      const timer=setTimeout(finish,10000);
      options?.signal?.addEventListener("abort",finish,{once:true});
      stream.push({type:"start",partial:{...message,content:[]}});stream.push({type:"text_delta",contentIndex:0,delta:message.content[0].text,partial:message});return stream;
    }
  });
}`,
  );
  const slot = process.env.TEAM_TEST_PI_SLOT;
  if (slot) {
    const pkg: unknown = JSON.parse(
      await readFile(
        join(slot, "node_modules/@earendil-works/pi-coding-agent/package.json"),
        "utf8",
      ),
    );
    if (
      !pkg ||
      typeof pkg !== "object" ||
      !("version" in pkg) ||
      typeof pkg.version !== "string" ||
      !/^\d+\.\d+\.\d+$/.test(pkg.version)
    )
      throw Error("Invalid test Pi slot");
    const slots = join(profile, "pi-runtime", "versions");
    await mkdir(slots, { recursive: true });
    await symlink(slot, join(slots, pkg.version), "dir");
    await writeFile(
      join(slots, "..", "state.json"),
      JSON.stringify({ auto: false, pending: pkg.version }),
    );
  }
  const options = {
    agentDir,
    initialWorkspaces: [workspace],
    testMode: "background" as const,
    scrubProviderEnv: true,
  };
  const exe = process.env.LANCER_INSTALLED_EXECUTABLE;
  const launch = () =>
    exe ? launchDesktopByExecutable(exe, profile, options) : launchDesktop(profile, options);
  let harness = await launch();
  try {
    let page = await harness.firstWindow();
    await harness.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setSize(1480, 980),
    );
    await page.getByRole("button", { name: "新建研究课题", exact: true }).click();
    const panel = page.getByRole("region", { name: "教育研究课题组", exact: true });
    await expect(panel).toBeVisible();
    const editor = page.getByRole("dialog", { name: "配置课题组阶段与模型", exact: true });
    await editor.getByLabel("课程知识库目录", { exact: true }).fill(kb);
    await editor.getByLabel("研究流程版本", { exact: true }).selectOption("legacy");
    await editor.getByLabel("研究运行范围", { exact: true }).selectOption("proposal");
    await expect(editor.getByLabel("课程知识库目录", { exact: true })).toHaveValue(kb);
    await editor.locator("summary").filter({ hasText: "按阶段例外设置" }).click();
    await editor.getByLabel("阶段 1 名称", { exact: true }).fill("我的问题打磨");
    await editor
      .getByLabel("阶段 1 目标", { exact: true })
      .fill("保留独立判断，先澄清论证质量，再核对证据。");
    await expect(
      editor.getByLabel("阶段 1 导师模型", { exact: true }).locator("option"),
    ).toHaveCount(4);
    await editor.getByRole("button", { name: "应用推荐配模", exact: true }).click();
    await expect(editor.getByLabel("阶段 1 名称", { exact: true })).toHaveValue("我的问题打磨");
    await expect(editor.getByLabel("阶段 1 研究者 B · 复核模型", { exact: true })).toHaveValue(
      JSON.stringify({ provider: "team-fixture", modelId: "gpt-6.1-sol" }),
    );
    await expect(editor.getByLabel("阶段 2 研究者 B · 复核模型", { exact: true })).toHaveValue("");
    await expect(editor.getByLabel("默认研究者 B · 复核模型", { exact: true })).toHaveValue(
      JSON.stringify({ provider: "team-fixture", modelId: "gpt-6-astra" }),
    );
    await editor.getByRole("button", { name: "检查并保存连接与阶段配置", exact: true }).click();
    await expect
      .poll(async () => (await getDesktopState(page)).researchGroups?.config.knowledgeDir)
      .toBe(kb);
    await dropFilesOnComposer(page, [paper], "new-thread-composer-surface");
    await expect(page.locator(".new-thread .composer-attachment--file")).toContainText(
      "开题 报告.docx",
    );
    await page
      .getByLabel("New thread prompt")
      .fill("演练：AI 反馈与高中物理实验报告论证质量。请按需要核对附件。");
    await page.getByRole("button", { name: "Start thread", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await getDesktopState(page)).researchGroups?.projects[0]?.members.filter(
            (m) => m.status === "running",
          ).length,
      )
      .toBe(4);
    await expect.poll(async () => readFile(probe, "utf8").catch(() => "")).toContain('"read":true');
    expect(await readFile(probe, "utf8")).not.toContain('"eager":true');
    const state = await getDesktopState(page),
      project = state.researchGroups!.projects[0]!;
    expect(project.attachmentRefs).toMatchObject([{ name: "开题 报告.docx", path: paper }]);
    expect(project.objective).not.toContain(body);
    expect(project.importedMaterials ?? []).toHaveLength(0);
    expect(new Set(project.members.map((m) => m.ref.sessionId)).size).toBe(4);
    expect(state.orchestrationChildren).toHaveLength(0);
    expect(
      state.assistants?.workflows?.[`${project.root.workspaceId}:${project.root.sessionId}`],
    ).toBeUndefined();
    await expect(page.getByTestId("module-workflow")).toHaveCount(0);
    expect(project.memberTokenBudget).toBeUndefined();
    await page.getByRole("button", { name: "调整课题角色" }).click();
    const roles = page.getByRole("region", { name: "调整课题角色" });
    await roles.locator("summary").filter({ hasText: "研究者 A" }).click();
    await roles
      .getByLabel("课题研究者 A · 推进模型")
      .selectOption(JSON.stringify({ provider: "team-fixture", modelId: "deepseek-flash" }));
    await roles.getByLabel("课题研究者 A · 推进思考强度").selectOption("low");
    await roles.getByLabel("研究者 A · 推进工作要求").fill("ROLE_NEXT_INPUT_PROOF 优先检查来源");
    await roles.getByRole("button", { name: "保存研究者 A · 推进设置" }).click();
    await expect(roles.getByRole("status")).toContainText("已保存");
    const inFlight = (await getDesktopState(page)).researchGroups!.projects[0]!;
    expect(inFlight.members.find((m) => m.role === "lead")?.model).toEqual(
      project.members.find((m) => m.role === "lead")?.model,
    );
    await page.screenshot({ path: test.info().outputPath("research-four-sessions.png") });
    await page.getByRole("button", { name: "暂停全组", exact: true }).click();
    await expect
      .poll(async () => (await getDesktopState(page)).researchGroups?.projects[0]?.status)
      .toBe("paused");
    await expect
      .poll(
        async () =>
          (await getDesktopState(page)).workspaces
            .flatMap((w) => w.sessions)
            .filter((s) => s.status === "running").length,
      )
      .toBe(0);
    await harness.close();
    harness = await launch();
    page = await harness.firstWindow();
    await expect
      .poll(async () => (await getDesktopState(page)).researchGroups?.projects[0]?.status)
      .toBe("paused");
    const groupState = (await getDesktopState(page)).researchGroups!;
    const restored = groupState.projects[0]!;
    expect(restored.members.map((m) => m.ref)).toEqual(project.members.map((m) => m.ref));
    expect(restored.stages?.[0]?.title).toBe("我的问题打磨");
    expect(restored.stages?.[1]?.models.reviewer).toBeUndefined();
    expect(selectResearchTaskModel(groupState, restored, "reviewer", "", "review")).toMatchObject({
      model: { modelId: "gpt-6-astra", thinkingLevel: "high" },
      source: "application-default",
    });
    await openOptionalTemplates(page);
    await page.getByRole("button", { name: "设置模板：教育研究课题组", exact: true }).click();
    const manager = page.getByRole("dialog", { name: "管理模块", exact: true });
    await manager.getByRole("button", { name: "配置阶段、角色与模型", exact: true }).click();
    const reopened = page.getByRole("dialog", { name: "配置课题组阶段与模型", exact: true });
    await expect(reopened.getByLabel("阶段 1 目标", { exact: true })).toHaveValue(
      "保留独立判断，先澄清论证质量，再核对证据。",
    );
    await reopened.getByRole("button", { name: "取消", exact: true }).click();
    await manager.getByRole("button", { name: "取消", exact: true }).click();
    expect(restored.events.filter((e) => e.type === "started")).toHaveLength(4);
    await expect(page.getByRole("button", { name: "恢复未完成工作", exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("research-restored.png") });
    const later = join(profile, "单独登记.txt");
    await writeFile(later, "这个文件只登记地址。");
    await stubNextOpenDialog(harness, [later]);
    await page.getByRole("button", { name: "Attach files" }).click();
    await page.getByTestId("send").click();
    await expect
      .poll(
        async () =>
          (await getDesktopState(page)).researchGroups!.projects[0]!.attachmentRefs?.length,
      )
      .toBe(2);
    const paused = (await getDesktopState(page)).researchGroups!.projects[0]!;
    expect(paused.status).toBe("paused");
    expect(paused.revision).toBe(restored.revision);
    await page.getByTestId("composer").fill("接着检查新的研究问题。");
    await page.getByTestId("composer").press("Enter");
    await expect
      .poll(async () => readFile(probe, "utf8"))
      .toContain('"roleOverrideModel":"deepseek-flash"');
    await expect
      .poll(
        async () =>
          (await getDesktopState(page)).researchGroups!.projects[0]!.members.find(
            (m) => m.role === "lead",
          )?.model,
      )
      .toMatchObject({ modelId: "deepseek-flash", thinkingLevel: "low" });
    await page.getByRole("button", { name: "暂停全组", exact: true }).click();

    await page.getByRole("button", { name: "新建研究课题", exact: true }).click();
    await expect(page.getByTestId("new-thread-composer-surface")).toBeVisible();
    await dropFilesOnComposer(page, [later], "new-thread-composer-surface");
    await rename(later, later + ".moved");
    await page.getByRole("button", { name: "Start thread", exact: true }).click();
    await expect(page.getByText(/附件不存在或无法访问/)).toBeVisible();
    expect((await getDesktopState(page)).researchGroups!.projects).toHaveLength(1);
    await rename(later + ".moved", later);
    await page.getByRole("button", { name: "Start thread", exact: true }).click();
    await expect
      .poll(async () => (await getDesktopState(page)).researchGroups!.projects.length)
      .toBe(2);
    const waiting = (await getDesktopState(page)).researchGroups!.projects[1]!;
    expect(waiting.status).toBe("paused");
    expect(waiting.attachmentRefs?.[0]?.path).toBe(later);
    expect(waiting.events.filter((e) => e.type === "started")).toHaveLength(0);
    await stubNextOpenDialog(harness, [paper]);
    await page.getByRole("button", { name: "Attach files" }).click();
    await page.getByTestId("composer").fill("请按需要核对附件");
    await page.getByTestId("composer").press("Enter");
    await expect
      .poll(
        async () =>
          (await getDesktopState(page)).researchGroups!.projects[1]!.attachmentRefs?.length,
      )
      .toBe(2);
    await page.locator("summary").filter({ hasText: "已接收的附件" }).click();
    await page
      .locator(".research-chat-files li")
      .filter({ hasText: "开题 报告.docx" })
      .getByRole("button", { name: "导入为候选材料" })
      .click();
    await expect
      .poll(
        async () =>
          (await getDesktopState(page)).researchGroups!.projects[1]!.importedMaterials?.[0]
            ?.locations?.[0]?.text,
      )
      .toBe(body);
    await openOptionalTemplates(page);
    await page.getByRole("button", { name: "CYZ 论文工作台", exact: true }).click();
    await openNewThread(page);
    await expect(page.getByRole("region", { name: "教育研究课题组", exact: true })).toHaveCount(0);
  } finally {
    await harness.close();
  }
});
