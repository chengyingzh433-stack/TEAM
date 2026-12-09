import type {
  ResearchArtifact,
  ResearchProject,
  ResearchRole,
} from "../../contracts/research-group";
import {
  decodeQuestionResults,
  decodeTeachingQuestions,
  decodeToolHandoff,
  teachingQuestions,
} from "../../contracts/teaching-inquiry";
import { isCurrentResearchAnalysis } from "./paper-pipeline";
import { currentResearchPathRecord } from "./research-paths";

export function teachingPublication(
  p: ResearchProject,
  role: ResearchRole,
  input: Record<string, unknown>,
  sources: string[],
  runs: string[],
): Partial<ResearchArtifact> {
  if (!p.teachingWorkflow || p.goal === "task" || p.entry === "manuscript") return {};
  if (role !== "lead" || !["stage-draft", "stage-revision"].includes(String(input.kind))) return {};
  if (p.currentStage === "question" || p.currentStage === "design") {
    const questions = decodeTeachingQuestions(input.questions);
    if (questions.some((q) => q.sourceIds.some((id) => !sources.includes(id))))
      throw Error("子问题只能关联本稿实际读取的来源；所需但尚未取得的材料写入 missing。");
    if (
      p.goal === "paper" &&
      p.currentStage === "design" &&
      !questions.some((q) => q.target === "finding")
    )
      throw Error("完整论文需要说明至少一个拟作判断的子问题。");
    if (p.currentStage === "design" && (p.goal === "tool" || input.toolHandoff !== undefined))
      return { questions, toolHandoff: decodeToolHandoff(input.toolHandoff) };
    return { questions };
  }
  if (!["analysis", "writing", "audit"].includes(p.currentStage ?? "")) return {};
  const questions = teachingQuestions(p).filter((q) => q.target === "finding");
  if (!questions.length) return {};
  const results = decodeQuestionResults(input.questionResults);
  if (questions.length !== results.length)
    throw Error("逐个关联本轮须回答的子问题和实际分析记录。");
  for (const q of questions) {
    const result = results.find((row) => row.questionId === q.id);
    if (!result || q.path === "planned") throw Error(q.question + "：该问题仍待取证或完成分析。");
    if (p.currentStage === "writing" || p.currentStage === "audit") {
      if (!result.passages?.length)
        throw Error(q.question + "：请随questionResults.passages定位本稿实际回答此题的段落。");
      for (const passage of result.passages) {
        const body = String(input.content),
          start = body.indexOf(passage);
        if (start < 0 || body.indexOf(passage, start + 1) >= 0)
          throw Error(q.question + "：请给出在本稿中唯一可定位的连续段落。");
      }
    }
    if (q.path === "quantitative") {
      const run = p.analyses?.find(
        (r) => r.id === result.recordId && r.role === "lead" && isCurrentResearchAnalysis(p, r),
      );
      const data = p.evidence?.datasets.find((d) => d.id === run?.spec.datasetId);
      if (
        !run ||
        !data ||
        !runs.includes(run.id) ||
        (q.sourceIds.length && !q.sourceIds.includes(data.sourceId))
      )
        throw Error(q.question + "：缺少与材料对应且已实际读取的有效计算。");
    } else {
      const record = currentResearchPathRecord(p, result.recordId);
      if (
        record.questionId !== q.id ||
        record.input.path !== q.path ||
        record.sources.some((s) => !sources.includes(s.id)) ||
        q.sourceIds.some((id) => !record.sources.some((s) => s.id === id))
      )
        throw Error(q.question + "：请关联本问题的路径记录及原文。");
    }
  }
  return { questionResults: results };
}
