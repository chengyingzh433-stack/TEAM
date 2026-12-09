import { setResearchMemberBudget } from "../helpers/research-member-budget";
import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  RESEARCH_ROLES,
  RESEARCH_ROLE_LABELS,
  type ResearchProject,
} from "../../contracts/research-group";
import { EDUCATION_MANUSCRIPT_STANDARDS } from "../../contracts/education-manuscript-review";
import { FUSION_STAGE_IDS, type ResearchMethodConfig } from "../../contracts/research-method";
import {
  getDesktopState,
  launchDesktop,
  launchPackagedDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { writeResearchEntryProvider } from "../helpers/research-entry-provider";

interface EntryCase {
  name: string;
  entry: NonNullable<ResearchMethodConfig["entry"]>;
  goal: NonNullable<ResearchMethodConfig["goal"]>;
  stage: (typeof FUSION_STAGE_IDS)[number];
  path?: "review";
  task?: ResearchMethodConfig["task"];
  citationIds?: string[];
  adopt?: "design" | "manuscript";
}
const cases: EntryCase[] = [
  {
    name: "no idea completes only bounded S0 direction",
    entry: "discovery",
    goal: "direction",
    stage: "scan",
  },
  {
    name: "existing title completes only S1 question",
    entry: "idea",
    goal: "question",
    stage: "question",
  },
  {
    name: "UI-adopted existing design continues at S5 without fabricated early acceptance",
    entry: "materials",
    goal: "design",
    stage: "design",
    adopt: "design",
  },
  {
    name: "classroom observation tool ends with a usable reviewed handoff",
    entry: "materials",
    goal: "tool",
    stage: "design",
    adopt: "design",
  },
  {
    name: "empirical paper keeps reviewed design while waiting for data and resumes with returned classroom counts",
    entry: "materials",
    goal: "paper",
    stage: "design",
    adopt: "design",
  },
  {
    name: "a literature-only review compares two texts with a reviewed finding and no classroom dataset",
    entry: "materials",
    goal: "paper",
    path: "review",
    stage: "analysis",
  },
  {
    name: "exactly three citations stay in audit with three active roles",
    citationIds: ["ENTRY-A", "ENTRY-B", "ENTRY-C"],
    entry: "task",
    goal: "task",
    stage: "audit",
    task: {
      kind: "citations",
      scope:
        "只核查 ENTRY-A、ENTRY-B、ENTRY-C 三条引用；ENTRY-UNSELECTED 不在本轮范围，不读取、不修改。",
    },
  },
  {
    name: "a single citation is reviewed without a paper writing exercise",
    entry: "task",
    goal: "task",
    stage: "audit",
    citationIds: ["ENTRY-A"],
    task: { kind: "citations", scope: "只核查 ENTRY-A 的第一处引文。" },
  },
  {
    name: "UI-adopted manuscript completes bounded audit without CSV",
    entry: "manuscript",
    goal: "task",
    stage: "audit",
    adopt: "manuscript",
    task: {
      kind: "manuscript-review",
      scope: "仅审阅提供稿件的结构和推断边界；缺原文及数据时保留待核验，不复算数值。",
    },
  },
];

async function launchEntryDesktop(
  profile: string,
  agentDir: string,
  workspace: string,
  phase: "entry" | "restart",
) {
  const harness = await (
    process.env.PI_APP_TEST_RELEASE_DIR ? launchPackagedDesktop : launchDesktop
  )(profile, {
    agentDir,
    initialWorkspaces: [workspace],
    testMode: "background",
    scrubProviderEnv: true,
  });
  const context = harness.electronApp.context();
  const errors = new Set<string>();
  context.on("console", (message) => {
    if (message.type() === "error") errors.add(message.text());
  });
  context.on("weberror", (event) => errors.add(event.error().message));
  const trace = test.info().project.use.trace === "on";
  if (trace) await context.tracing.start({ screenshots: true, snapshots: true });
  return {
    ...harness,
    close: async () => {
      try {
        for (const page of context.pages()) {
          for (const message of await page.consoleMessages())
            if (message.type() === "error") errors.add(message.text());
          for (const error of await page.pageErrors()) errors.add(error.message);
        }
        if (trace)
          await context.tracing.stop({ path: test.info().outputPath(`electron-${phase}.zip`) });
      } finally {
        await harness.close();
        await writeFile(
          test.info().outputPath(`renderer-${phase}.json`),
          JSON.stringify([...errors], null, 2),
        );
      }
      expect([...errors], "renderer console errors and uncaught exceptions").toEqual([]);
    },
  };
}

async function setup(entry: EntryCase) {
  const profile = await makeUserDataDir("research-entry-routes-"),
    workspace = await makeWorkspace("research-entry-routes");
  const agentDir = join(profile, "agent"),
    kb = join(profile, "course"),
    materials = join(profile, "materials");
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await mkdir(join(kb, "索引"), { recursive: true });
  await mkdir(join(kb, "溯源"), { recursive: true });
  await writeFile(
    join(kb, "索引", "知识块.jsonl"),
    JSON.stringify({
      id: "ENTRY-METHOD",
      title: "研究问题 证据 边界",
      text: "合成测试方法：只完成所选范围，已有材料不代表早期阶段已经执行。",
      required_context_ids: [],
    }),
  );
  await writeFile(join(kb, "溯源", "来源清单.json"), JSON.stringify({ version: "entry-fixture" }));
  await mkdir(materials, { recursive: true });
  const ids =
    entry.path === "review"
      ? ["ENTRY-A", "ENTRY-B"]
      : ["ENTRY-A", "ENTRY-B", "ENTRY-C", "ENTRY-UNSELECTED"];
  for (const id of ids)
    await writeFile(
      join(materials, `${id}.txt`),
      `合成软件验收来源 ${id}，不是真实研究。课堂论证需要原始文本；满意度不等于论证质量，关联不代表因果。`,
    );
  if (entry.path === "review") {
    await writeFile(
      join(materials, "ENTRY-A.txt"),
      "构造文献甲观察小组讨论。只要下一位发言者明确提到前一句见解，就计一次回应；是否补充了依据另行编码。",
    );
    await writeFile(
      join(materials, "ENTRY-B.txt"),
      "构造文献乙观察小组讨论。下一位发言者既要回应上一个见解，又要给出理由，才计一次有依据的回应。",
    );
  }
  await writeFile(
    join(materials, "manifest.json"),
    JSON.stringify({
      version: 1,
      sources: ids.map((id) => ({
        id,
        title: `合成来源 ${id}`,
        authors: "fixture",
        year: "2026",
        url: `https://example.test/${id}`,
        file: `${id}.txt`,
        kind: "paper",
      })),
      datasets: [],
    }),
  );
  if (entry.citationIds)
    await writeFile(
      join(materials, "ENTRY-A.txt"),
      "第一处引用[1]：观察可以说明回应出现。\n第二处引用[2]：附和与补充证据应分开记录。\n第三处引用[3]：单次记录不能推出策略有效。\n不在指定范围的第四处[4]。",
    );
  const supplied = join(workspace, `provided-${entry.adopt ?? "unused"}.txt`);
  await writeFile(
    supplied,
    "合成测试材料：课堂论证观察方案／稿件。\n研究问题、对象和材料条件仍需核查；仅审阅所提供文本，不宣称存在数据、效果或已通过早期研究。\n",
  );
  await writeFile(
    join(profile, "ui-state.json"),
    JSON.stringify({ language: "en", themeMode: "light", toolPermissionMode: "full-access" }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "research-entry-fixture",
      defaultModel: "gpt-6.1-sol",
      enabledModels: ["research-entry-fixture/gpt-6.1-sol"],
      compaction: { enabled: false },
    }),
  );
  await writeResearchEntryProvider(workspace, entry.citationIds);
  const harness = await launchEntryDesktop(profile, agentDir, workspace, "entry");
  return { harness, kb, materials, supplied, profile, workspace, agentDir };
}

