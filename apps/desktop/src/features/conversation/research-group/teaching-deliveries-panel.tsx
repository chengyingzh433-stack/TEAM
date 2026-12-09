import { useState } from "react";
import { WorkspaceDocumentLink } from "../workspace-document-link";
import type { ResearchProject, ResearchGroupAction } from "../../../../contracts/research-group";
import { researchStages } from "../../../../contracts/research-group";
import {
  acceptedTeachingDraft,
  missingTeachingEvidence,
  teachingQuestions,
  teachingPassageEvidence,
  currentTeachingArtifact,
} from "../../../../contracts/teaching-inquiry";
import { RESEARCH_GOAL_LABELS, RESEARCH_PATH_LABELS } from "../../../../contracts/research-method";
import { projectResearchTaskControls } from "../../../../contracts/research-task-controls";

export function TeachingDeliveriesPanel({
  project: p,
  act,
  busy,
}: {
  project: ResearchProject;
  act: (action: ResearchGroupAction) => Promise<void>;
  busy: boolean;
}) {
  const [trialError, setTrialError] = useState("");
  const questions = teachingQuestions(p);
  const missing = missingTeachingEvidence(p);
  const draft = acceptedTeachingDraft(p, "design");
  const delivery = p.teachingDeliveries?.find((d) => d.manuscriptId === draft?.id);
  const goal = RESEARCH_GOAL_LABELS[p.goal ?? "design"];
  const waiting = p.goal === "paper" && missing.length > 0 && !p.finalPaper;
  const decisions = p.fusion ? projectResearchTaskControls(p.fusion).waiting : [];
  return (
    <section className="research-group-records" aria-label="本轮成果与取证">
      <strong>本轮成果 · {goal}</strong>
      <p>
        {p.status === "completed"
          ? "本轮审阅完成"
          : waiting
            ? "论文待取证"
            : "下一步 · " +
              (researchStages(p).find((s) => s.id === p.currentStage)?.title ?? "确定研究问题")}
      </p>
      {missing.length > 0 && (
        <ul>
          {missing.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )}
      {decisions.map(({ request }) => (
        <p key={request.id}>待决定 · {request.question}</p>
      ))}
      {delivery && (
        <p>
          本版已获审 ·{" "}
          <WorkspaceDocumentLink path={delivery.files.docx ?? delivery.files.markdown}>
            {p.goal === "tool" ? "打开教学或评价工具" : "打开研究方案"}
          </WorkspaceDocumentLink>
        </p>
      )}
      {p.artifacts
        .filter((a) => a.revision === p.revision && (a.exemplar || a.writingTrial || a.trialReview))
        .map((a) => (
          <details key={a.id}>
            <summary>
              {a.exemplar ? "范文原段" : a.writingTrial ? "提纲、拆解与试写" : "B 的同版核查"} ·{" "}
              {a.id.slice(0, 8)}
              {!currentTeachingArtifact(p, a) ||
              !p.fusion?.tasks.some((t) => t.currentArtifactId === a.id)
                ? " · 历史版本"
                : ""}
            </summary>
            {a.exemplar && (
              <>
                <p>
                  {a.exemplar.location} · {a.exemplar.sourceId} · 字符 {a.exemplar.start}–
                  {a.exemplar.end}
                </p>
                <blockquote>{a.exemplar.excerpt}</blockquote>
                <p>{a.exemplar.reason}</p>
              </>
            )}
            {a.writingTrial && (
              <>
                <p>{a.writingTrial.outline}</p>
                <p>{a.writingTrial.interpretation}</p>
                <p>{a.writingTrial.basis}</p>
                <blockquote>{a.writingTrial.paragraph}</blockquote>
              </>
            )}
            {a.trialReview && (
              <p>
                所审稿 {a.trialReview.artifactId.slice(0, 8)} · {a.trialReview.assessment}
              </p>
            )}
          </details>
        ))}
      {teachingPassageEvidence(p).map((row) => (
        <details key={row.text}>
          <summary>
            {row.questions.join("、")} ·{" "}
            {row.changed ? "段落依据已变，待复核" : "段落所用材料版本一致"}
          </summary>
          <blockquote>{row.text}</blockquote>
        </details>
      ))}
      {questions.map((q) => (
        <details key={q.id}>
          <summary>{q.question}</summary>
          <p>
            观察单位 · {q.unit}
            <br />
            材料 · {q.material}
            <br />
            方法 · {q.method}（{q.path === "planned" ? "待实施" : RESEARCH_PATH_LABELS[q.path]}）
            <br />
            预期成果 · {q.product}
          </p>
          {q.sourceIds.map((id) => (
            <p key={id}>
              已取得 · {p.evidence?.sources.find((s) => s.id === id)?.title ?? "原材料已变更"}
            </p>
          ))}
          {q.missing && <p>拟订本版时待补 · {q.missing}</p>}
        </details>
      ))}
      {draft?.toolHandoff && (
        <details>
          <summary>使用说明与试用情况</summary>
          <p>{draft.toolHandoff.instructions}</p>
          <p>{draft.toolHandoff.boundaryExample}</p>
          <p>AI 团队试读记录 · {draft.toolHandoff.trial}</p>
          <p>
            {p.classroomTrials?.some((t) => t.manuscriptId === draft.id)
              ? "教师实际试用记录"
              : "尚待教师实际试用"}
          </p>
          {p.classroomTrials
            ?.filter((t) => t.manuscriptId === draft.id)
            .map((t) => (
              <p key={t.at}>
                {t.setting} · {t.observation}
              </p>
            ))}
          <details>
            <summary>登记教师实际试用</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const data = new FormData(form);
                setTrialError("");
                void act({
                  kind: "record-classroom-trial",
                  target: p.root,
                  input: {
                    manuscriptId: draft.id,
                    setting: String(data.get("setting") ?? ""),
                    observation: String(data.get("observation") ?? ""),
                  },
                })
                  .then(() => form.reset())
                  .catch((err) => setTrialError(String(err)));
              }}
            >
              <label>
                试用场合与时间
                <input name="setting" required maxLength={3000} />
              </label>
              <label>
                实际观察与困难
                <textarea name="observation" required maxLength={3000} />
              </label>
              <button type="submit" disabled={busy}>
                保存试用记录
              </button>
              {trialError && <p role="alert">{trialError}</p>}
            </form>
          </details>
        </details>
      )}
    </section>
  );
}
