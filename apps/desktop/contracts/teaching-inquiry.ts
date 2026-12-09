import type { ResearchArtifact, ResearchProject } from "./research-group";
import { RESEARCH_PATHS, type ResearchMethodConfig } from "./research-method";

export type InquiryPath = NonNullable<ResearchMethodConfig["path"]> | "planned";

export function paperPracticeRequired(
  p: Pick<ResearchProject, "teachingWorkflow" | "goal" | "entry">,
): boolean {
  return (
    p.teachingWorkflow === 1 && p.goal === "paper" && p.entry !== "manuscript" && p.entry !== "task"
  );
}
export interface TeachingQuestion {
  id: string;
  question: string;
  unit: string;
  material: string;
  method: string;
  path: InquiryPath;
  target: "design" | "finding";
  product: string;
  sourceIds: string[];
  missing: string;
}
export interface QuestionResult {
  passages?: string[];
  questionId: string;
  recordId: string;
}
export interface ToolHandoff {
  instructions: string;
  boundaryExample: string;
  trial: string;
}

function fields(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw Error("教学研究交付字段无效。");
  return value as Record<string, unknown>;
}
function text(value: unknown, empty = false): string {
  if (typeof value !== "string" || (!empty && !value.trim()) || value.length > 3000)
    throw Error("请填写可核查的教学研究内容（每项最多3000字）。");
  return value.trim();
}
export interface ClassroomTrial {
  manuscriptId: string;
  setting: string;
  observation: string;
}
export function decodeClassroomTrial(raw: unknown): ClassroomTrial {
  const r = fields(raw, ["manuscriptId", "setting", "observation"]);
  return {
    manuscriptId: identifier(r.manuscriptId),
    setting: text(r.setting),
    observation: text(r.observation),
  };
}
function identifier(value: unknown): string {
  if (typeof value !== "string" || !/^[\w-]{1,160}$/.test(value))
    throw Error("子问题或材料标识无效。");
  return value;
}
function rows<T>(value: unknown, parse: (v: unknown) => T, key: (r: T) => string): T[] {
  if (!Array.isArray(value) || !value.length || value.length > 32)
    throw Error("请提交1至32个子问题。");
  const list = (value as unknown[]).map(parse);
  if (new Set(list.map(key)).size !== list.length) throw Error("子问题标识重复。");
  return list;
}

export function decodeTeachingQuestions(value: unknown): TeachingQuestion[] {
  return rows(
    value,
    (v): TeachingQuestion => {
      const r = fields(v, [
        "id",
        "question",
        "unit",
        "material",
        "method",
        "path",
        "target",
        "product",
        "sourceIds",
        "missing",
      ]);
      if (
        ![...RESEARCH_PATHS, "planned"].some((path) => path === r.path) ||
        (r.target !== "design" && r.target !== "finding") ||
        !Array.isArray(r.sourceIds) ||
        r.sourceIds.length > 40
      )
        throw Error("请指定每个子问题的材料、方法和交付终点。");
      return {
        id: identifier(r.id),
        question: text(r.question),
        unit: text(r.unit),
        material: text(r.material),
        method: text(r.method),
        path: r.path as InquiryPath,
        target: r.target,
        product: text(r.product),
        sourceIds: [...new Set((r.sourceIds as unknown[]).map(identifier))],
        missing: text(r.missing, true),
      };
    },
    (r) => r.id,
  );
}
export function decodeQuestionResults(value: unknown): QuestionResult[] {
  return rows(
    value,
    (v) => {
      const r = fields(v, ["questionId", "recordId", "passages"]);
      if (
        r.passages !== undefined &&
        (!Array.isArray(r.passages) || !r.passages.length || r.passages.length > 24)
      )
        throw Error("请标明本题结论对应的连续原段。");
      return {
        questionId: identifier(r.questionId),
        recordId: identifier(r.recordId),
        ...(Array.isArray(r.passages)
          ? { passages: [...new Set((r.passages as unknown[]).map((v) => text(v)))] }
          : {}),
      };
    },
    (r) => r.questionId,
  );
}
export function decodeToolHandoff(value: unknown): ToolHandoff {
  const r = fields(value, ["instructions", "boundaryExample", "trial"]);
  return {
    instructions: text(r.instructions),
    boundaryExample: text(r.boundaryExample),
    trial: text(r.trial),
  };
}

type InquiryProject = Pick<
  ResearchProject,
  "artifacts" | "fusion" | "revision" | "teachingWorkflow" | "goal" | "path" | "evidence" | "m3"
>;

