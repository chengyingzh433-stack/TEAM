import { expect, test } from "@playwright/test";
import { randomUUID, createHash } from "node:crypto";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ResearchProject, ResearchArtifact } from "../../contracts/research-group";
import { ResearchRepository } from "../../electron/research-group/repository";
import { validatePaperArtifact } from "../../electron/research-group/paper-pipeline";
import { manuscriptReviewFindings } from "../../electron/research-group/manuscript-review";

test("an author's handoff after the references stays outside a reader manuscript", () => {
  const { project } = reviewedProject("/tmp", "");
  const text =
    "## 参考文献\n一项研究。\n## 本轮审查回应\n已实际读取导师意见d257f07c-d65b-435e-bb65-9b607129da58。按本次交接要求提交完整stage-revision。";
  expect(manuscriptReviewFindings(project, "audit", text)).toContainEqual(
    expect.objectContaining({ code: "internal-review-record", line: 4 }),
  );
  expect(manuscriptReviewFindings(project, "audit", "> " + text.split("\n")[3])).toEqual([]);
});

function reviewedProject(workspace: string, content: string) {
  const manuscript: ResearchArtifact = {
    id: randomUUID(),
    role: "lead",
    kind: "stage-draft",
    stage: "audit",
    revision: 1,
    round: 0,
    createdAt: "2026-11-20T00:00:00Z",
    refs: [],
    toolCallId: "current-draft",
    content,
  };
  const risk: ResearchArtifact = {
    ...manuscript,
    id: randomUUID(),
    toolCallId: "independent-risk",
    kind: "stage-risk",
    role: "reviewer",
    content: "独立评议现有样本能支持的结论范围。",
  };
  const project: ResearchProject = {
    id: randomUUID(),
    root: { workspaceId: workspace, sessionId: "mentor" },
    workspacePath: workspace,
    objective: "复核物理教学正文与实施边界",
    workflowVersion: "fusion-v2",
    scope: "paper",
    goal: "paper",
    path: "quantitative",
    revision: 1,
    currentStage: "audit",
    status: "running",
    createdAt: manuscript.createdAt,
    updatedAt: manuscript.createdAt,
    knowledge: { directory: workspace, sha256: "test", version: "test", count: 0 },
    members: [],
    artifacts: [manuscript, risk],
    packets: [],
    events: [],
  };
  return { project, manuscript };
}

test("an export pins its manuscript and provenance before another version arrives during file IO", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "research-export-snapshot-"));
  const manuscript: ResearchArtifact = {
    id: randomUUID(),
    role: "lead",
    kind: "stage-draft",
    stage: "audit",
    revision: 1,
    round: 0,
    createdAt: "2026-11-08T00:00:00.000Z",
    refs: [],
    toolCallId: "v1",
    content: "# 已接受第一稿\n样本仅限本研究，不作因果推断。",
  };
  const project: ResearchProject = {
    id: randomUUID(),
    root: { workspaceId: workspace, sessionId: "mentor" },
    workspacePath: workspace,
    objective: "导出竞态软件演练",
    revision: 1,
    status: "completed",
    createdAt: manuscript.createdAt,
    updatedAt: manuscript.createdAt,
    knowledge: { directory: workspace, sha256: "test", version: "test", count: 0 },
    members: [],
    artifacts: [manuscript],
    packets: [],
    events: [],
  };
  const expected = structuredClone(manuscript);
  const pending = new ResearchRepository(workspace).writeFinalPaper(project, manuscript);
  // Synchronously advance the caller's objects while the real mkdir is pending.
  // No clock delay or mocked filesystem: a mutable export would mix v2 into the v1 folder.
  project.revision = 2;
  manuscript.content = "# 新到第二稿\n将相关误写成因果。";
  manuscript.revision = 2;
  const files = await pending;
  const [markdown, html, raw] = await Promise.all([
    readFile(files.markdown, "utf8"),
    readFile(files.html, "utf8"),
    readFile(files.provenance, "utf8"),
  ]);
  const provenance = JSON.parse(raw) as Record<string, unknown>;
  expect(markdown).toBe(expected.content + "\n");
  expect(html).toContain("已接受第一稿");
  expect(html).toContain("输入版本 1");
  expect(html).not.toContain("新到第二稿");
  expect(provenance.revision).toBe(1);
  expect(provenance.manuscriptId).toBe(expected.id);
  expect(provenance.manuscriptSha256).toBe(
    createHash("sha256").update(expected.content).digest("hex"),
  );
  expect(files.markdown).toContain(`paper-v1-${expected.id}`);
});

