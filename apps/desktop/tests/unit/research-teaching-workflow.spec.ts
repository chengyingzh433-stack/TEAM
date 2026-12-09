import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import type { ResearchGroupsState } from "../../contracts/research-group";
import {
  acceptedTeachingDraft,
  missingTeachingEvidence,
  teachingPaths,
  type TeachingQuestion,
} from "../../contracts/teaching-inquiry";
import {
  publishedTeachingMethods,
  searchTeachingMethods,
} from "../../contracts/teaching-method-library";
import { projectResearchMaterialAdoptionImpact } from "../../contracts/research-material-adoption-impact";
import { teachingPublication } from "../../electron/research-group/teaching-inquiry";
import {
  writingPracticePublication,
  validateWritingPractice,
} from "../../electron/research-group/writing-practice";
import {
  nominateTeachingMethod,
  decideTeachingMethod,
} from "../../electron/research-group/method-packages";
import { memberPrompt } from "../../electron/research-group/prompts";
import {
  previousTeachingManuscript,
  reconsideredStageReview,
  validatePaperArtifact,
} from "../../electron/research-group/paper-pipeline";
import { ResearchRepository } from "../../electron/research-group/repository";
import {
  awaitingTeachingClaimRegistration,
  ensureFusionReviewDecision,
} from "../../electron/research-group/fusion-review-decision";
import { reviewResearchTaskArtifact } from "../../electron/research-group/task-graph";
import {
  ensureFusionStageTasks,
  restoreStageReviewOwnership,
} from "../../electron/research-group/fusion-task-runtime";
import {
  m3Project,
  m3Activate,
  m3Artifact,
  m3ReadSources,
  M3_BODY,
} from "../helpers/research-m3-unit-fixture";

const questions: TeachingQuestion[] = [
  {
    id: "turns",
    question: "学生怎样回应上一位同伴？",
    unit: "相邻两次发言",
    material: "讨论逐字稿",
    method: "质性编码",
    path: "qualitative",
    target: "finding",
    product: "编码和反例",
    sourceIds: ["paper-a"],
    missing: "",
  },
  {
    id: "change",
    question: "回应频次是否改变？",
    unit: "同一小组同样时长的讨论",
    material: "两次逐组计数及条件",
    method: "比较描述统计",
    path: "quantitative",
    target: "finding",
    product: "分组变化",
    sourceIds: [],
    missing: "两个时点的课堂记录",
  },
];

async function reviewedDesign() {
  const { p, directory, at } = await m3Project("quantitative", "design");
  p.teachingWorkflow = 1;
  m3Activate(p, "lead");
  const draft = m3Artifact(p, "lead", "stage-draft", {
    questions,
    content: "比较相邻两次发言。私有示范笔记，只用于此课题。",
  });
  m3Activate(p, "reviewer");
  const b = m3Artifact(p, "reviewer", "stage-verification", {
    refs: [draft.id],
    verdict: "accept",
  });
  m3Activate(p, "mentor");
  const review = m3Artifact(p, "mentor", "stage-review", {
    refs: [draft.id, b.id],
    verdict: "accept",
  });
  return { p, directory, at, draft, review };
}

test("a reviewed design survives the first quantitative dataset; mixed questions keep separate material and method requirements", async () => {
  const { p, draft, at } = await reviewedDesign();
  expect(teachingPaths(p)).toEqual(["qualitative", "quantitative"]);
  expect(missingTeachingEvidence(p)).toEqual(["回应频次是否改变？ · 两个时点的课堂记录"]);
  p.currentStage = "analysis";
  ensureFusionStageTasks(p, at);
  const effect = projectResearchMaterialAdoptionImpact(p, "data");
  expect(effect.requiresDesignReview).toBe(false);
  expect(effect.affectedArtifactIds).not.toContain(draft.id);
  expect(() =>
    teachingPublication(
      p,
      "lead",
      { kind: "stage-draft", questionResults: [{ questionId: "turns", recordId: "fake" }] },
      ["paper-a"],
      [],
    ),
  ).toThrow("逐个");
  const original = p.evidence!.sources[0]!;
  p.evidence!.datasets.push({
    id: "counts",
    description: "构造课堂计数",
    sourceId: original.id,
    sha256: "f".repeat(64),
    file: original.file,
    delimiter: ",",
    permission: "user-authorized",
    dataKind: "synthetic",
  });
  ensureFusionStageTasks(p, at);
  expect(acceptedTeachingDraft(p, "design")?.id).toBe(draft.id);
  expect(missingTeachingEvidence(p)).toEqual([]);
});

