import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import {
  decodeMaterialText,
  MAX_MATERIAL_BYTES,
  readDocxReviewBody,
  readMaterialBytes,
} from "./material-import";
import { reviewEducationManuscriptText, type ResearchManuscriptFinding } from "./manuscript-review";

type FigureCode =
  "figure-not-found" | "figure-file-missing" | "figure-link-unverified" | "figure-location-review";
type FileFinding = Omit<ResearchManuscriptFinding, "code"> & {
  code: ResearchManuscriptFinding["code"] | FigureCode;
};
type Section = { line: number; label: string };
type ImageRef = { line: number; url: string };
type ReviewBody = {
  lines: string[];
  headings: Set<number>;
  images: ImageRef[];
  wordGraphic?: ReturnType<typeof readDocxReviewBody>["graphic"];
};
type MarkdownNode = ReturnType<
  typeof import("mdast-util-from-markdown").fromMarkdown
>["children"][number];

function inDirectory(root: string, path: string) {
  const part = relative(root, path);
  return Boolean(part && part !== ".." && !part.startsWith(".." + sep) && !isAbsolute(part));
}

function networkPath(path: string) {
  return /^[/\\]{2}|^[a-z][a-z\d+.-]*:\/\//i.test(path);
}

function fileFormat(path: string) {
  switch (extname(path).toLowerCase()) {
    case ".md":
    case ".markdown":
      return "markdown" as const;
    case ".docx":
      return "docx" as const;
    default:
      throw Error("稿件仅支持 .md、.markdown 和 .docx 文件。");
  }
}

async function workspaceFile(workspace: string, file: string) {
  if (
    !isAbsolute(workspace) ||
    !file.trim() ||
    file.includes("\0") ||
    networkPath(file) ||
    networkPath(workspace)
  )
    throw Error("请指定当前会话工作区内的本地稿件。");
  const format = fileFormat(file);
  const root = await realpath(workspace).catch(() => {
    throw Error("当前会话工作区无法读取。");
  });
  // Accept both the session's displayed path and its canonical path (e.g. macOS /var).
  const displayed = resolve(workspace, file);
  const candidate = inDirectory(resolve(workspace), displayed)
    ? resolve(root, relative(resolve(workspace), displayed))
    : displayed;
  if (!inDirectory(root, candidate)) throw Error("稿件必须位于当前会话工作区内。");
  const target = await realpath(candidate).catch(() => {
    throw Error("工作区内未找到指定稿件。");
  });
  if (!inDirectory(root, target)) throw Error("稿件链接指向当前会话工作区之外。");
  if (fileFormat(target) !== format) throw Error("稿件链接与目标的格式不一致。");
  const info = await stat(target, { bigint: true }).catch(() => {
    throw Error("稿件已移动或无法读取。");
  });
  if (!info.isFile() || (await realpath(candidate).catch(() => "")) !== target)
    throw Error("稿件须为工作区内稳定的普通文件。");
  const bytes = await readMaterialBytes(target, {
    device: String(info.dev),
    inode: String(info.ino),
  });
  return { root, candidate, bytes, format };
}

function tableLines(lines: string[]) {
  const rows = new Set<number>();
  for (let i = 1; i < lines.length; i++) {
    const value = lines[i]!.trim();
    if (
      !value.includes("|") ||
      !lines[i - 1]!.includes("|") ||
      !value
        .replace(/^\||\|$/g, "")
        .split("|")
        .every((cell) => /^\s*:?-+:?\s*$/.test(cell))
    )
      continue;
    rows.add(i - 1);
    rows.add(i);
    while (i + 1 < lines.length && lines[i + 1]!.includes("|")) rows.add(++i);
  }
  return rows;
}