function assertBoundedExecution(project: ResearchProject, entry: EntryCase) {
  const roles = entry.goal === "task" ? ["lead", "reviewer", "mentor"] : [...RESEARCH_ROLES];
  expect(project.status).toBe("completed");
  expect(project.currentStage).toBe(entry.stage);
  expect(project.evidence?.datasets).toEqual([]);
  expect(project.analyses ?? []).toEqual([]);
  expect(new Set(project.artifacts.map((artifact) => artifact.stage))).toEqual(
    new Set([entry.stage]),
  );
  expect(
    new Set(project.events.filter((event) => event.type === "started").map((event) => event.role)),
  ).toEqual(new Set(roles));
  const attempts = project.fusion!.attempts;
  expect(attempts.length).toBeGreaterThan(0);
  for (const attempt of attempts)
    expect(project.fusion!.tasks.find((task) => task.id === attempt.taskId)?.stage).toBe(
      entry.stage,
    );
  if (entry.goal === "task")
    expect(
      new Set(
        project
          .fusion!.tasks.filter((task) => task.id.startsWith(`v${project.revision}:`))
          .map((task) => task.role),
      ),
    ).toEqual(new Set(roles));
  for (const kind of [
    "stage-draft",
    "stage-risk",
    "stage-critique",
    "stage-revision",
    "stage-verification",
    "stage-review",
  ])
    expect(project.artifacts.some((artifact) => artifact.kind === kind)).toBe(true);
  const revised = project.artifacts.find((artifact) => artifact.kind === "stage-revision")!;
  const verification = project.artifacts.find(
    (artifact) => artifact.kind === "stage-verification",
  )!;
  const accepted = project.artifacts.find(
    (artifact) => artifact.kind === "stage-review" && artifact.verdict === "accept",
  )!;
  expect(verification.refs).toContain(revised.id);
  expect(accepted.refs).toEqual(expect.arrayContaining([revised.id, verification.id]));
  expect(
    project.events.some(
      (event) =>
        event.type === "read" && event.role === "reviewer" && event.artifactId === revised.id,
    ),
  ).toBe(true);
  expect(
    project.events.some(
      (event) =>
        event.type === "read" && event.role === "mentor" && event.artifactId === verification.id,
    ),
  ).toBe(true);
  const expectedSources = entry.citationIds ?? project.evidence!.sources.map((source) => source.id);
  for (const role of roles)
    expect(
      new Set(
        project.events
          .filter((event) => event.type === "source-read" && event.role === role)
          .map((event) => event.sourceId),
      ),
    ).toEqual(new Set(expectedSources));
  expect(new Set(revised.sourceIds)).toEqual(new Set(expectedSources));
  if (entry.task?.kind === "citations")
    expect(project.events.some((event) => event.sourceId === "ENTRY-UNSELECTED")).toBe(false);
}