test("a reopened writing input gets a new first manuscript without treating a retry as a mentor ruling", async () => {
  const { p, at } = await m3Project("theoretical", "writing");
  p.teachingWorkflow = 1;
  p.goal = "paper";
  m3Activate(p, "lead");
  const draft = m3Artifact(p, "lead", "stage-draft");
  m3Activate(p, "mentor");
  const ruling = m3Artifact(p, "mentor", "stage-review", {
    refs: [draft.id],
    verdict: "revise",
    round: 2,
  });
  const decision = {
    id: "operator",
    type: "decision" as const,
    revision: p.revision,
    stage: p.currentStage,
    at,
    detail: "补充本阶段条件",
  };
  p.events.push(
    { ...decision, artifactId: ruling.id },
    { ...decision, id: "retry", detail: "恢复指定成员" },
  );
  expect(reconsideredStageReview(p)?.artifactId).toBe(ruling.id);
  expect(previousTeachingManuscript(p)).toBeUndefined();
  for (const t of p.fusion!.tasks.filter(
    (t) => t.stage === "writing" && ["lead", "mentor"].includes(t.role),
  ))
    t.inputVersion++;
  expect(reconsideredStageReview(p)).toBeUndefined();
  expect(previousTeachingManuscript(p)?.id).toBe(draft.id);
  expect(memberPrompt(p, "lead")).toContain("作为新输入的第一份 stage-draft");
  expect(() =>
    validatePaperArtifact(p, "lead", { stage: "writing", kind: "stage-revision", refs: [] }),
  ).toThrow("本输入版本尚无当前稿");
});

test("only the reader of located body text can publish an exemplar, trial and a review of the current paragraph", async () => {
  const { p, at } = await m3Project("theoretical", "writing");
  p.teachingWorkflow = 1;
  const src = "paper-a",
    paragraph = "本例只能确认出现回应，无法推断安排改善了回应。";
  const input = {
    kind: "stage-material",
    exemplar: {
      sourceId: src,
      start: 0,
      excerpt: M3_BODY.slice(0, 12),
      location: "首段首句",
      reason: "先呈现证据，再界定解释。",
    },
  };
  m3Activate(p, "librarian");
  await expect(writingPracticePublication(p, "librarian", input, [], [src])).rejects.toThrow(
    "实读",
  );
  m3ReadSources(p, "librarian");
  await expect(
    writingPracticePublication(
      p,
      "librarian",
      { ...input, exemplar: { ...input.exemplar, start: 1 } },
      [],
      [src],
    ),
  ).rejects.toThrow("位置");
  const material = m3Artifact(
    p,
    "librarian",
    "stage-material",
    await writingPracticePublication(p, "librarian", input, [], [src]),
  );
  m3Activate(p, "lead");
  m3ReadSources(p, "lead");
  const content = {
    kind: "stage-draft",
    content: paragraph,
    writingTrial: {
      exemplarId: material.id,
      outline: "先问出现什么，再问能否归因。",
      interpretation: "从原始观察过渡到可反驳判断。",
      basis: "课堂构造片段中的第二次发言",
      paragraph,
    },
  };
  const draft = m3Artifact(p, "lead", "stage-draft", {
    content: paragraph,
    refs: [material.id],
    ...(await writingPracticePublication(p, "lead", content, [material.id], [src])),
  });
  const owner = m3Activate(p, "reviewer");
  m3ReadSources(p, "reviewer");
  const assessment = {
    kind: "stage-verification",
    verdict: "accept",
    assessment: "该句话仅报告存在性。缺少比较对象，不支持改善。",
  };
  await expect(
    writingPracticePublication(p, "reviewer", assessment, [draft.id], [src]),
  ).rejects.toThrow("本次复核");
  p.events.push({
    id: "test-read",
    at,
    revision: p.revision,
    role: "reviewer",
    type: "read",
    artifactId: draft.id,
    runId: owner.nativeRunId,
    detail: "读本版",
  });
  const verified = m3Artifact(p, "reviewer", "stage-verification", {
    refs: [draft.id],
    verdict: "accept",
    ...(await writingPracticePublication(p, "reviewer", assessment, [draft.id], [src])),
  });
  validateWritingPractice(p);
  const revisedText = paragraph + " 仍有其他解释。";
  const revised = m3Artifact(p, "lead", "stage-revision", {
    content: revisedText,
    refs: [material.id],
    ...(await writingPracticePublication(
      p,
      "lead",
      {
        ...content,
        content: revisedText,
        writingTrial: { ...content.writingTrial, paragraph: revisedText },
      },
      [material.id],
      [src],
    )),
  });
  await expect(
    writingPracticePublication(p, "reviewer", assessment, [draft.id], [src]),
  ).rejects.toThrow("当前");
  await expect(
    writingPracticePublication(
      p,
      "mentor",
      { kind: "stage-review", verdict: "accept" },
      [revised.id, verified.id],
      [src],
    ),
  ).rejects.toThrow("同一版");
  await writeFile(p.evidence!.sources[0]!.file, "原文已替换");
  await expect(writingPracticePublication(p, "librarian", input, [], [src])).rejects.toThrow();
  p.goal = "task";
  expect(await writingPracticePublication(p, "lead", { kind: "stage-draft" }, [], [])).toEqual({});
});

