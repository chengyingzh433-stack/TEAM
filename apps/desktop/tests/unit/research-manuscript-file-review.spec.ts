import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, readdir, symlink, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  reviewEducationManuscriptDocxBytes,
  reviewEducationManuscriptFile,
} from "../../electron/research-group/manuscript-file-review";
import { MAX_MATERIAL_BYTES } from "../../electron/research-group/material-import";
import { researchOfficeFixture } from "../helpers/research-material-fixture";

function word(body: string) {
  return researchOfficeFixture({
    "word/document.xml": `<w:document xmlns:w="urn:word" xmlns:a="urn:drawing" xmlns:r="urn:rel" xmlns:v="urn:vml"><w:body>${body}</w:body></w:document>`,
  });
}
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

test("saved Markdown returns the original byte hash, cue lines and no sample prose", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  const text = [
    "# 张明同学 13812345678 的个案",
    "",
    "装置在水平面上，图中两条平行导轨沿左右方向延伸。",
    "[TBD: 学生张明私密原答]",
    "",
    "> 根据下图说明张明当时的作答。",
    "",
    "```md",
    "如图所示，![占位](错误.png)",
    "```",
    "",
    "用 `如图所示` 作为句法示例。",
    "",
    "| 示例 | 做法 |",
    "| --- | --- |",
    "| 如图所示 | 待议 |",
    "",
    "王老师引用教材原文，其装置如图所示。",
    "学生写道“根据下图作答”。",
    "[根据下图](https://example.invalid/教学例题)一项链接指向外部试题。",
  ].join("\r\n");
  const path = join(root, "plan.MARKDOWN");
  await writeFile(path, text);
  const result = await reviewEducationManuscriptFile(root, path);
  expect(result).toMatchObject({
    file: "plan.MARKDOWN",
    format: "markdown",
    sha256: createHash("sha256").update(text).digest("hex"),
  });
  expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
    ["figure-not-found", 3],
    ["editorial-placeholder", 4],
  ]);
  expect(result.findings[0]).toMatchObject({
    section: "第 1 行起的小节",
    excerpt: "图中",
    remedy: expect.stringContaining("实际发给学生"),
  });
  expect(JSON.stringify(result)).not.toMatch(/张明|13812345678|私密|两条平行导轨/);
  expect(await readdir(root)).toEqual(["plan.MARKDOWN"]);
});

test("actual images, reference definitions, cross-section pictures and missing targets stay distinct", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(join(root, "exercises"), { recursive: true });
  await writeFile(
    join(root, "拉杆 (1).svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H6"/></svg>',
  );
  const name = "exercises/题面.md";
  const text = [
    "# 甲题",
    "观察下图说明原因。",
    "![装置][fig]",
    "",
    "# 乙题",
    "图中两条导轨相互平行。",
    "",
    "# 丙题",
    '<img alt="学生私有文件名" src="missing.png#图">',
    "",
    "[fig]: <../拉杆 (1).svg>",
  ].join("\n");
  await writeFile(join(root, name), text);
  const result = await reviewEducationManuscriptFile(root, name);
  expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
    ["figure-location-review", 6],
    ["figure-file-missing", 9],
  ]);
  expect(result.boundary).toContain("学科准确性");
  expect(JSON.stringify(result)).not.toContain("学生私有文件名");
});

test("external and escaped assets are left for local verification without fetching or labeling them missing", async ({}, info) => {
  const root = info.outputPath("workspace");
  const elsewhere = info.outputPath("elsewhere");
  await mkdir(root);
  await mkdir(elsewhere);
  await writeFile(join(elsewhere, "private.png"), "outside");
  await symlink(elsewhere, join(root, "linked"), "dir");
  await writeFile(
    join(root, "net.md"),
    [
      "# 题干",
      "请观察下图。",
      "![](https://127.0.0.1:1/private.png)",
      "![](linked/private.png)",
      "![](../elsewhere/private.png)",
      "![](data:image/png;base64,YQ==)",
    ].join("\n"),
  );
  const result = await reviewEducationManuscriptFile(root, "net.md");
  expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
    ["figure-link-unverified", 3],
    ["figure-link-unverified", 4],
    ["figure-link-unverified", 5],
  ]);
  expect(JSON.stringify(result)).not.toContain("private");
});

test("Word counts body paragraphs including blanks, skips table prose and distinguishes embedded objects from external links", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  const body =
    '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>示例</w:t></w:r></w:p>' +
    "<w:p/><w:tbl><w:tr><w:tc>" +
    p("图中两条平行线表示学生的回答。") +
    "</w:tc></w:tr></w:tbl>" +
    p("图中两条平行导轨沿水平方向延伸。");
  const cases = [
    { file: "missing.docx", extra: "", expected: ["figure-not-found"] },
    {
      file: "drawing.docx",
      extra: "<w:p><w:r><w:pict><v:line/></w:pict></w:r></w:p>",
      expected: [],
    },
    {
      file: "external.docx",
      extra: '<w:p><w:r><w:drawing><a:blip r:link="rId01"/></w:drawing></w:r></w:p>',
      expected: ["figure-link-unverified"],
    },
  ];
  for (const { file, extra, expected } of cases) {
    const content = word(body + extra);
    await writeFile(join(root, file), content);
    const result = await reviewEducationManuscriptFile(root, file);
    expect(result).toMatchObject({
      file,
      format: "docx",
      sha256: createHash("sha256").update(content).digest("hex"),
    });
    expect(result.findings.map((f) => f.code)).toEqual(expected);
    if (expected.length)
      expect(result.findings[0]).toMatchObject({
        line: 3,
        section: "第 1 段起的小节",
        excerpt: "图中",
      });
    expect(result.boundary).toContain("顶层段落");
  }
});