/** A historical draft stays readable; only the current task and its pins define this round. */
export function currentTeachingArtifact(p: InquiryProject, a: ResearchArtifact): boolean {
  if (a.revision !== p.revision) return false;
  const row = p.fusion?.artifacts.find((r) => r.id === a.id);
  const task = row && p.fusion?.tasks.find((t) => t.id === row.taskId);
  return (
    !!row &&
    !!task &&
    task.inputVersion === row.taskVersion &&
    !["superseded", "needs-review"].includes(row.reviewState)
  );
}
export function teachingQuestions(p: InquiryProject): TeachingQuestion[] {
  if (!p.teachingWorkflow) return [];
  return (
    p.artifacts.filter((a) => a.questions?.length && currentTeachingArtifact(p, a)).at(-1)
      ?.questions ?? []
  );
}
export function teachingPaths(p: InquiryProject): InquiryPath[] {
  const questions = teachingQuestions(p).filter((q) => q.target === "finding");
  return questions.length ? [...new Set(questions.map((q) => q.path))] : [p.path ?? "quantitative"];
}
export function acceptedTeachingDraft(
  p: InquiryProject,
  stage: ResearchArtifact["stage"],
): ResearchArtifact | undefined {
  const review = p.artifacts
    .filter(
      (a) =>
        a.stage === stage &&
        a.kind === "stage-review" &&
        currentTeachingArtifact(p, a) &&
        p.fusion?.tasks.some((t) => t.currentArtifactId === a.id),
    )
    .at(-1);
  if (review?.verdict !== "accept") return;
  return p.artifacts.find(
    (a) =>
      a.stage === stage &&
      a.role === "lead" &&
      review.refs.includes(a.id) &&
      currentTeachingArtifact(p, a) &&
      p.fusion?.tasks.some((t) => t.currentArtifactId === a.id),
  );
}

export function missingTeachingEvidence(p: InquiryProject): string[] {
  if (p.goal !== "paper") return [];
  const questions = teachingQuestions(p).filter((q) => q.target === "finding");
  const missing = questions.flatMap((q) => {
    const sources = p.evidence?.sources ?? [];
    const evidence = q.sourceIds.length ? sources.filter((s) => q.sourceIds.includes(s.id)) : [];
    if (q.path === "planned") return [q.question + " · " + (q.missing || q.method + "尚待实施")];
    if (
      q.path === "quantitative" &&
      !p.evidence?.datasets.some((d) => !q.sourceIds.length || q.sourceIds.includes(d.sourceId))
    )
      return [q.question + " · " + (q.missing || q.material)];
    const recorded = p.m3?.pathRecords?.some(
      (r) =>
        r.revision === p.revision &&
        r.questionId === q.id &&
        r.input.path === q.path &&
        r.sources.length &&
        r.sources.every((pin) => sources.some((s) => s.id === pin.id && s.sha256 === pin.sha256)),
    );
    if (q.path !== "quantitative" && !evidence.length && !recorded)
      return [q.question + " · " + (q.missing || q.material)];
    return [];
  });
  if (
    !questions.length &&
    (p.path ?? "quantitative") === "quantitative" &&
    !p.evidence?.datasets.length
  )
    missing.push("可用于分析的数据、来源与使用条件");
  return missing;
}

/** Source bytes and original question assignments decide which previously written passages need a new evidence check. */
export function teachingPassageEvidence(p: ResearchProject) {
  const draft = p.artifacts
    .filter((a) => a.revision === p.revision && a.questionResults?.some((r) => r.passages?.length))
    .at(-1);
  if (!draft) return [];
  const original =
    p.artifacts
      .slice(0, p.artifacts.indexOf(draft))
      .filter((a) => a.revision === p.revision && a.questions)
      .at(-1)?.questions ?? [];
  const current = teachingQuestions(p);
  const result = new Map<
    string,
    { text: string; artifactId: string; questions: string[]; changed: boolean }
  >();
  for (const row of draft.questionResults ?? []) {
    const pathRecord = p.m3?.pathRecords?.find(
      (r) => r.id === row.recordId && r.questionId === row.questionId,
    );
    const run = p.analyses?.find((r) => r.id === row.recordId);
    const q = current.find((q) => q.id === row.questionId),
      old = original.find((q) => q.id === row.questionId);
    const sameQuestion =
      !!q &&
      !!old &&
      q.path === old.path &&
      q.question === old.question &&
      q.unit === old.unit &&
      q.method === old.method &&
      q.material === old.material &&
      q.target === old.target &&
      q.sourceIds.length === old.sourceIds.length &&
      old.sourceIds.every((id) => q.sourceIds.includes(id));
    const evidenceCurrent = pathRecord
      ? pathRecord.sources.every((pin) =>
          p.evidence?.sources.some((s) => s.id === pin.id && s.sha256 === pin.sha256),
        )
      : !!run &&
        !!p.evidence?.datasets.some(
          (d) => d.id === run.spec.datasetId && d.sha256 === run.datasetSha256,
        );
    for (const text of row.passages ?? []) {
      const entry = result.get(text) ?? {
        text,
        artifactId: draft.id,
        questions: [],
        changed: false,
      };
      entry.changed ||= !sameQuestion || !evidenceCurrent;
      entry.questions.push(row.questionId);
      result.set(text, entry);
    }
  }
  return [...result.values()];
}