test("final acceptance requires the current reader manuscript and its independent reader", async () => {
  const { p } = await m3Project("theoretical", "audit");
  p.teachingWorkflow = 1;
  m3Activate(p, "lead");
  const checklist = m3Artifact(p, "lead", "stage-draft");
  const verify = { kind: "stage-verification", verdict: "accept" };
  const accept = { kind: "stage-review", verdict: "accept" };
  await expect(
    writingPracticePublication(p, "reviewer", verify, [checklist.id], []),
  ).rejects.toThrow("当前的完整论文");
  const draft = m3Artifact(p, "lead", "stage-revision");
  await expect(writingPracticePublication(p, "reviewer", verify, [draft.id], [])).resolves.toEqual(
    {},
  );
  await expect(writingPracticePublication(p, "mentor", accept, [draft.id], [])).rejects.toThrow(
    "独立论文试读者",
  );
  m3Artifact(p, "lead", "stage-revision");
  await expect(writingPracticePublication(p, "reviewer", verify, [draft.id], [])).rejects.toThrow(
    "当前的完整论文",
  );
});

test("a peer who opens the paper during registration does not invalidate the author's working version", async () => {
  const { p } = await m3Project("theoretical", "audit");
  p.teachingWorkflow = 1;
  const author = m3Activate(p, "lead");
  const draft = m3Artifact(p, "lead", "stage-revision");
  m3Activate(p, "reviewer");
  const hold = { kind: "stage-verification", verdict: "hold" };
  const provisional = await writingPracticePublication(p, "reviewer", hold, [draft.id], []);
  expect(provisional.awaitingClaimRegistration).toBe(true);
  const peer = m3Artifact(p, "reviewer", "stage-verification", {
    ...provisional,
    refs: [draft.id],
    verdict: "hold",
  });
  m3Activate(p, "mentor");
  const review = m3Artifact(p, "mentor", "stage-review", {
    refs: [draft.id, peer.id],
    round: 2,
    verdict: "revise",
  });
  expect(ensureFusionReviewDecision(p, review)).toBeUndefined();
  expect(p.fusion!.tasks.find((t) => t.role === "lead")?.currentArtifactId).toBe(draft.id);
  p.fusion!.attempts.find((a) => a.id === author.id)!.state = "succeeded";
  expect(await writingPracticePublication(p, "reviewer", hold, [draft.id], [])).toEqual({});
  p.fusion!.attempts.find((a) => a.id === author.id)!.state = "running";
  const later = m3Artifact(p, "reviewer", "stage-verification", {
    refs: [draft.id, peer.id],
    verdict: "hold",
  });
  expect(
    awaitingTeachingClaimRegistration(p, { ...review, refs: [draft.id, peer.id, later.id] }),
  ).toBe(false);
  review.verdict = "hold";
  expect(ensureFusionReviewDecision(p, review)?.taskIds).toContain("v1:audit:mentor");
});

