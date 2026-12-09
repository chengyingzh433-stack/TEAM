import { ResearchCoordinator } from "../../electron/research-group/coordinator";
import { expect, test } from "@playwright/test";
import { mkdtemp, readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { XMLValidator } from "fast-xml-parser";
import { ResearchRepository, decodeResearchState } from "../../electron/research-group/repository";
import { readDocxReviewBody } from "../../electron/research-group/material-import";
import { createResearchDocx } from "../../electron/research-group/paper-docx";
import {
  RESEARCH_ROLES,
  decodeResearchAction,
  type ResearchProject,
  type ResearchArtifact,
} from "../../contracts/research-group";

async function fixture() {
  const workspace = await mkdtemp(join(tmpdir(), "lancer-m4-docx-"));
  const manuscript: ResearchArtifact = {
    id: randomUUID(),
    role: "lead",
    kind: "stage-draft",
    stage: "audit",
    revision: 1,
    round: 0,
    createdAt: "2026-11-14T00:00:00Z",
    refs: [],
    toolCallId: "draft",
    sourceIds: ["s1"],
    analysisIds: [],
    content:
      "# 中文标题\n样本数 42，不作因果推断。[SRC:s1]\n## 结果\n| 指标 | 数值 |\n| --- | --- |\n| 样本 | 42 |\n| 边界 | a & b < c |\n### 局限\n**原样强调**与链接 [出处](https://example.org)。",
  };
  const project: ResearchProject = {
    id: randomUUID(),
    root: { workspaceId: workspace, sessionId: "mentor" },
    workspacePath: workspace,
    objective: "文稿导出逻辑夹具",
    revision: 1,
    status: "completed",
    createdAt: manuscript.createdAt,
    updatedAt: manuscript.createdAt,
    knowledge: { directory: workspace, sha256: "test", version: "test", count: 0 },
    members: RESEARCH_ROLES.map((role) => ({
      role,
      ref: { workspaceId: workspace, sessionId: role },
      status: "idle",
    })),
    artifacts: [manuscript],
    packets: [],
    events: [],
  };
  return { workspace, manuscript, project, repository: new ResearchRepository(workspace) };
}
function unpack(bytes: Uint8Array) {
  const parts = unzipSync(bytes);
  for (const [name, value] of Object.entries(parts))
    if (name.endsWith(".xml") || name.endsWith(".rels"))
      expect(XMLValidator.validate(strFromU8(value)), name).toBe(true);
  return {
    document: strFromU8(parts["word/document.xml"]!),
    styles: strFromU8(parts["word/styles.xml"]!),
  };
}
test("DOCX persists editable headings, linked TOC, Chinese styles and exact numeric table from one snapshot", async () => {
  const s = await fixture();
  s.project.evidence = {
    directory: s.workspace,
    datasets: [],
    sources: [
      {
        id: "s1",
        authors: "张三",
        year: "2024",
        title: "观察研究",
        url: "https://example.org",
        file: join(s.workspace, "source.txt"),
        sha256: "a".repeat(64),
        kind: "paper",
        access: "provided-text",
      },
    ],
  };
  const original = structuredClone(s.manuscript);
  const pending = s.repository.writeFinalPaper(s.project, s.manuscript);
  s.project.revision = 2;
  s.manuscript.content = "# 另一版本\n样本数 900";
  const files = await pending;
  const bytes = await readFile(files.docx!);
  const { document, styles } = unpack(bytes);
  expect(document).toContain('w:anchor="section_1"');
  expect(document).toContain('w:pStyle w:val="Heading1"');
  expect(styles).toContain('w:eastAsia="宋体"');
  expect(document).toContain("<w:tbl>");
  expect(document).toContain("<w:tblHeader/>");
  expect(document).toContain(">42</w:t>");
  expect(document).toContain("a &amp; b &lt; c");
  expect(document).toContain("本轮接受稿");
  expect(document).toContain("（张三，2024）");
  const html = await readFile(files.html, "utf8");
  expect(html).toContain("（张三，2024）");
  expect(html).not.toContain("[SRC:s1]");
  expect(html).not.toContain(original.id);
  expect(await readFile(files.markdown, "utf8")).toBe(original.content + "\n");
  expect(document).toContain("观察研究");
  expect(document).not.toContain("另一版本");
  const provenance = JSON.parse(await readFile(files.provenance, "utf8")) as Record<
    string,
    unknown
  >;
  expect(provenance.docxSha256).toBe(createHash("sha256").update(bytes).digest("hex"));
  expect(provenance.manuscriptSha256).toBe(
    createHash("sha256").update(original.content).digest("hex"),
  );
  expect(await readFile(files.markdown, "utf8")).toBe(original.content + "\n");
});
test("review export marks missing sources and preserves acceptance state and all previous deliveries", async () => {
  const s = await fixture();
  s.project.status = "paused";
  const before = structuredClone(s.project);
  const files = await s.repository.writeFinalPaper(s.project, s.manuscript, "review");
  const xml = unpack(await readFile(files.docx!)).document;
  expect(xml).toContain("审阅稿 · 待核验");
  expect(xml).toContain("尚缺项");
  const body = xml.split("附录：来源与计算对应")[0]!;
  expect(body).not.toContain("[SRC:s1]");
  expect(xml).toContain("内部来源编号：s1");
  expect(s.project).toEqual(before);
  const again = await s.repository.writeFinalPaper(s.project, s.manuscript, "review");
  expect(again.docx).not.toBe(files.docx);
  expect(unpack(await readFile(files.docx!))).toEqual(unpack(await readFile(again.docx!)));
});

test("an accepted classroom sheet opens with the teacher's instructions and keeps empty recording rows", async () => {
  const { project, manuscript } = await fixture();
  project.teachingWorkflow = 1;
  project.goal = "tool";
  manuscript.stage = "design";
  manuscript.content =
    "# 话轮观察表\n\n每次记录两句相邻发言。\n\n|原话|回应|\n|---|---|\n|我同意|附和|\n| | |\n\n待教师试用。";
  const doc = unpack(createResearchDocx(project, manuscript, "accepted")).document;
  expect(doc).toMatch(/<w:body><w:p><w:pPr><w:pStyle w:val="Title"\/><\/w:pPr>.*?话轮观察表/);
  expect(doc).not.toContain("目录");
  expect(doc).not.toContain("本轮接受稿");
  expect(doc).not.toContain("附录：来源与计算对应");
  expect(doc.match(/<w:tr>/g)).toHaveLength(3);
  expect(doc).toContain("待教师试用。");
});

test("a fixed paper checks the delivered Word bytes before writing an accepted copy and keeps located findings on the review copy", async () => {
  const s = await fixture();
  s.project.scope = "paper";
  s.project.goal = "paper";
  const task = "**A2　匀速拉杆。** 图示水平导轨的俯视图。请说明杆受磁力的方向。";
  s.manuscript.content = "# 解释任务研究\n## 学生用题本\n" + task + "\n![拉杆图](缺少的拉杆图.png)";
  await expect(s.repository.writeFinalPaper(s.project, s.manuscript)).rejects.toThrow(
    /《学生用题本》正文第 \d+ 段.*可独立作答/s,
  );
  const deliveries = join(s.workspace, ".lancer", "research-groups", s.project.id);
  await expect(readdir(deliveries)).rejects.toMatchObject({ code: "ENOENT" });
  const files = await s.repository.writeFinalPaper(s.project, s.manuscript, "review");
  const word = readDocxReviewBody(await readFile(files.docx!));
  expect(word.graphic).toBe("none");
  const record = JSON.parse(await readFile(files.provenance, "utf8")) as {
    docxFigureReview: { findings: { line: number }[] };
    paperImageIssues: { line: number; reason: string }[];
  };
  expect(record.docxFigureReview.findings).toEqual([
    expect.objectContaining({
      code: "figure-not-found",
      section: "学生用题本",
      remedy: expect.stringContaining("可独立作答"),
    }),
  ]);
  expect(word.paragraphs[record.docxFigureReview.findings[0]!.line - 1]?.text).toBe(task);
  expect(record.paperImageIssues).toEqual([
    { line: 4, reason: expect.stringContaining("没有可读取的本地图片") },
  ]);
  expect(await readFile(files.markdown, "utf8")).toContain("![拉杆图](缺少的拉杆图.png)");

  const revised: ResearchArtifact = {
    ...s.manuscript,
    id: randomUUID(),
    kind: "stage-revision",
    refs: [s.manuscript.id],
    content:
      "# 解释任务研究\n## 学生用题本\n两条水平平行导轨左端接电阻，右侧导电杆向右滑动。磁场垂直纸面向里，回路闭合。请说明杆受磁力的方向。\n## 资料来源\n外部文献图1比较了两类解释。另附延伸阅读链接 https://example.org/illustration 。",
  };
  s.project.artifacts.push(revised);
  const accepted = await s.repository.writeFinalPaper(s.project, revised);
  const final = JSON.parse(await readFile(accepted.provenance, "utf8")) as typeof record;
  expect(final.docxFigureReview.findings).toEqual([]);
  expect(await readdir(deliveries)).toHaveLength(2);
});

test("both exercise forms receive the same verified local diagram in Word and the copied Markdown bundle", async () => {
  const s = await fixture();
  const sourceDir = join(s.workspace, "本地研究稿");
  const relativePath = "附图/拉杆 图.png";
  await mkdir(join(sourceDir, "附图"), { recursive: true });
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAA+gAAADIAQAAAABTnPbiAAAAiElEQVR42u3boREAIAwEwdB/s7hI0LgYCGKvgZ0v4GN1FnQ6nU6n0+l0Op1Op9PpJX3G08ap57V9WdhOp9PpdDqdTqfT6XQ6nU6n0+l0Op1Op9PpdDqdTqfT6XQ6nU6n0+l0Op1Op9PpdDqdTqfT6XT6D3rv978nOp1Op9PpdDqdTqfT6fSf9Q2d6Garz15gjAAAAABJRU5ErkJggg==",
    "base64",
  );
  await writeFile(join(sourceDir, relativePath), png);
  const sourceFile = join(sourceDir, "拉杆任务.markdown");
  const source = [
    "# 科学解释任务",
    "## A卷独立作答",
    "图示水平导轨的俯视图。请给出杆受磁力方向。",
    '![A卷的a、b端与速度方向](<附图/拉杆 图.png> "拉杆俯视图 & 说明")',
    "",
    "## B卷独立作答",
    "根据下图说明电流方向。",
    "![B卷的a、b端与速度方向][共用装置]",
    "",
    "[共用装置]: <附图/拉杆 图.png>",
  ].join("\n");
  s.manuscript.content = source;
  await writeFile(sourceFile, source);
  s.project.evidence = {
    directory: sourceDir,
    datasets: [],
    sources: [
      {
        id: "s1",
        kind: "manuscript",
        title: "拉杆任务",
        authors: "任课组",
        year: "2026",
        url: "",
        access: "provided-text",
        file: sourceFile,
        sha256: createHash("sha256").update(source).digest("hex"),
      },
    ],
  };
  const files = await s.repository.writeFinalPaper(s.project, s.manuscript);
  const output = await readFile(files.docx!);
  const packed = unzipSync(output);
  const { document } = unpack(output);
  expect(document.match(/<wp:inline>/g)).toHaveLength(2);
  expect(document.match(/r:embed="image1"/g)).toHaveLength(2);
  expect(document).toContain('descr="A卷的a、b端与速度方向"');
  expect(document).toContain('descr="B卷的a、b端与速度方向"');
  expect(document).toContain("拉杆俯视图 &amp; 说明");
  expect(document).not.toContain("![");
  expect(document).not.toContain("[共用装置]:");
  expect(document).toContain('<wp:extent cx="5731510" cy="1146302"/>');
  expect(strFromU8(packed["word/_rels/document.xml.rels"]!)).toContain('Target="media/image1.png"');
  expect(strFromU8(packed["[Content_Types].xml"]!)).toContain('ContentType="image/png"');
  expect(Object.keys(packed).filter((name) => name.startsWith("word/media/"))).toEqual([
    "word/media/image1.png",
  ]);
  expect(Buffer.from(packed["word/media/image1.png"]!)).toEqual(png);
  expect(readDocxReviewBody(output).graphic).toBe("object");
  expect(await readFile(join(dirname(files.markdown), relativePath))).toEqual(png);
  expect(await readFile(files.markdown, "utf8")).toBe(source + "\n");
  const provenance = JSON.parse(await readFile(files.provenance, "utf8")) as {
    paperImages: { path: string; sha256: string }[];
    paperImageIssues: unknown[];
    docxFigureReview: { findings: unknown[] };
  };
  expect(provenance.paperImages).toEqual([
    { path: relativePath, sha256: createHash("sha256").update(png).digest("hex") },
  ]);
  expect(provenance.paperImageIssues).toEqual([]);
  expect(provenance.docxFigureReview.findings).toEqual([]);
});
test("storage failure rejects without replacing obstructing bytes and permits a later fresh attempt", async () => {
  const s = await fixture();
  await mkdir(join(s.workspace, ".lancer"));
  const obstruction = join(s.workspace, ".lancer", "research-groups");
  await writeFile(obstruction, "retained failure evidence");
  await expect(s.repository.writeFinalPaper(s.project, s.manuscript)).rejects.toThrow();
  expect(await readFile(obstruction, "utf8")).toBe("retained failure evidence");
  expect(s.project.finalPaper).toBeUndefined();
  // Retain the failed location; use a different actual destination for recovery.
  s.project.workspacePath = await mkdtemp(join(tmpdir(), "lancer-m4-recovery-"));
  const files = await s.repository.writeFinalPaper(s.project, s.manuscript);
  expect(unpack(await readFile(files.docx!)).document).toContain("中文标题");
  expect(
    await readdir(join(s.project.workspacePath, ".lancer", "research-groups", s.project.id)),
  ).toHaveLength(1);
});
test("delivery decoder retains old exports and rejects corrupt new DOCX paths; review action is narrow", async () => {
  const s = await fixture();
  s.project.finalPaper = { markdown: "/old.md", html: "/old.html", provenance: "/old.json" };
  const state = { version: 1, config: { knowledgeDir: "" }, projects: [s.project] };
  expect(decodeResearchState(state).projects[0]!.finalPaper).toEqual(s.project.finalPaper);
  expect(() =>
    decodeResearchState({
      ...state,
      projects: [{ ...s.project, finalPaper: { ...s.project.finalPaper, docx: 42 } }],
    }),
  ).toThrow("交付记录");
  expect(
    decodeResearchAction({
      kind: "export-review",
      target: s.project.root,
      input: { manuscriptId: "draft-1" },
    }).kind,
  ).toBe("export-review");
  expect(() =>
    decodeResearchAction({
      kind: "export-review",
      target: s.project.root,
      input: { manuscriptId: "draft-1", path: "/tmp/elsewhere" },
    }),
  ).toThrow();
});

test("review delivery persists through coordinator reload without accepting or dispatching work", async () => {
  const s = await fixture();
  s.project.status = "paused";
  await s.repository.save({ version: 1, config: { knowledgeDir: "" }, projects: [s.project] });
  const host = {
    createMember: async () => {
      throw new Error("no member creation during export");
    },
    deliver: async () => {
      throw new Error("no model dispatch during export");
    },
    cancel: async () => {},
    changed: () => {},
  };
  const coordinator = new ResearchCoordinator(s.repository, host);
  await coordinator.load();
  await coordinator.exportReview(s.project.root, s.manuscript.id);
  await expect(coordinator.exportReview(s.project.root, "unrelated-manuscript")).rejects.toThrow(
    "实际主稿",
  );
  const reloaded = new ResearchCoordinator(s.repository, host);
  await reloaded.load();
  const project = reloaded.snapshot().projects[0]!;
  expect(project.status).toBe("paused");
  expect(project.finalPaper).toBeUndefined();
  expect(project.artifacts).toEqual(s.project.artifacts);
  expect(project.reviewPapers).toHaveLength(1);
  expect(unpack(await readFile(project.reviewPapers![0]!.files.docx!)).document).toContain(
    "审阅稿 · 待核验",
  );
});