async function restart(f: Awaited<ReturnType<typeof setup>>, rootId: string): Promise<Page> {
  await f.harness.close();
  f.harness = await launchEntryDesktop(f.profile, f.agentDir, f.workspace, "restart");
  const page = await f.harness.firstWindow();
  if (!(await page.getByRole("region", { name: "本轮成果与取证" }).isVisible()))
    await page.locator(`[data-session-id="${rootId}"]`).first().click();
  await expect(page.getByRole("region", { name: "本轮成果与取证" })).toBeVisible();
  return page;
}

async function checkOpenReviewedDocument(
  f: Awaited<ReturnType<typeof setup>>,
  page: Page,
  label: string,
  file: string,
) {
  // Exercise the real workspace lookup and surface an OS error without launching a viewer in CI.
  await f.harness.electronApp.evaluate(({ shell }, expected) => {
    shell.openPath = async (path) =>
      path === expected
        ? "No application is associated with this document"
        : "Unexpected document path";
  }, file);
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "No application is associated with this document" }),
  ).toBeVisible();
}

async function checkMethodLibrary(page: Page) {
  await page.getByText("方法收录与共用方法库", { exact: true }).click();
  await page.getByRole("button", { name: "从获审成果提炼方法" }).click();
  const method = {
    title: "相邻两次发言观察",
    procedure: "同时照录前一句与回应，再标注论据。",
    genre: "课堂观察",
    limits: "一次发言不能证明教学改善。",
    citation: "合成方法说明，附和与有依据回应，第1段",
  };
  for (const [label, value] of [
    ["来源稿中的连续原句", "先记录前一句，再照录学生回应并圈出理由。"],
    ["方法名称", method.title],
    ["操作步骤", method.procedure],
    ["适用体裁", method.genre],
    ["适用条件与局限", method.limits],
    ["可共享的出处与位置", method.citation],
  ])
    await page.getByLabel(label!, { exact: true }).fill(value!);
  await page.getByRole("button", { name: "保存为本课题候选" }).click();
  await page.getByText("相邻两次发言观察 · 第1版 · 待决定", { exact: true }).click();
  await page.screenshot({ path: test.info().outputPath("method-pending.png") });
  await page.getByRole("button", { name: "暂缓", exact: true }).click();
  await expect(page.getByText("本机尚无已收录方法。", { exact: true })).toBeVisible();
  await page.getByText("本机尚无已收录方法。", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("method-deferred.png") });
  await page.getByRole("button", { name: "收录此版本" }).click();
  await expect(page.getByText("相邻两次发言观察 · 第1版 · 已收录", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("method-approved.png") });
}
for (const entry of cases)
  test(`AC20 ${entry.name}`, async () => {
    test.setTimeout(120_000);
    const f = await setup(entry);
    let page = await f.harness.firstWindow();
    const current = async () => (await getDesktopState(page)).researchGroups?.projects[0];
    try {
      await f.harness.electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.setSize(1480, 1000),
      );
      await page.getByRole("button", { name: "新建研究课题", exact: true }).click();
      const editor = page.getByRole("dialog", { name: "配置课题组阶段与模型", exact: true });
      await editor.getByLabel("课程知识库目录", { exact: true }).fill(f.kb);
      await editor.getByLabel("研究材料目录", { exact: true }).fill(entry.adopt ? "" : f.materials);
      await editor.getByLabel("研究入口", { exact: true }).selectOption(entry.entry);
      await editor.getByLabel("本轮研究目标", { exact: true }).selectOption(entry.goal);
      if (entry.path) {
        await editor.getByLabel("研究路径", { exact: true }).selectOption(entry.path);
        await editor.getByLabel("单次输入上下文上限（Token）").fill("900000");
      }
      if (entry.task) {
        await editor.getByLabel("单项任务类型", { exact: true }).selectOption(entry.task.kind);
        await editor.getByLabel("单项任务范围", { exact: true }).fill(entry.task.scope);
      }
      await setResearchMemberBudget(editor, "500000");
      for (const role of RESEARCH_ROLES)
        await editor
          .getByLabel(`默认${RESEARCH_ROLE_LABELS[role]}模型`, { exact: true })
          .selectOption(
            JSON.stringify({ provider: "research-entry-fixture", modelId: "gpt-6.1-sol" }),
          );
      await editor.getByLabel("研究入口", { exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath("entry-configuration.png") });
      await editor.getByRole("button", { name: "检查并保存连接与阶段配置", exact: true }).click();
      await expect(editor).toBeHidden();
      if (entry.goal === "tool") {
        const help = page.getByText("当前能力与使用说明", { exact: true });
        await help.click();
        const standards = page.getByText("教育教学研究审稿标准", { exact: true });
        await standards.click();
        for (const { title, check } of EDUCATION_MANUSCRIPT_STANDARDS) {
          await expect(standards.locator("..").getByText(title, { exact: true })).toBeVisible();
          await expect(standards.locator("..").getByText(check, { exact: true })).toBeVisible();
        }
        await standards
          .locator("..")
          .screenshot({ path: test.info().outputPath("five-review-standards.png") });
        await help.click();
      }
      await page
        .getByLabel("New thread prompt")
        .fill(
          `确定性软件验收：${entry.name}。${entry.task?.scope ?? "仅完成所选本轮目标；不执行后续阶段，不虚构早期已接受成果。"}`,
        );
      await page.screenshot({ path: test.info().outputPath("commission-ready.png") });
      await page.getByRole("button", { name: "Start thread", exact: true }).click();
      await expect.poll(async () => (await current())?.revision).toBe(1);
      const panel = page.getByRole("region", { name: "教育研究课题组", exact: true });
      if (entry.adopt) {
        await expect.poll(async () => (await current())?.status).toBe("paused");
        expect((await current())!.fusion!.attempts).toEqual([]);
        await f.harness.electronApp.evaluate(
          ({ dialog }, filePaths) => {
            const original = dialog.showOpenDialog;
            dialog.showOpenDialog = async () => {
              dialog.showOpenDialog = original;
              return { canceled: false, filePaths };
            };
          },
          [f.supplied],
        );
        await panel.getByRole("button", { name: "导入研究材料", exact: true }).click();
        await expect.poll(async () => (await current())?.importedMaterials?.length).toBe(1);
        const material = (await current())!.importedMaterials![0]!,
          item = panel.locator(`[data-material-id="${material.id}"]`);
        await item.locator(":scope > summary").click();
        await item
          .getByLabel(`${basename(f.supplied)} 材料用途`, { exact: true })
          .selectOption(entry.adopt);
        await item
          .getByLabel(`${basename(f.supplied)} 来源及提供说明`, { exact: true })
          .fill("用户提供的合成软件验收材料；仅用于限定范围审阅，不是真实研究来源或数据。");
        await item.getByRole("button", { name: "查看上述影响并采用材料", exact: true }).click();
        await expect
          .poll(async () => (await current())?.evidence?.sources[0]?.kind)
          .toBe(entry.adopt);
        await item.locator(":scope > summary").click();
        await panel.getByRole("button", { name: "清点实际材料", exact: true }).click();
        await expect
          .poll(async () => (await current())?.entryInventory?.firstMissingStage)
          .toBe(entry.stage);
        expect((await current())!.entryInventory!.canStart).toBe(true);
        expect((await current())!.artifacts).toEqual([]);
        if (entry.adopt === "manuscript") {
          const inventory = panel.getByTestId("research-entry-inventory");
          if (!(await inventory.evaluate((element) => element.hasAttribute("open"))))
            await inventory.locator(":scope > summary").click();
          await expect(inventory).toContainText("数值结果暂不能复算");
          await expect(inventory).toContainText("支持原文");
        }
        await page.screenshot({
          path: test.info().outputPath("adopted-entry-before-execution.png"),
        });
        if (entry.goal !== "task")
          await panel.getByRole("button", { name: "恢复未完成工作", exact: true }).click();
      }
      if (entry.goal === "task") {
        if ((await current())?.status === "running")
          await panel.getByRole("button", { name: "暂停全组", exact: true }).click();
        const scope = page.getByTestId("research-m3-scope");
        await scope.locator(":scope > summary").click();
        await scope
          .getByLabel("目标材料")
          .selectOption(entry.citationIds?.[0] ?? (await current())!.evidence!.sources[0]!.id);
        await scope.getByRole("button", { name: "查看目标原文" }).click();
        for (let i = 0; i < (entry.citationIds?.length ?? 1); i++)
          await scope.getByRole("checkbox").nth(i).check();
        await scope.getByRole("button", { name: "固定选定范围", exact: true }).click();
        await expect.poll(async () => (await current())?.m3?.scopes?.length).toBe(1);
        await scope.screenshot({ path: test.info().outputPath("selected-scope.png") });
        await panel.getByRole("button", { name: "恢复未完成工作", exact: true }).click();
      }
      if (entry.path === "review") {
        await expect
          .poll(
            async () => {
              const p = await current();
              const error = p?.events.find((e) => e.type === "error");
              if (error) throw Error(error.detail);
              return p?.artifacts.some(
                (a) =>
                  a.stage === "analysis" && a.kind === "stage-review" && a.verdict === "accept",
              );
            },
            { timeout: 75_000 },
          )
          .toBe(true);
        const project = (await current())!;
        const analysis = project.artifacts.find(
          (a) => a.stage === "analysis" && a.kind === "stage-revision",
        )!;
        expect(project.path).toBe("review");
        expect(project.evidence!.datasets).toEqual([]);
        expect(project.analyses ?? []).toEqual([]);
        expect(analysis.content).toContain("两篇文献的回应次数不能直接相比");
        const record = project.m3!.pathRecords!.find(
          (r) => r.id === analysis.questionResults?.[0]?.recordId,
        )!;
        expect(record.input.review?.inclusionCriteria).toContain("两篇");
        expect(record.sources.map((s) => s.id).sort()).toEqual(["ENTRY-A", "ENTRY-B"]);
        expect(project.m3!.pathReviews).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              role: "reviewer",
              artifactId: analysis.id,
              recordId: record.id,
            }),
          ]),
        );
        await panel.getByRole("button", { name: "暂停全组", exact: true }).click();
        await expect.poll(async () => (await current())?.status).toBe("paused");
        await page.screenshot({ path: test.info().outputPath("literature-only-review.png") });
        return;
      }
      if (entry.goal === "paper") {
        await expect
          .poll(async () => (await current())?.teachingDeliveries?.length, { timeout: 75000 })
          .toBe(1);
        const project = (await current())!,
          id = project.teachingDeliveries![0]!.manuscriptId;
        await expect(page.getByText("论文待取证", { exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "打开研究方案" })).toBeVisible();
        await page.getByText("论文待取证", { exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath("waiting-for-evidence.png") });
        await checkOpenReviewedDocument(
          f,
          page,
          "打开研究方案",
          project.teachingDeliveries![0]!.files.docx!,
        );
        expect(project.finalPaper).toBeUndefined();
        const design = await readFile(project.teachingDeliveries![0]!.files.markdown, "utf8");
        expect(design).toContain("边界样例");
        expect(design).toContain("试用情况");
        page = await restart(f, project.root.sessionId);
        await expect(page.getByRole("region", { name: "本轮成果与取证" })).toContainText(
          "两个时点的课堂计数",
        );
        await page.getByText("论文待取证", { exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath("missing-counts-after-restart.png") });
        const csv = join(f.workspace, "counts.csv");
        await writeFile(csv, "group,before,after\ng1,2,3\ng2,4,3\n");
        await f.harness.electronApp.evaluate(({ dialog }, file) => {
          const original = dialog.showOpenDialog;
          dialog.showOpenDialog = async () => {
            dialog.showOpenDialog = original;
            return { canceled: false, filePaths: [file] };
          };
        }, csv);
        await page.getByRole("button", { name: "导入研究材料", exact: true }).click();
        const row = page.locator("summary").filter({ hasText: /^counts\.csv ·/ });
        await row.click();
        const item = row.locator("..");
        await item.getByLabel("counts.csv 材料用途", { exact: true }).selectOption("data");
        await item
          .getByLabel("counts.csv 来源及提供说明", { exact: true })
          .fill("软件验收用合成课堂计数。");
        await item.getByLabel("counts.csv 材料性质", { exact: true }).selectOption("synthetic");
        await item
          .getByLabel("counts.csv 使用依据", { exact: true })
          .selectOption("user-authorized");
        await item.getByRole("button", { name: "查看上述影响并采用材料", exact: true }).click();
        await expect.poll(async () => (await current())?.evidence?.datasets.length).toBe(1);
        expect((await current())?.currentStage).toBe("analysis");
        expect((await current())?.teachingDeliveries?.[0]?.manuscriptId).toBe(id);
        await expect(page.getByRole("button", { name: "打开研究方案" })).toBeVisible();
        await page.getByRole("button", { name: "打开研究方案" }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath("returned-data-kept-design.png") });
        return;
      }
      await expect
        .poll(
          async () => {
            const project = await current();
            const errors = project?.events.filter((event) => event.type === "error") ?? [];
            if (errors.length) throw new Error(errors.map((event) => event.detail).join("\n"));
            return project?.status;
          },
          { timeout: 75_000 },
        )
        .toBe("completed");
      const project = (await current())!;
      assertBoundedExecution(project, entry);
      if (entry.citationIds) {
        const draft = project.artifacts.find((a) => a.kind === "stage-revision")!;
        expect(draft.scopeFindings).toHaveLength(entry.citationIds.length);
        expect(draft.content).not.toContain("不在指定范围的第四处");
        expect(project.artifacts.some((a) => a.writingTrial || a.trialReview)).toBe(false);
      }
      await expect(panel).toContainText("本轮审阅完成");
      if (entry.goal === "tool") {
        await expect(page.getByRole("button", { name: "打开教学或评价工具" })).toBeVisible();
        const state = await getDesktopState(page);
        const project = state.researchGroups!.projects[0]!;
        const output = await readFile(project.teachingDeliveries![0]!.files.markdown, "utf8");
        expect(output).toContain("先记录前一句");
        expect(output).toContain("待教师课堂试用");
        expect(project.finalPaper).toBeUndefined();
        expect(output).toContain("|前一句发言|本次回应|");
        await page.getByRole("button", { name: "打开教学或评价工具" }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath("reviewed-classroom-tool.png") });
        await checkOpenReviewedDocument(
          f,
          page,
          "打开教学或评价工具",
          project.teachingDeliveries![0]!.files.docx!,
        );
        await checkMethodLibrary(page);
        page = await restart(f, project.root.sessionId);
        await page.getByRole("button", { name: "新建研究课题", exact: true }).click();
        const config = page.getByRole("dialog", { name: "配置课题组阶段与模型", exact: true });
        if (!(await config.isVisible()))
          await page.getByRole("button", { name: "配置阶段、模型与知识库", exact: true }).click();
        await config.getByLabel("研究入口", { exact: true }).selectOption("materials");
        await config.getByRole("button", { name: "检查并保存连接与阶段配置" }).click();
        await expect(config).toBeHidden();
        await page
          .getByLabel("New thread prompt")
          .fill("第二个隔离课题，检索方法，先等待采用本课题材料。");
        await page.getByRole("button", { name: "Start thread", exact: true }).click();
        await expect
          .poll(async () => (await getDesktopState(page)).researchGroups!.projects.length)
          .toBe(2);
        await page.getByText("方法收录与共用方法库", { exact: true }).click();
        await page.getByLabel("检索已收录方法", { exact: true }).fill("相邻");
        await expect(page.getByText("相邻两次发言观察 · 第1版", { exact: true })).toBeVisible();
        await expect(
          page.getByText("相邻两次发言观察 · 第1版 · 已收录", { exact: true }),
        ).toHaveCount(0);
        const found = page.getByText("相邻两次发言观察 · 第1版", { exact: true });
        await found.click();
        await found.scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath("new-project-method-search.png") });
      }
      await page.screenshot({ path: test.info().outputPath("bounded-entry-completed.png") });
      await writeFile(
        test.info().outputPath("entry-route-evidence.json"),
        JSON.stringify(
          {
            evidenceLevel:
              "E: actual UI, native Pi tools, deterministic local provider; synthetic sources are not R/C content truth",
            entry,
            project,
          },
          null,
          2,
        ),
      );
    } finally {
      try {
        await writeFile(
          test.info().outputPath("entry-route-exit-state.json"),
          JSON.stringify((await current()) ?? null, null, 2),
        );
      } finally {
        await f.harness.close();
      }
    }
  });