test("a full paper may go to its reader on first delivery without a ceremonial revision", async () => {
  const { p } = await m3Project("theoretical", "audit");
  p.teachingWorkflow = 1;
  m3Activate(p, "lead");
  const submit = (content: string) =>
    writingPracticePublication(p, "lead", { kind: "stage-draft", content }, [], []);
  await expect(submit("# 审查清单\n\n1. 核对摘要和参考文献。")).rejects.toThrow("读者可直接阅读");
  const content =
    "# 已审论文\n\n## 摘要\n本题的概念和条件。\n\n## 论证\n给出一个反例。\n\n## 参考文献与阅读范围\n来源 [SRC:paper-a]";
  const draft = m3Artifact(p, "lead", "stage-draft", { content, ...(await submit(content)) });
  expect(draft.readerManuscript).toBe(true);
  expect(memberPrompt(p, "lead")).toContain("首份stage-draft即提交");
  await expect(
    writingPracticePublication(
      p,
      "reviewer",
      { kind: "stage-verification", verdict: "accept" },
      [draft.id],
      [],
    ),
  ).resolves.toEqual({});
  await expect(
    writingPracticePublication(
      p,
      "mentor",
      { kind: "stage-review", verdict: "accept" },
      [draft.id],
      [],
    ),
  ).rejects.toThrow("独立论文试读者");
});

test("method decisions survive reopening and publish exclusively reviewed, approved versions and shareable fields", async () => {
  const { p, at, draft, review, directory } = await reviewedDesign();
  const { p: other } = await m3Project();
  const repo = new ResearchRepository(directory);
  const state: ResearchGroupsState = {
    version: 1,
    config: { knowledgeDir: "" },
    projects: [p, other],
  };
  const method = {
    title: "话轮观察",
    procedure: "先记录前一句，再判断是否回应。",
    genre: "课堂研究",
    limits: "单次观察不能支持效果。",
    citation: "方法说明第1段",
  };
  const raw = { key: "turn", anchor: "比较相邻两次发言。", method };
  const one = nominateTeachingMethod(p, draft, review, raw);
  expect(nominateTeachingMethod(p, draft, review, raw)).toBe(one);
  const decide = (decision: "defer" | "return" | "approve") =>
    decideTeachingMethod(p, { id: one.id, version: 1, decision }, at);
  for (const decision of ["return", "defer"] as const) {
    decide(decision);
    expect(publishedTeachingMethods(state.projects)).toEqual([]);
  }
  decide("approve");
  decide("approve");
  expect(one.decisions.filter((d) => d.decision === "approve")).toHaveLength(1);
  const v2 = nominateTeachingMethod(p, draft, review, {
    ...raw,
    method: { ...method, limits: "应另行检查分歧与课堂条件。" },
  });
  expect(v2.version).toBe(2);
  await repo.save(state);
  const disk = await readFile(join(directory, "research-method-library", "catalog.json"), "utf8");
  expect(
    Object.keys((JSON.parse(disk) as { methods: Record<string, unknown>[] }).methods[0]!).sort(),
  ).toEqual(["id", "version", "title", "procedure", "genre", "limits", "citation"].sort());
  expect(disk).not.toContain("私有示范笔记");
  expect(disk).not.toContain(p.id);
  expect(disk).not.toContain(v2.method.limits);
  const restored = await new ResearchRepository(directory).load();
  expect(searchTeachingMethods(publishedTeachingMethods(restored.projects), "课堂 话轮")).toEqual([
    { id: one.id, version: 1, ...method },
  ]);
  expect(other.methodCandidates).toBeUndefined();
  decideTeachingMethod(p, { id: one.id, version: 2, decision: "approve" }, at);
  expect(searchTeachingMethods(publishedTeachingMethods(state.projects), "话轮")[0]?.version).toBe(
    2,
  );
  expect(publishedTeachingMethods(state.projects)).toHaveLength(2);
});

test("returning a later stage cannot reverse an earlier accepted decision; reopen restores an old cross-stage overwrite once", async () => {
  const { p, review, at } = await reviewedDesign();
  p.goal = "paper";
  p.currentStage = "analysis";
  ensureFusionStageTasks(p, at);
  // The earlier accounts are still in their original attempts. A later review can cite the design decision.
  const other = {
    ...review,
    id: "later-review",
    stage: "analysis" as const,
    verdict: "revise" as const,
    refs: [review.id],
  };
  p.artifacts.push(other);
  const wrong = {
    id: `review:${other.id}:${review.id}`,
    at,
    actor: "model" as const,
    reviewer: "mentor",
    verdict: "revision-required" as const,
    reason: "分析退修，引用前阶段裁定。",
  };
  p.fusion = reviewResearchTaskArtifact(p.fusion!, review.id, wrong);
  restoreStageReviewOwnership(p, at);
  const find = () => p.fusion!.artifacts.find((a) => a.id === review.id)!;
  expect(find().reviewState).toBe("accepted");
  expect(find().reviews).toContainEqual(wrong);
  const count = find().reviews.length;
  restoreStageReviewOwnership(p, at);
  expect(find().reviews).toHaveLength(count);
});
