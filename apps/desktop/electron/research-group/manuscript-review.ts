import type { ResearchProject } from "../../contracts/research-group";

const editorialChecks = [
  {
    code: "internal-review-record",
    pattern:
      /(?:已(?:实际)?读(?:取)?导师意见\s*[a-f\d]{8}-[a-f\d-]{27,}|按本次交接要求提交(?:完整)?\s*stage-(?:draft|revision))/i,
    remedy: "把本轮给研究成员的交接与编号留在课题记录。请提交读者可独立使用的正文。",
  },
  {
    code: "stage-decision",
    pattern:
      /(?:经(?:本轮|本阶段|阶段|内部)|由导师\s*Agent)(?:审阅|复核|审议|裁定)(?:后[，, ]*)?(?:决定|予以)?(?:接受|放行|通过)[^，,。；;！？\n]{0,24}?(?:范围|继续分析|继续写作|本轮|本阶段|当前稿|该稿|该方案|下一阶段)/i,
    remedy: "交代研究范围怎样变化、调整的理由及其对结论的影响。将团队放行记录移至研究溯源。",
  },
  {
    code: "tool-execution",
    pattern:
      /(?:相关|分析|工具)调用(?:被拒(?:绝)?|失败|超时)[、，,\s]+(?:(?:因而|因此|本轮|系统|故)\s*){0,2}未(?:生成|返回)(?:相应|可用)?(?:分析|计算)?结果/,
    remedy:
      "直接说明哪项分析未实施、原因是什么、哪些问题因此尚未回答。工具执行状态可保存在运行记录。",
  },
  {
    code: "course-read-receipt",
    pattern: /(?:已读(?:取)?|本轮读取)(?:了|的)?课程(?:知识)?块\s*[:：]?\s*EDU-[A-Z0-9-]+/i,
    remedy: "若课程方法影响了研究，写明采用了什么方法。已读知识块的内部编号留在资料记录。",
  },
  {
    code: "source-read-offsets",
    pattern:
      /(?:文献(?:实际)?读取范围|本轮(?:文献)?实际读取|实际读取字符范围)[^。！？\n]{0,100}?字符\s*\d[\d,]*\s*(?:[-–—~～]+|至|到)\s*\d[\d,]*/,
    remedy: "说明哪些来源、篇章或结果只得到部分核验，以及这限制了哪项判断。字符区间留在阅读记录。",
  },
  {
    code: "editorial-placeholder",
    pattern:
      /(?:【|\[)(?:请在此(?:填写|补写|插入)|此处(?:待填(?:写)?|待补(?:充)?|插入)|(?:TODO|TBD)\s*[:：])[^\]】\n]{0,100}(?:】|\])/i,
    remedy: "补入定稿内容，或删除尚无依据的段落并写明实际限制。",
  },
] as const;

export type ResearchManuscriptFinding = {
  code: (typeof editorialChecks)[number]["code"];
  section: string;
  line: number;
  excerpt: string;
  remedy: string;
};

/** Candidate authoring records in reader prose. Data collection and study design are judged separately. */
export function reviewEducationManuscriptText(text: string): ResearchManuscriptFinding[] {
  const issues: ResearchManuscriptFinding[] = [];
  let section = "正文";
  let fence = "";
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence) && line.trim() === delimiter) fence = "";
      continue;
    }
    if (fence || /^\s*>/.test(line)) continue;
    const heading =
      /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line) ??
      /^\s*((?:[一二三四五六七八九十]+、|\d+(?:\.\d+)+\s+)[^。！？；：]{1,60}|摘要|参考文献|可复现说明)\s*$/.exec(
        line,
      );
    if (heading) section = heading[1]!;
    // A verbatim response may itself be a research observation about AI writing or feedback.
    const prose = line.replace(/`[^`]*`|“[^”]*”|「[^」]*」|"[^"]*"/g, " ");
    for (const check of editorialChecks) {
      const match = check.pattern.exec(prose);
      if (match)
        issues.push({
          code: check.code,
          section,
          line: index + 1,
          excerpt: match[0],
          remedy: check.remedy,
        });
    }
  }
  return issues;
}

export function manuscriptReviewFindings(
  project: ResearchProject,
  stage: string | undefined,
  text: string,
) {
  if (
    !["writing", "audit"].includes(stage ?? "") ||
    (project.goal ?? "paper") !== "paper" ||
    project.scope === "proposal" ||
    project.entry === "task" ||
    project.entry === "manuscript"
  )
    return [];
  return reviewEducationManuscriptText(text);
}

export function assertReaderManuscriptReady(findings: ResearchManuscriptFinding[]) {
  if (!findings.length) return;
  const details = findings.map(
    (issue) => `《${issue.section}》第 ${issue.line} 行「${issue.excerpt}」：${issue.remedy}`,
  );
  throw new Error(
    `当前稿仍有面向作者的工作记录或编辑占位。请就下列位置提出修订，核对新稿后再接受。\n${details.join("\n")}`,
  );
}
