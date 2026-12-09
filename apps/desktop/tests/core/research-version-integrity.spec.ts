import { expect, test as base, type Page } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  RESEARCH_ROLES,
  researchStages,
  type ResearchProject,
} from "../../contracts/research-group";
import { ensureFusionStageTasks } from "../../electron/research-group/fusion-task-runtime";
import { ResearchKnowledge } from "../../electron/research-group/knowledge";
import { openResearchEvidence } from "../../electron/research-group/materials";
import { validateResearchArchive } from "../../electron/research-group/research-archive";
import { ResearchRepository } from "../../electron/research-group/repository";
import {
  getDesktopState,
  launchPackagedDesktop,
  seedNamedTextSessionFixture,
  type DesktopHarness,
} from "../helpers/electron-app";
import { setupResearchFusionRecoveryFixture } from "../helpers/research-fusion-recovery-provider";

const test = base.extend<{
  study: {
    harness: DesktopHarness;
    page: Page;
    project: ResearchProject;
    repository: ResearchRepository;
  };
}>({
  study: async ({}, use) => {
    const f = await setupResearchFusionRecoveryFixture();
    const members: ResearchProject["members"] = [];
    for (const role of RESEARCH_ROLES) {
      const session = await seedNamedTextSessionFixture(f.agentDir, f.workspace, {
        title: `lancer-zone:edu-research-group|版本核对 ${role}`,
        userText: "合成测试课题",
        assistantText: "保留的会话",
      });
      members.push({
        role,
        ref: { workspaceId: "", sessionId: session.sessionId },
        status: "idle",
      });
    }
    const launch = process.env.PI_APP_TEST_RELEASE_DIR
      ? () =>
          launchPackagedDesktop(f.profile, {
            agentDir: f.agentDir,
            initialWorkspaces: [f.workspace],
            testMode: "background",
            scrubProviderEnv: true,
          })
      : f.launch;
    const initial = await launch();
    try {
      const page = await initial.firstWindow();
      const initialWorkspace = (await getDesktopState(page)).workspaces.find((w) =>
        w.sessions.some((s) => s.id === members[0]!.ref.sessionId),
      );
      if (!initialWorkspace) throw new Error("Seeded research sessions were not discovered");
      for (const member of members)
        member.ref = { ...member.ref, workspaceId: initialWorkspace.id };
    } finally {
      await initial.close();
    }
    const at = new Date().toISOString();
    const project: ResearchProject = {
      id: randomUUID(),
      workspacePath: f.workspace,
      members,
      root: members[0]!.ref,
      revision: 1,
      objective: "独立测试课题",
      status: "paused",
      createdAt: at,
      updatedAt: at,
      workflowVersion: "fusion-v2",
      methodVersion: "2.0.0",
      entry: "idea",
      path: "quantitative",
      goal: "question",
      scope: "paper",
      currentStage: "question",
      knowledge: (await ResearchKnowledge.open(f.kb)).pin,
      evidence: await openResearchEvidence(f.materials),
      events: [],
      packets: [],
      artifacts: [
        {
          id: randomUUID(),
          kind: "stage-draft",
          role: "lead",
          stage: "audit",
          revision: 1,
          round: 0,
          toolCallId: "fixture-v1",
          createdAt: at,
          refs: [],
          content: "# 方法\n样本数 4。",
        },
      ],
    };
    project.stages = researchStages(project);
    ensureFusionStageTasks(project, at);
    const repository = new ResearchRepository(f.profile);
    project.finalPaper = await repository.writeFinalPaper(project, project.artifacts[0]!);
    await repository.save({ version: 1, config: { knowledgeDir: f.kb }, projects: [project] });
    const harness = await launch();
    try {
      const page = await harness.firstWindow();
      await page
        .locator(`.research-project[data-project-id="${project.id}"] .research-project__name`)
        .click();
      await use({ harness, page, project, repository });
    } finally {
      await harness.close();
    }
  },
});
test.setTimeout(90_000);

