import type {
  ResearchArtifact,
  ResearchProject,
  ResearchRole,
} from "../../contracts/research-group";
import {
  currentTeachingArtifact,
  acceptedTeachingDraft,
  paperPracticeRequired,
} from "../../contracts/teaching-inquiry";
import { readPinnedResearchFile, researchHash } from "./materials";
import { researchM3Owner } from "./m3-owner";
import { stageManuscript } from "./paper-pipeline";

function field(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 6000)
    throw Error("请填写" + name + "（最多6000字）。");
  return value.trim();
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("论文写作缺少结构化范文或试写记录。");
  return value as Record<string, unknown>;
}
async function locatedExemplar(
  p: ResearchProject,
  role: ResearchRole,
  raw: Record<string, unknown>,
) {
  const source = p.evidence?.sources.find((s) => s.id === raw.sourceId && s.kind === "paper");
  if (!source) throw Error("范文需要来自已采用的论文原文。");
  const body = await readPinnedResearchFile(source);
  const excerpt = field(raw.excerpt, "原文连续短段");
  const start = raw.start;
  if (
    typeof start !== "number" ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    body.slice(start, start + excerpt.length) !== excerpt
  )
    throw Error("范文原段与原文位置不符。");
  const read = p.sourceReads?.find(
    (r) =>
      r.sourceId === source.id &&
      r.sourceSha256 === source.sha256 &&
      r.bodySha256 === researchHash(body) &&
      r.sessionId === p.members.find((m) => m.role === role)?.ref.sessionId &&
      r.start <= start &&
      r.end >= start + excerpt.length &&
      ["partial-text", "full-text"].includes(r.depth),
  );
  if (!read) throw Error("本人须先实读范文正文所在区间。只有摘要时请继续寻找原文。");
  return {
    sourceId: source.id,
    sourceSha256: source.sha256,
    readId: read.id,
    locatorId: read.locatorId,
    start,
    end: start + excerpt.length,
    excerpt,
    location: field(raw.location, "页码或段落位置"),
    reason: field(raw.reason, "选段依据"),
  };
}