async function markdownBody(source: string): Promise<ReviewBody> {
  const { fromMarkdown } = await import("mdast-util-from-markdown");
  const nodes = fromMarkdown(source).children;
  const raw = source.split(/\r\n|\r|\n/);
  const lines = raw.map(() => "");
  const tables = tableLines(raw);
  const headings = new Set<number>();
  const images: ImageRef[] = [];
  const definitions = new Map<string, string>();
  const references: { line: number; identifier: string }[] = [];
  function visit(node: MarkdownNode, inLink = false) {
    const line = node.position?.start.line;
    if (!line || ["blockquote", "code", "inlineCode"].includes(node.type)) return;
    if (node.type === "definition") {
      if (!definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    } else if (node.type === "image") {
      images.push({ line, url: node.url });
    } else if (node.type === "imageReference") {
      references.push({ line, identifier: node.identifier });
    } else if (node.type === "html") {
      const html = node.value.replace(
        /<!--[\s\S]*?-->|<(pre|code|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
        (hidden) => hidden.replace(/[^\n]/g, " "),
      );
      let offset = 0;
      let tagLine = line;
      for (const tag of html.matchAll(/<(?:img|svg)\b[^>]*>/gi)) {
        const src = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag[0]);
        const url = src?.[1] ?? src?.[2] ?? src?.[3] ?? "";
        tagLine += html.slice(offset, tag.index).split("\n").length - 1;
        offset = tag.index;
        images.push({ line: tagLine, url: /^<svg\b/i.test(tag[0]) ? "data:image/svg" : url });
      }
    } else if (node.type === "text" && !inLink) {
      node.value.split(/\r\n|\r|\n/).forEach((part, index) => {
        const offset = line - 1 + index;
        if (!tables.has(offset) && offset < lines.length) lines[offset] += part;
      });
    } else if ("children" in node) {
      if (node.type === "heading") headings.add(line);
      for (const child of node.children)
        visit(child, inLink || node.type === "link" || node.type === "linkReference");
    }
  }
  for (const node of nodes) visit(node);
  for (const ref of references)
    images.push({ line: ref.line, url: definitions.get(ref.identifier) ?? "" });
  return { lines, headings, images };
}

async function readBody(bytes: Buffer, format: "docx" | "markdown"): Promise<ReviewBody> {
  if (format === "markdown") {
    if (/^(?:%PDF-|PK\x03\x04|GIF8[79]a)/.test(bytes.subarray(0, 6).toString("latin1")))
      throw Error("文件内容与 Markdown 扩展名不一致。");
    return markdownBody(decodeMaterialText(bytes));
  }
  const doc = readDocxReviewBody(bytes);
  const headings = new Set<number>();
  let fence = "";
  const lines = doc.paragraphs.map((paragraph, index) => {
    if (paragraph.heading) headings.add(index + 1);
    // Some plain Word exporters retain literal Markdown fences and quotations.
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(paragraph.text)?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence) && paragraph.text.trim() === delimiter) fence = "";
      return "";
    }
    return fence || /^\s*>/.test(paragraph.text) ? "" : paragraph.text;
  });
  for (const row of tableLines(lines)) lines[row] = "";
  return { lines, headings, images: [], wordGraphic: doc.graphic };
}

const diagramPhrases = [
  /如[上下左右题附]?图(?:\s*[\d一二三四五六七八九十A-Za-z.－-]+)?(?:\s*所示|[，,：:]|$)/i,
  /(?:根据|依据|对照|观察|结合|参照|利用|请看|阅读|参见|见)(?:[上下左右附题该此]图|图\s*[0-9一二三四五六七八九十]+)/,
  /图中(?=(?:的)?(?:[一二三四五六七八九十两甲乙丙丁\dA-Za-z]|所[示标画给]|给出|标出|电路|电阻|电流|导轨|线圈|导体|曲线|箭头|物体|装置|虚线|实线|磁场|小球))/,
  /[上下左右]图(?:中|所示|表示|给出|展示)/,
  /^\s*(?:[*_]{1,3}\s*)?图示(?:为|的是)?[^，,：:。！？；]{0,24}(?:俯视图|侧视图|正视图|示意图|电路图|实验装置)/,
];

function diagramCue(text: string) {
  // A cited publication and a quoted student response can each refer to a separate diagram.
  const prose = text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/g, " ");
  for (const clause of prose.split(/[。！？；\n]/)) {
    if (
      /原文|原刊|原书|教材|教科书|文献|外部|网页|网上|刊页|作者在|《[^》]*》|https?:\/\//i.test(
        clause,
      )
    )
      continue;
    for (const pattern of diagramPhrases) {
      const phrase = pattern.exec(clause)?.[0];
      if (phrase) return /[上下左右题附该此]图|图中|如图|图示|图/.exec(phrase)![0];
    }
  }
}