test("adopting an archived source before the first new task keeps it in the saved current evidence", async ({
  study,
}) => {
  const { harness, page, project, repository } = study;
  const panel = page.getByRole("region", { name: "教育研究课题组", exact: true });
  await panel.getByText("研究归档与导入", { exact: true }).click();
  await panel.getByLabel(/允许分发原文：恢复测试材料A/).check();
  await panel.getByRole("button", { name: "导出研究归档" }).click();
  await expect.poll(async () => (await repository.load()).projects[0]?.archives?.length).toBe(1);
  const receipt = (await repository.load()).projects[0]!.archives![0]!;
  await panel.getByLabel(/归档目录（含/).fill(receipt.directory);
  await panel.getByRole("button", { name: "校验并导入为新课题" }).click();
  const imported = async () =>
    (await repository.load()).projects.find((p) => p.archiveOrigin?.sourceProjectId === project.id);
  await expect.poll(async () => (await imported())?.revision).toBe(0);
  const copy = (await imported())!;
  await expect
    .poll(async () => (await getDesktopState(page)).selectedSessionId)
    .toBe(copy.root.sessionId);
  const archive = await validateResearchArchive(copy.archiveOrigin!.directory);
  const sourceFile = archive.manifest.files.find((f) => f.kind === "source")!;
  // The native file picker alone is stubbed. Import, adoption and new task use the desktop controls.
  await harness.electronApp.evaluate(
    ({ dialog }, file) => {
      const native = dialog.showOpenDialog;
      dialog.showOpenDialog = async () => {
        dialog.showOpenDialog = native;
        return { canceled: false, filePaths: [file] };
      };
    },
    join(copy.archiveOrigin!.directory, sourceFile.path),
  );
  await panel.getByRole("button", { name: "导入研究材料" }).click();
  await expect.poll(async () => (await imported())?.importedMaterials?.length).toBe(1);
  const item = panel.locator("[data-material-id]");
  await item.locator(":scope > summary").click();
  await item.getByLabel(/来源及提供说明/).fill("来自测试归档，允许本轮核对。");
  await item.getByRole("button", { name: "查看上述影响并采用材料" }).click();
  await expect.poll(async () => (await imported())?.evidence?.sources.length).toBe(1);
  const before = (await imported())!.evidence!;
  await page.getByTestId("composer").fill("用刚采用的材料开始一次新的核对。");
  await page.getByTestId("composer").press("Enter");
  await expect.poll(async () => (await imported())?.revision).toBe(1);
  const saved = (await imported())!;
  expect(saved.evidence).toEqual(before);
  expect(saved.evidenceHistory?.find((h) => h.revision === 0)?.evidence).toEqual(before);
  expect(await readFile(saved.evidence!.sources[0]!.file, "utf8")).toContain("合成软件测试来源A");
  await expect(panel.getByText(/研究原文与数据 · 1 个来源/)).toBeVisible();
});

test("archiving edited delivery HTML rejects the mixed accepted manuscript and preserves the good archive", async ({
  study,
}) => {
  const { page, project, repository } = study;
  const panel = page.getByRole("region", { name: "教育研究课题组", exact: true });
  await panel.getByRole("button", { name: "导出当前审阅稿（待核验）" }).click();
  await expect
    .poll(async () => (await repository.load()).projects[0]!.reviewPapers?.length)
    .toBe(1);
  const review = (await repository.load()).projects[0]!.reviewPapers![0]!.files;
  const provenance: unknown = JSON.parse(await readFile(review.provenance, "utf8"));
  expect(provenance).toMatchObject({
    htmlSha256: createHash("sha256")
      .update(await readFile(review.html))
      .digest("hex"),
  });
  await panel.getByText("研究归档与导入", { exact: true }).click();
  const pack = panel.getByRole("button", { name: "导出研究归档" });
  await pack.click();
  await expect.poll(async () => (await repository.load()).projects[0]!.archives?.length).toBe(1);
  const first = (await repository.load()).projects[0]!.archives![0]!;
  const html = project.finalPaper!.html;
  const original = await readFile(html, "utf8");
  expect(original).toContain("样本数 4。");
  await writeFile(html, original.replace("样本数 4。", "样本数 5。"));
  await pack.click();
  await expect(panel.getByRole("alert")).toContainText("固定版本");
  expect((await repository.load()).projects[0]!.archives).toEqual([first]);
  const good = await validateResearchArchive(first.directory);
  expect(good.files.get("deliveries/0/paper.html")!.toString()).toBe(original);
  expect(good.files.get("deliveries/0/paper.md")!.toString()).toContain("样本数 4。");
  await writeFile(html, original);
  await pack.click();
  await expect.poll(async () => (await repository.load()).projects[0]!.archives?.length).toBe(2);
});

test("a formal draft survives a revision change and is sent only after explicit review of the new version", async ({
  study,
}) => {
  const { page, repository } = study;
  const panel = page.getByRole("region", { name: "教育研究课题组", exact: true });
  await panel.getByText("与团队研讨", { exact: true }).click();
  await panel.getByLabel("议题", { exact: true }).fill("样本范围");
  await panel.getByLabel("这次表达的是").selectOption("instruction");
  const body = panel.getByLabel("我的想法或回答");
  const draft = "这条正式指令最初针对第一版。";
  await body.fill(draft);
  await page.getByTestId("composer").fill("开始第二版，调整样本范围。");
  await page.getByTestId("composer").press("Enter");
  const current = async () => (await repository.load()).projects[0]!;
  await expect.poll(async () => (await current()).revision).toBe(2);
  await expect(body).toHaveValue(draft);
  const send = panel.getByRole("button", { name: "交给导师" });
  await expect(send).toBeDisabled();
  expect((await current()).m3?.discussions ?? []).toEqual([]);
  await panel.getByRole("button", { name: "已核对，按当前版本和轮次继续编辑" }).click();
  await expect(panel.getByLabel("这次表达的是")).toHaveValue("idea");
  await panel.getByLabel("这次表达的是").selectOption("instruction");
  await body.fill("已按第二版核对，使用新的样本范围。");
  await send.click();
  await expect
    .poll(
      async () =>
        (await current()).m3?.discussions
          ?.flatMap((t) => t.messages)
          .filter((m) => m.actor === "user").length,
    )
    .toBe(1);
  expect((await current()).m3!.discussions![0]).toMatchObject({
    revision: 2,
    topic: "样本范围",
    messages: expect.arrayContaining([
      expect.objectContaining({
        text: "已按第二版核对，使用新的样本范围。",
        intent: "instruction",
      }),
    ]),
  });
  await expect(body).toHaveValue("");
});
