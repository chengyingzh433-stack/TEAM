import { expect, test } from "@playwright/test";
import { RESEARCH_ROLES, type ResearchProject } from "../../contracts/research-group";
import type { ResearchSpecialist } from "../../contracts/research-m3";
import {
  researchExecutionRoute,
  type ResearchSingleTaskKind,
} from "../../contracts/research-method";
import { researchEditorialBrief } from "../../electron/research-group/language-editorial";
import { memberPrompt } from "../../electron/research-group/prompts";
import { specialistPrompt } from "../../electron/research-group/research-specialists";
import { m3Project } from "../helpers/research-m3-unit-fixture";

test("discovery, guided discussion, and a saved proposal distinguish a discipline question from a study of teaching", async () => {
  const { p } = await m3Project("quantitative", "question");
  const topic = "给定线圈中会不会产生感应电流？";
  const fusion = { ...p, objective: topic };
  const proposal: ResearchProject = {
    ...fusion,
    workflowVersion: undefined,
    sharedMethod: undefined,
    stages: undefined,
    path: undefined,
    scope: "proposal",
  };
  for (const project of [fusion, proposal]) {
    for (const role of RESEARCH_ROLES) {
      const prompt = memberPrompt(project, role);
      expect(prompt).toContain(topic);
      expect(prompt).toContain("由用户决定是否改题");
      expect(prompt).toContain("他们对电路条件的解释");
      expect(prompt).not.toContain("测量 因果 计划书");
    }
  }
  expect(memberPrompt(fusion, "mentor")).toContain("discussion-post");
  expect(memberPrompt({ ...fusion, currentStage: "scan" }, "mentor")).toContain("估计实施效果");
  expect(memberPrompt(fusion, "librarian")).toContain("页表或片段");
  expect(memberPrompt(fusion, "reviewer")).toContain("共同原始材料独立判断");
});

test("design and analysis attach the evidence needed by the selected educational research path", async () => {
  const { p } = await m3Project("quantitative", "design");
  const proof = {
    quantitative: "分母和比较单位",
    qualitative: "竞争读法与反例",
    theoretical: "框架假设和已用学生表现检验的命题",
    review: "综述中的样本数追到被引研究",
  } as const;
  for (const path of Object.keys(proof) as (keyof typeof proof)[]) {
    for (const currentStage of ["design", "analysis"] as const) {
      const prompt = memberPrompt({ ...p, path, currentStage, stages: undefined }, "lead");
      expect(prompt).toContain(proof[path]);
      for (const other of Object.keys(proof) as (keyof typeof proof)[]) {
        if (other !== path) expect(prompt).not.toContain(proof[other]);
      }
      if (path !== "quantitative") expect(prompt).not.toContain("run-analysis(planId,planVersion)");
    }
  }
  const design = memberPrompt(p, "lead");
  expect(design).toContain("可交未实施方案");
  expect(design).toContain("构念落实到任务、评分与解释");
  expect(design).toContain("共同结果指标和实施记录");
  const analysis = memberPrompt({ ...p, currentStage: "analysis" }, "lead");
  expect(analysis).toContain("模拟锚例");
  expect(analysis).toContain("共享教师条件");
  expect(analysis).toContain("run-analysis(planId,planVersion)");
});

test("scoped entry routes receive their specific evidence requirements without a whole-study assignment", async () => {
  const { p } = await m3Project("review", "reading");
  const tasks: [ResearchSingleTaskKind, string][] = [
    ["reading", "作者转引的实证单独注明"],
    ["citations", "指定引文能否支持对应原句"],
    ["design-review", "学习困难的依据"],
    ["chapter-edit", "只处理用户指定章节"],
    ["manuscript-review", "须核对考生作答"],
  ];
  for (const [kind, proof] of tasks) {
    const task = { kind, scope: "只核查用户给定范围" };
    const config = { ...p, entry: "task" as const, goal: "task" as const, task };
    const route = researchExecutionRoute(config);
    expect(route.mode).toBe("single-task");
    const project = { ...config, currentStage: route.startStage };
    const prompt = memberPrompt(project, "lead");
    expect(prompt).toContain(proof);
    expect(prompt).toContain(task.scope);
    expect(prompt).not.toContain("S6中A用path-record");
    expect(prompt).not.toContain("资料员登记literature-strategy");
    expect(prompt).not.toContain("先发表本阶段自己的独立稿/风险判断，再synthesis-context");
    if (kind === "citations") expect(prompt).not.toContain(researchEditorialBrief(project));
  }
});

test("regular writers and reviewers receive the editorial brief while B retains an independent first judgment", async () => {
  const { p } = await m3Project("qualitative", "writing");
  for (const currentStage of ["writing", "audit"] as const) {
    for (const workflowVersion of ["fusion-v2", undefined] as const) {
      const project = { ...p, currentStage, workflowVersion, stages: undefined };
      const brief = researchEditorialBrief(project);
      expect(memberPrompt(project, "lead")).toContain(brief);
      expect(memberPrompt(project, "mentor")).toContain(brief);
      const reviewer = memberPrompt(project, "reviewer");
      const blind = reviewer.indexOf("独立提出判据并提交 stage-risk");
      expect(blind).toBeGreaterThanOrEqual(0);
      expect(reviewer.indexOf(brief)).toBeGreaterThan(blind);
      expect(reviewer).toContain("然后才读取 A 的稿件");
      expect(memberPrompt(project, "librarian")).not.toContain(brief);
    }
  }
});

test("the method specialist matches the claim to its evidence in both the independent and follow-up opinion", () => {
  const specialist: ResearchSpecialist = {
    id: "method",
    kind: "method",
    label: "方法专员",
    ref: { workspaceId: "fixture", sessionId: "method" },
    revision: 1,
    taskId: "v1:design:specialist:method",
    stage: "design",
    objective: "检查解释评分是否能支持学习诊断",
    deliverable: "对诊断推断和材料的意见",
    exitCondition: "已定位争议与依据",
    integrator: "lead",
    sourceIds: [],
    artifactIds: [],
    state: "running",
    reads: [],
  };
  const at = "2026-01-01T00:00:00Z";
  const followup = {
    ...specialist,
    initialOpinion: { id: "op", content: "原判断", at, attemptId: "attempt" },
    discussionOpenedAt: at,
  };
  for (const request of [specialist, followup]) {
    expect(specialistPrompt(request)).toContain("任务与评分能否区分目标表现");
    expect(specialistPrompt(request)).toContain("specialist-submit");
  }
  expect(specialistPrompt(followup)).toContain("独立初判保持原样");
  expect(specialistPrompt({ ...specialist, kind: "external-reviewer" })).not.toContain(
    "任务与评分能否区分目标表现",
  );
});
