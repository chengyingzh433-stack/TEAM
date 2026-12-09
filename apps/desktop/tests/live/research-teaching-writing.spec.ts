import { test, expect } from "@playwright/test";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  getRealAuthConfig,
  launchDesktop,
  launchPackagedDesktop,
  makeWorkspace,
  makeUserDataDir,
} from "../helpers/electron-app";
import type { ResearchProject } from "../../contracts/research-group";

test("teaching team traces an exemplar and independently reviews its own new paragraph", async () => {
  const auth = getRealAuthConfig();
  test.skip(!auth.enabled, auth.skipReason);
  const materialsSource = process.env.TEAM_TEACHING_PAPER_DIR;
  if (!auth.sourceDir || !materialsSource) throw Error("需要真实模型与验收用的公开论文材料目录。");
  const stageTimeout = 2_200_000;
  const stages = ["reading", "synthesis", "design", "analysis", "writing", "audit"];
  test.setTimeout(stages.length * stageTimeout + 120_000);
  const resumeProfile = process.env.TEAM_TEACHING_RESUME_PROFILE;
  if (
    resumeProfile &&
    (dirname(resolve(resumeProfile)) !== resolve(tmpdir()) ||
      !basename(resumeProfile).startsWith("teaching-writing-live-"))
  )
    throw Error("只能接续验收工具先前创建的隔离课题。");
  const profile = resumeProfile ?? (await makeUserDataDir("teaching-writing-live-"));
  const saved = resumeProfile
    ? (
        JSON.parse(await readFile(join(profile, "research-groups.json"), "utf8")) as {
          projects: ResearchProject[];
        }
      ).projects[0]
    : undefined;
  if (
    resumeProfile &&
    (!saved ||
      !["paused", "running", "needs-decision"].includes(saved.status) ||
      !saved.workspacePath.endsWith("/teaching-writing-live"))
  )
    throw Error("需要可在本机恢复的隔离验收课题。");
  const workspace = saved?.workspacePath ?? (await makeWorkspace("teaching-writing-live"));
  await chmod(profile, 0o700);
  const agentDir = join(profile, "agent"),
    kb = join(profile, "course"),
    materials = join(workspace, "original-passages");

  const provider = process.env.TEAM_TEACHING_PROVIDER ?? "openai-codex";
  const model = process.env.TEAM_TEACHING_MODEL ?? "gpt-6-astra";
  if (!saved) {
    await mkdir(agentDir, { mode: 0o700 });
    const credentials = JSON.parse(
      await readFile(join(auth.sourceDir, "auth.json"), "utf8"),
    ) as Record<string, unknown>;
    if (!credentials[provider]) throw Error("所选服务尚未配置凭据。");
    await writeFile(
      join(agentDir, "auth.json"),
      JSON.stringify({ [provider]: credentials[provider] }),
      { mode: 0o600 },
    );
    await writeFile(
      join(agentDir, "settings.json"),
      JSON.stringify({
        defaultProvider: provider,
        defaultModel: model,
        enabledModels: [provider + "/" + model],
        defaultThinkingLevel: "low",
      }),
    );
    await mkdir(join(kb, "索引"), { recursive: true });
    await mkdir(join(kb, "溯源"));
    await mkdir(materials);
    await writeFile(
      join(kb, "索引", "知识块.jsonl"),
      JSON.stringify({
        id: "METHOD",
        title: "观察单位、概念边界与证据",
        text: "先指明单位和材料，再对照证据与主张。说明竞争解释及未核实处。范文学习要回到作者的原段和本题的证据。",
        required_context_ids: [],
      }),
    );
    await writeFile(
      join(kb, "溯源", "来源清单.json"),
      JSON.stringify({ version: "teaching-proof" }),
    );
    const manifest = JSON.parse(await readFile(join(materialsSource, "manifest.json"), "utf8")) as {
      sources: { id: string; file: string; title: string }[];
    };
    const sources = manifest.sources.filter((s) => ["DA2025", "SMS2025"].includes(s.id));
    expect(sources).toHaveLength(2);
    for (const source of sources) {
      const original = await readFile(join(materialsSource, source.file), "utf8");
      const paragraphs = original.split(/\r?\n/);
      const start = paragraphs.findIndex((p) => p.trim() === "Introduction");
      expect(start).toBeGreaterThan(-1);
      const passage = paragraphs.slice(start, start + 4).join("\n");
      await writeFile(join(materials, source.file), passage);
    }
    await writeFile(
      join(materials, "manifest.json"),
      JSON.stringify({
        version: 1,
        sources: sources.map((s) => ({ ...s, textScope: "partial-text" })),
        datasets: [],
      }),
    );
    await writeFile(
      join(profile, "ui-state.json"),
      JSON.stringify({ language: "en", toolPermissionMode: "full-access" }),
    );
  }
  const harness = await (
    process.env.PI_APP_TEST_RELEASE_DIR ? launchPackagedDesktop : launchDesktop
  )(profile, {
    agentDir,
    initialWorkspaces: [workspace],
    envOverrides: { PI_APP_TEST_MODE: undefined },
  });
  const proc = harness.electronApp.process();
  let exit: string | undefined;
  proc.once("exit", (code, signal) => {
    exit = "TEAM进程退出 " + String(code) + " " + String(signal);
  });
  let project: ResearchProject | undefined;
  try {
    const page = await harness.firstWindow();
    if (saved) {
      const resume = page.getByRole("button", { name: "恢复未完成工作", exact: true });
      if (!(await resume.isVisible()))
        await page.locator(`[data-session-id="${saved.root.sessionId}"]`).first().click();
      await resume.click();
      await expect(page.getByRole("button", { name: "暂停全组", exact: true })).toBeVisible();
    } else {
      await page.getByRole("button", { name: "新建研究课题", exact: true }).click();
      const editor = page.getByRole("dialog", { name: "配置课题组阶段与模型" });
      await editor.getByLabel("课程知识库目录", { exact: true }).fill(kb);
      await editor.getByLabel("研究材料目录", { exact: true }).fill(materials);
      await editor.getByLabel("研究入口", { exact: true }).selectOption("materials");
      await editor.getByLabel("本轮研究目标", { exact: true }).selectOption("paper");
      await editor
        .getByRole("combobox")
        .filter({ has: editor.page().locator('option[value="theoretical"]') })
        .selectOption("theoretical");
      await editor.getByLabel("单次输入上下文上限（Token）").fill("400000");
      await editor.getByRole("button", { name: "检查并保存连接与阶段配置" }).click();
      await expect(editor).toBeHidden();
      await page
        .getByLabel("New thread prompt")
        .fill(
          "请写一篇短的教育研究概念论文，题目是教师怎样区别成绩预警信号与可据以行动的教学证据。用已提供的两篇公开论文引言节选分析这一区别，给一个明确标为构造的教学例子。仅讨论概念，不估计因果效果，不收集课堂数据。来源只读提供的节选，引用指明节选位置。每阶段只交足够回答的内容，避免重复查状态。请完成范文定位、拆段、本题试写、编辑试读、B独立复核及必要修订，指出一条可成立的主张以及一条需收窄的主张。",
        );
      await page.getByRole("button", { name: "Start thread", exact: true }).click();
    }
    for (const stage of stages.slice(
      saved?.currentStage ? stages.indexOf(saved.currentStage) : 0,
    )) {
      await expect
        .poll(
          async () => {
            if (exit) throw Error(exit);
            project = (
              JSON.parse(await readFile(join(profile, "research-groups.json"), "utf8")) as {
                projects: ResearchProject[];
              }
            ).projects[0];
            const failure = project?.events
              .slice(saved?.events.length ?? 0)
              .find((e) => e.type === "error");
            if (failure) throw Error(failure.detail);
            if (project?.status === "needs-decision")
              throw Error(project.artifacts.at(-1)?.content ?? "课题需要用户决定");
            return (
              project?.artifacts.some(
                (a) => a.stage === stage && a.kind === "stage-review" && a.verdict === "accept",
              ) &&
              (stage !== "audit" || project.status === "completed")
            );
          },
          {
            message: `等待 ${stage} 阶段的导师裁定`,
            timeout: stageTimeout,
            intervals: [4000, 10000],
          },
        )
        .toBe(true);
    }
    expect(project?.finalPaper).toBeDefined();
    const draft = project!.artifacts.find(
      (a) => a.stage === "writing" && a.kind === "stage-draft" && a.writingTrial,
    )!;
    const accepted = project!.artifacts
      .filter((a) => a.stage === "writing" && a.kind === "stage-review" && a.verdict === "accept")
      .at(-1)!;
    const checked = project!.artifacts.find((a) => a.trialReview && accepted.refs.includes(a.id))!;
    expect(accepted.refs).toContain(checked.trialReview!.artifactId);
    expect(
      project!.artifacts.find((a) => a.id === checked.trialReview!.artifactId)?.writingTrial
        ?.paragraph,
    ).toBeTruthy();
    expect(project!.m3?.specialists).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "editor",
          commissionedFor: draft.id,
          initialOpinion: expect.any(Object),
        }),
        expect.objectContaining({ kind: "external-reviewer", initialOpinion: expect.any(Object) }),
      ]),
    );
    await page.screenshot({ path: test.info().outputPath("writing-review.png") });
  } finally {
    await writeFile(
      test.info().outputPath("research-outcome.json"),
      JSON.stringify(
        {
          profile,
          workspace,
          provider,
          model,
          stage: project?.currentStage,
          status: project?.status,
          artifacts: project?.artifacts,
          reads: project?.sourceReads,
          finalPaper: project?.finalPaper,
          revisions: project?.fusion?.artifacts.map((a) => ({
            id: a.id,
            version: a.taskVersion,
            reviewState: a.reviewState,
          })),
          reviews: project?.m3?.specialists?.map((s) => ({
            kind: s.kind,
            stage: s.stage,
            reads: s.reads,
            opinion: s.initialOpinion,
          })),
          events: project?.events,
        },
        null,
        2,
      ),
    );
    await harness.close();
  }
});