test("only stable originals of the three supported formats may be read from the actual workspace", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  const outside = info.outputPath("outside.md");
  await writeFile(outside, "private");
  await symlink(outside, join(root, "linked.md"));
  await writeFile(join(root, "wrong.pdf"), "%PDF-1.4\n");
  await symlink(join(root, "wrong.pdf"), join(root, "wrong.md"));
  await writeFile(join(root, "masquerade.md"), "%PDF-1.4\n");
  await writeFile(join(root, "broken.docx"), "not a DOCX");
  await writeFile(join(root, "oversized.md"), "");
  await truncate(join(root, "oversized.md"), MAX_MATERIAL_BYTES + 1);
  await mkdir(join(root, "folder.md"));
  for (const file of [
    "../outside.md",
    outside,
    "linked.md",
    "wrong.pdf",
    "wrong.md",
    "draft.mdx",
    "masquerade.md",
    "broken.docx",
    "folder.md",
    "https://localhost/plan.md",
    "oversized.md",
  ])
    await expect(reviewEducationManuscriptFile(root, file)).rejects.toThrow();
});

test("the group can locate a late figure in its actual Word bytes even beyond the ordinary thread disclosure cap", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  const heading =
    '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>学生题本</w:t></w:r></w:p>';
  const source = Buffer.from(
    word(heading + p("[TODO: 合成记录]").repeat(81) + p("图中两条平行导轨沿左右方向延伸。")),
  );
  const internal = await reviewEducationManuscriptDocxBytes(source);
  expect(internal.findings).toHaveLength(82);
  expect(internal.findings.at(-1)).toMatchObject({
    code: "figure-not-found",
    section: "学生题本",
    line: 83,
  });
  await writeFile(join(root, "manuscript.docx"), source);
  const external = await reviewEducationManuscriptFile(root, "manuscript.docx");
  expect(external.findings).toHaveLength(80);
  expect(external.boundary).toContain("共发现 82 处");
  expect(JSON.stringify(external)).not.toContain("学生题本");
});

test("a direct apparatus caption in the student task remains diagnosable when a Word export loses its illustration", async () => {
  const noDrawing = Buffer.from(
    word(p("该文讨论图示教学。") + p("**A2　匀速拉杆。** 图示水平导轨的俯视图。左端按表连接。")),
  );
  const result = await reviewEducationManuscriptDocxBytes(noDrawing);
  expect(result.findings.map(({ code, line, excerpt }) => [code, line, excerpt])).toEqual([
    ["figure-not-found", 2, "图示"],
  ]);
});

test("a Word picture relationship must resolve inside the package while quote, code and table examples keep their paragraph positions", async () => {
  const graphic = '<w:p><w:r><w:drawing><a:blip r:embed="rId7"/></w:drawing></w:r></w:p>';
  const content = word(
    p("&gt; 学生原话：观察下图。") +
      '<w:p><w:pPr><w:pStyle w:val="SourceCode"/></w:pPr><w:r><w:t>如图所示</w:t></w:r></w:p>' +
      p("```") +
      p("观察下图。") +
      p("```") +
      p("| 例句 | 来源 |") +
      p("| --- | --- |") +
      p("| 观察下图 | 课例 |") +
      p("图中两条导轨沿水平方向延伸。") +
      graphic,
  );
  const missing = await reviewEducationManuscriptDocxBytes(Buffer.from(content));
  expect(missing.findings.map(({ code, line }) => [code, line])).toEqual([
    ["figure-file-missing", 9],
  ]);
  const parts = {
    "word/document.xml":
      '<w:document xmlns:w="urn:w" xmlns:a="urn:a" xmlns:r="urn:r"><w:body>' +
      p("图中两条导轨沿水平方向延伸。") +
      graphic +
      "</w:body></w:document>",
    "word/_rels/document.xml.rels":
      '<Relationships><Relationship Id="rId7" Target="media/figure.svg"/></Relationships>',
  };
  const broken = await reviewEducationManuscriptDocxBytes(
    Buffer.from(researchOfficeFixture(parts)),
  );
  expect(broken.findings[0]?.code).toBe("figure-file-missing");
  const embedded = await reviewEducationManuscriptDocxBytes(
    Buffer.from(
      researchOfficeFixture({
        ...parts,
        "word/media/figure.svg": '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0H6"/></svg>',
      }),
    ),
  );
  expect(embedded.findings).toEqual([]);
});