async function imageState(root: string, directory: string, url: string) {
  if (/^data:image\//i.test(url)) return "object";
  if (!url || url.startsWith("#") || networkPath(url) || /^[a-z][a-z\d+.-]*:/i.test(url))
    return "unverified";
  let path: string;
  try {
    const local = decodeURIComponent(url.split(/[?#]/, 1)[0]!);
    if (!local || local.includes("\0") || networkPath(local)) return "unverified";
    path = resolve(directory, local);
  } catch {
    return "unverified";
  }
  if (!inDirectory(root, path)) return "unverified";
  try {
    const actual = await realpath(path);
    if (!inDirectory(root, actual)) return "unverified";
    const info = await stat(actual);
    return info.isFile() && info.size > 0 ? "object" : "missing";
  } catch (error) {
    return ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")
      ? "missing"
      : "unverified";
  }
}

// These are fixed substrings of triggers. Never send an arbitrary title, quoted response or placeholder content.
const publicExcerpt =
  /(?:审阅|复核|审议|裁定)|调用(?:被拒(?:绝)?|失败|超时)|(?:已读(?:取)?|本轮读取)(?:了|的)?课程(?:知识)?块|(?:文献(?:实际)?读取范围|本轮(?:文献)?实际读取|实际读取字符范围)|请在此(?:填写|补写|插入)|此处(?:待填(?:写)?|待补(?:充)?|插入)|TODO|TBD/i;

async function reviewBytes(
  bytes: Buffer,
  format: "markdown" | "docx",
  fileContext?: { root: string; directory: string },
) {
  const body = await readBody(bytes, format).catch(() => {
    throw Error("稿件正文无法按此格式安全解析，请核对原件、编码与文件大小。");
  });
  const unit = format === "markdown" ? "行" : "段";
  let section: Section = { line: 0, label: "正文" };
  const sections = body.lines.map((text, i) => {
    if (
      body.headings.has(i + 1) ||
      /^(?:[一二三四五六七八九十]+、|\d+(?:\.\d+)+\s+)[^。！？；：]{1,60}$/.test(text.trim())
    )
      section = {
        line: i + 1,
        label: fileContext ? `第 ${i + 1} ${unit}起的小节` : text.trim().slice(0, 160) || "正文",
      };
    return section;
  });
  const findings: FileFinding[] = reviewEducationManuscriptText(body.lines.join("\n")).map(
    ({ code, line, excerpt, remedy }) => ({
      code,
      line,
      excerpt: publicExcerpt.exec(excerpt)?.[0] ?? "编辑标记",
      section: sections[line - 1]!.label,
      remedy,
    }),
  );
  function add(code: FigureCode, line: number, excerpt: string, remedy: string) {
    findings.push({ code, line, section: sections[line - 1]!.label, excerpt, remedy });
  }
  const imageSections = new Set<number>();
  const states = new Map<string, Awaited<ReturnType<typeof imageState>>>();
  const imageBudget = 200;
  let uncheckedAssets = false;
  for (const { line, url } of body.images) {
    if (!fileContext) continue;
    imageSections.add(sections[line - 1]!.line);
    if (!states.has(url)) {
      if (states.size >= imageBudget) {
        uncheckedAssets = true;
        continue;
      }
      states.set(url, await imageState(fileContext.root, fileContext.directory, url));
    }
    const state = states.get(url);
    if (state === "missing")
      add(
        "figure-file-missing",
        line,
        "图片引用",
        "该本地图片目标缺失、为空或并非普通文件。核对链接，并在交付目录中打开题图。",
      );
    if (state === "unverified")
      add(
        "figure-link-unverified",
        line,
        "图片引用",
        "该图片引用未从本工作区确认。请核对外链、引用范围及学生实际拿到的题图。",
      );
  }
  body.lines.forEach((text, index) => {
    const cue = diagramCue(text);
    if (!cue) return;
    const line = index + 1;
    if (body.wordGraphic === "linked")
      add(
        "figure-link-unverified",
        line,
        cue,
        "正文含链接绘图。请在离线副本中核对此题的图示和标注。",
      );
    else if (body.wordGraphic === "missing")
      add(
        "figure-file-missing",
        line,
        cue,
        "正文含绘图标记，但对应的图像关系、非空文件或绘图内容不完整。打开交付副本核对题图并重新嵌入。",
      );
    else if (body.wordGraphic === "none" || (format === "markdown" && !body.images.length))
      add(
        "figure-not-found",
        line,
        cue,
        "此处用图描述任务，正文未检出图像标记。请对照实际发给学生的题面，补入题图或改写为可独立作答的题干。",
      );
    else if (format === "markdown" && !imageSections.has(sections[index]!.line))
      add(
        "figure-location-review",
        line,
        cue,
        "图片出现在其他小节。请核对发给学生的题面是否包含可辨认的对应图和标注。",
      );
  });
  findings.sort((a, b) => a.line - b.line);
  const boundary = [
    format === "markdown"
      ? "按原稿物理行定位，核对 Markdown 图片标记、本地文件是否存在。"
      : "按正文顶层段落定位（含空段、不计表格），核对 Word 正文绘图标记及图片关系指向的包内文件。",
    ...(body.lines.some((line) => line.trim())
      ? []
      : ["此稿未提取到可供检查的正文文字，请打开原件核对。"]),
    "预检提示需要复查的位置。外链未访问，图文对应、学科准确性、样本与实施证据需由读者核对原件。",
    ...(uncheckedAssets ? [`本次仅查前 ${imageBudget} 个不同图片目标。`] : []),
  ].join("");
  return { findings, boundary };
}

/** For the fixed research group's own generated Word delivery, before accepting or writing it. */
export async function reviewEducationManuscriptDocxBytes(bytes: Buffer) {
  if (bytes.length > MAX_MATERIAL_BYTES) throw Error("Word 原件超过 40 MB 读取上限。");
  return reviewBytes(bytes, "docx");
}

/** Ordinary conversation callers receive only a bounded, privacy-preserving view of the saved file. */
export async function reviewEducationManuscriptFile(workspace: string, file: string) {
  const { root, candidate, format, bytes } = await workspaceFile(workspace, file);
  const result = await reviewBytes(bytes, format, { root, directory: dirname(candidate) });
  const maxFindings = 80;
  const omitted =
    result.findings.length > maxFindings
      ? `共发现 ${result.findings.length} 处，本次返回前 ${maxFindings} 处。`
      : "";
  return {
    file: relative(root, candidate),
    sha256: createHash("sha256").update(bytes).digest("hex"),
    format,
    findings: result.findings.slice(0, maxFindings),
    boundary: result.boundary + omitted,
  };
}