export async function writingPracticePublication(
  p: ResearchProject,
  role: ResearchRole,
  input: Record<string, unknown>,
  refs: string[],
  sources: string[],
): Promise<Partial<ResearchArtifact>> {
  if (!paperPracticeRequired(p)) return {};
  if (
    (p.currentStage === "writing" || p.currentStage === "audit") &&
    role === "reviewer" &&
    input.kind === "stage-verification" &&
    input.verdict === "hold"
  ) {
    const draft = stageManuscript(p);
    const pin = p.fusion?.artifacts.find((a) => a.id === draft?.id);
    const author = p.fusion?.attempts.find((a) => a.id === pin?.attemptId);
    if (
      draft &&
      refs.includes(draft.id) &&
      author?.state === "running" &&
      author.nativeRunId &&
      !p.claims?.claims.some((claim) => claim.artifactId === draft.id)
    )
      return { awaitingClaimRegistration: true };
  }
  if (
    p.currentStage === "audit" &&
    role === "lead" &&
    ["stage-draft", "stage-revision"].includes(String(input.kind))
  ) {
    const lines = String(input.content)
      .split(/\r?\n/)
      .map((line) =>
        line
          .trim()
          .replace(/^#{1,6}\s+/, "")
          .replace(/^\*\*/, ""),
      );
    if (
      !lines.some((line) => /^(?:摘要|abstract)(?:$|[\s:：*])/i.test(line)) ||
      !lines.some((line) => /^(?:参考文献|references\b)/i.test(line))
    )
      throw Error(
        "请提交读者可直接阅读的论文，含独立的摘要、正文和参考文献栏目。审查清单可随审阅意见保存。",
      );
    return { readerManuscript: true };
  }
  if (
    p.currentStage === "audit" &&
    input.verdict === "accept" &&
    ((role === "mentor" && input.kind === "stage-review") ||
      (role === "reviewer" && input.kind === "stage-verification"))
  ) {
    const manuscript = p.artifacts.find(
      (a) =>
        a.stage === "audit" &&
        a.role === "lead" &&
        (a.kind === "stage-revision" || (a.kind === "stage-draft" && a.readerManuscript)) &&
        refs.includes(a.id) &&
        currentTeachingArtifact(p, a) &&
        p.fusion?.tasks.some((t) => t.currentArtifactId === a.id),
    );
    if (!manuscript)
      throw Error(
        "终审接受须实读并引用当前的完整论文。请 A 提交带摘要、正文及参考文献的全文，组内审查清单可留作附件。",
      );
    if (role === "reviewer") return {};
    const reader = p.m3?.specialists?.find(
      (s) =>
        s.kind === "external-reviewer" &&
        s.commissionedFor === manuscript.id &&
        s.initialOpinion &&
        s.reads.some((r) => r.kind === "artifact" && r.id === manuscript.id),
    );
    if (!reader) throw Error("请等待独立论文试读者实读当前完整稿并提交意见，再裁定终审。");
    const trial = acceptedTeachingDraft(p, "writing")?.writingTrial;
    const material = p.artifacts.find(
      (a) => a.id === trial?.exemplarId && currentTeachingArtifact(p, a),
    )?.exemplar;
    const source = p.evidence?.sources.find(
      (s) => s.id === material?.sourceId && s.sha256 === material.sourceSha256,
    );
    if (!source || !material) throw Error("接受论文前需要本轮仍有效的范文、试写和同版复核。");
    const body = await readPinnedResearchFile(source);
    if (body.slice(material.start, material.end) !== material.excerpt)
      throw Error("范文所在原文已变化，需要重审。");
  }
  if (p.currentStage !== "writing") return {};
  if (role === "librarian" && input.kind === "stage-material" && input.exemplar !== undefined) {
    const exemplar = await locatedExemplar(p, role, object(input.exemplar));
    if (!sources.includes(exemplar.sourceId))
      throw Error("请在范文材料的sourceIds中列出实际来源。");
    return { exemplar };
  }
  if (role === "lead" && ["stage-draft", "stage-revision"].includes(String(input.kind))) {
    const trial = object(input.writingTrial);
    const material = p.artifacts.find(
      (a) => a.id === trial.exemplarId && a.exemplar && currentTeachingArtifact(p, a),
    );
    if (!material?.exemplar || !refs.includes(material.id))
      throw Error("请实读并引用资料员定位的当前范文记录。");
    const original = await locatedExemplar(p, role, material.exemplar);
    if (
      !sources.includes(original.sourceId) ||
      original.sourceSha256 !== material.exemplar.sourceSha256
    )
      throw Error("请按同一来源版本实读、引用范文原段。");
    const paragraph = field(trial.paragraph, "本题试写段");
    if (!String(input.content).includes(paragraph) || original.excerpt.includes(paragraph))
      throw Error("试写段须是本稿内用本题材料写出的连续文字。");
    return {
      writingTrial: {
        exemplarId: material.id,
        readId: original.readId,
        outline: field(trial.outline, "各段要回答的问题"),
        interpretation: field(trial.interpretation, "范文的疑问、证据和段落联系"),
        basis: field(trial.basis, "本题使用的具体依据"),
        paragraph,
      },
    };
  }
  if (role === "reviewer" && input.kind === "stage-verification" && input.verdict === "accept") {
    const draft = p.artifacts.find(
      (a) =>
        refs.includes(a.id) &&
        a.writingTrial &&
        currentTeachingArtifact(p, a) &&
        p.fusion?.tasks.some((t) => t.currentArtifactId === a.id),
    );
    const exemplar = p.artifacts.find((a) => a.id === draft?.writingTrial?.exemplarId)?.exemplar;
    if (!draft?.writingTrial || !exemplar) throw Error("试写核查须指向当前A稿及所学范文。");
    const original = await locatedExemplar(p, role, exemplar);
    const owner = researchM3Owner(p, role);
    if (
      !p.events.some(
        (e) =>
          e.type === "read" &&
          e.role === role &&
          e.artifactId === draft.id &&
          e.runId === owner.attempt.nativeRunId,
      )
    )
      throw Error("B须在本次复核中实读这一版试写段。");
    return {
      trialReview: {
        artifactId: draft.id,
        paragraphSha256: researchHash(draft.writingTrial.paragraph),
        readId: original.readId,
        assessment: field(input.assessment, "对本版试写依据和边界的独立核查"),
      },
    };
  }
  if (role === "mentor" && input.kind === "stage-review" && input.verdict === "accept") {
    const review = p.artifacts.find(
      (a) => refs.includes(a.id) && a.trialReview && currentTeachingArtifact(p, a),
    );
    const draft = p.artifacts.find(
      (a) => a.id === review?.trialReview?.artifactId && refs.includes(a.id),
    );
    if (
      !draft?.writingTrial ||
      !review?.trialReview ||
      researchHash(draft.writingTrial.paragraph) !== review.trialReview.paragraphSha256
    )
      throw Error("请对照B实读复核的同一版试写后裁定。");
    const exemplar = p.artifacts.find((a) => a.id === draft.writingTrial!.exemplarId)?.exemplar;
    if (!exemplar) throw Error("试写对应的范文定位缺失。");
    const original = await locatedExemplar(p, role, exemplar);
    if (original.sourceSha256 !== exemplar.sourceSha256) throw Error("范文原文已变版。");
  }
  return {};
}

export function validateWritingPractice(p: ResearchProject): void {
  for (const artifact of p.artifacts) {
    const example = artifact.exemplar;
    if (example) {
      const receipt = p.sourceReads?.find((r) => r.id === example.readId);
      if (
        artifact.role !== "librarian" ||
        artifact.stage !== "writing" ||
        !receipt ||
        receipt.sessionId !== p.members.find((m) => m.role === "librarian")?.ref.sessionId ||
        receipt.sourceId !== example.sourceId ||
        receipt.sourceSha256 !== example.sourceSha256 ||
        receipt.locatorId !== example.locatorId ||
        !Number.isSafeInteger(example.start) ||
        receipt.start > example.start ||
        receipt.end < example.end ||
        typeof example.excerpt !== "string" ||
        example.end - example.start !== example.excerpt.length ||
        !example.excerpt.length ||
        !["partial-text", "full-text"].includes(receipt.depth)
      )
        throw Error("范文定位与实际读取记录不一致。");
    }
    const trial = artifact.writingTrial;
    if (trial) {
      const source = p.artifacts.find(
        (a) => a.id === trial.exemplarId && a.revision === artifact.revision,
      )?.exemplar;
      const receipt = p.sourceReads?.find((r) => r.id === trial.readId);
      if (
        artifact.role !== "lead" ||
        !source ||
        !receipt ||
        receipt.sourceId !== source.sourceId ||
        receipt.sourceSha256 !== source.sourceSha256 ||
        receipt.start > source.start ||
        receipt.end < source.end ||
        receipt.sessionId !== p.members.find((m) => m.role === "lead")?.ref.sessionId ||
        !artifact.refs.includes(trial.exemplarId) ||
        !artifact.content.includes(field(trial.paragraph, "试写段"))
      )
        throw Error("试写缺少对应原文或稿件版本。");
    }
    const review = artifact.trialReview;
    if (review) {
      const draft = p.artifacts.find(
        (a) => a.id === review.artifactId && a.revision === artifact.revision,
      );
      const example = p.artifacts.find((a) => a.id === draft?.writingTrial?.exemplarId)?.exemplar;
      const receipt = p.sourceReads?.find((r) => r.id === review.readId);
      if (
        artifact.role !== "reviewer" ||
        !draft?.writingTrial ||
        !example ||
        !receipt ||
        receipt.sessionId !== p.members.find((m) => m.role === "reviewer")?.ref.sessionId ||
        receipt.sourceSha256 !== example.sourceSha256 ||
        receipt.sourceId !== example.sourceId ||
        receipt.start > example.start ||
        receipt.end < example.end ||
        !artifact.refs.includes(draft.id) ||
        researchHash(draft.writingTrial.paragraph) !== review.paragraphSha256
      )
        throw Error("试写核查意见与稿件版本不符。");
    }
  }
}