test("ordinary review refuses workflow logs in the current manuscript, allows revision and exports the corrected snapshot", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "reader-manuscript-"));
  const original = [
    "# 成绩与缺勤",
    "## 研究方法",
    "经阶段审阅接受有限探索范围继续分析。",
    "相关调用被拒、未生成结果，未比较两个模型。",
    "## 文献综合",
    "已读课程块EDU-N03-2-1仅用于综合框架。",
    "## 可复现说明",
    "文献实际读取范围为DA2025字符0—50000。",
  ].join("\n");
  const { project, manuscript } = reviewedProject(workspace, original);
  const repository = new ResearchRepository(workspace);
  const review = {
    kind: "stage-verification",
    stage: "audit",
    refs: [manuscript.id],
    verdict: "accept",
  };
  expect(() => validatePaperArtifact(project, "reviewer", review)).toThrow(/研究方法.*第 3 行/);
  expect(validatePaperArtifact(project, "reviewer", { ...review, verdict: "revise" }).round).toBe(
    0,
  );
  // A pre-existing verification attached to the right draft cannot bypass the mentor's check.
  const verification: ResearchArtifact = {
    ...manuscript,
    id: randomUUID(),
    role: "reviewer",
    kind: "stage-verification",
    verdict: "accept",
    refs: [manuscript.id],
  };
  project.artifacts.push(verification);
  expect(() =>
    validatePaperArtifact(project, "mentor", {
      ...review,
      kind: "stage-review",
      refs: [manuscript.id, verification.id],
    }),
  ).toThrow(/字符区间留在阅读记录/);
  await expect(repository.writeFinalPaper(project, manuscript)).rejects.toThrow(/研究范围怎样变化/);
  expect(await readdir(workspace)).toEqual([]);
  const pending = await repository.writeFinalPaper(project, manuscript, "review");
  const provenance = JSON.parse(await readFile(pending.provenance, "utf8")) as {
    manuscriptReviewFindings: { code: string; line: number }[];
  };
  expect(provenance.manuscriptReviewFindings.map((issue) => [issue.code, issue.line])).toEqual([
    ["stage-decision", 3],
    ["tool-execution", 4],
    ["course-read-receipt", 6],
    ["source-read-offsets", 8],
  ]);
  const revision: ResearchArtifact = {
    ...manuscript,
    id: randomUUID(),
    kind: "stage-revision",
    round: 1,
    refs: [manuscript.id],
    content:
      "# 成绩与缺勤\n## 研究方法\n仅估计调整后的关联。原计划的单变量模型未实施，现有结果无法回答调整前后关系是否不同。",
  };
  project.artifacts.push(revision);
  expect(validatePaperArtifact(project, "reviewer", { ...review, refs: [revision.id] }).round).toBe(
    1,
  );
  const final = await repository.writeFinalPaper(project, revision);
  expect(await readFile(final.markdown, "utf8")).toContain("调整前后关系是否不同");
  expect(await readFile(pending.markdown, "utf8")).toContain("相关调用被拒");
});

test("method disclosures, study materials and a design without collected data remain eligible", () => {
  const { project } = reviewedProject("/tmp", "");
  const body = [
    "# 电磁感应科学解释研究设计",
    "## 研究条件",
    "两个自然班预计约90人，尚无学生研究数据。模拟答案用于设计评分工具。两班均接受教学支持，不能识别净效应。",
    "DINA、RMSE与因果机制各有不同含义。[SRC:paper] [ANALYSIS:analysis]",
    "访谈中教师引述“相关调用被拒、未生成结果”。",
    "> 工具界面的原话是：经阶段审阅接受有限探索范围。",
    "```text",
    "已读课程块EDU-N03-2-1",
    "```",
  ].join("\n");
  for (const path of ["quantitative", "qualitative", "theoretical", "review"] as const)
    expect(manuscriptReviewFindings({ ...project, path }, "audit", body)).toEqual([]);
  expect(
    manuscriptReviewFindings(project, "writing", body + "\n【请在此填写结果】")[0],
  ).toMatchObject({
    code: "editorial-placeholder",
    section: "研究条件",
  });
  expect(
    manuscriptReviewFindings({ ...project, goal: "design" }, "design", "【请在此填写结果】"),
  ).toEqual([]);
});
