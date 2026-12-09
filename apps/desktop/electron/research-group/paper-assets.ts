import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { crc32 } from "node:zlib";
import { readMaterialBytes } from "./material-import";

export type ResearchPaperAsset = {
  line: number;
  source: string;
  alt: string;
  title?: string;
  definition?: { startLine: number; endLine: number };
  relativePath: string;
  bytes: Buffer;
  width: number;
  height: number;
  format: "png" | "jpeg";
};

type PaperAssetIssue = { line: number; reason: string };
type ImageSource = Pick<ResearchPaperAsset, "line" | "source" | "alt" | "title" | "definition"> & {
  url: string;
};
type ImageFile = Pick<ResearchPaperAsset, "bytes" | "format" | "width" | "height">;
type PaperAssets = { assets: ResearchPaperAsset[]; issues: PaperAssetIssue[] };
type MarkdownNode = ReturnType<
  typeof import("mdast-util-from-markdown").fromMarkdown
>["children"][number];

const MAX_IMAGE_BYTES = 8_000_000;
const MAX_PACKAGE_IMAGE_BYTES = 24_000_000;
const MAX_PLACEMENTS = 128;
const MAX_PIXELS = 32_000_000;
const MAX_DIMENSION = 16_384;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** For a decoded path inside a portable delivery, never a URL or an arbitrary local path. */
export function isPortablePaperImagePath(path: string): boolean {
  if (
    typeof path !== "string" ||
    !path ||
    path !== path.normalize("NFC") ||
    Buffer.byteLength(path) > 768 ||
    !/\.(?:png|jpe?g)$/i.test(path) ||
    /[%][\da-f]{2}/i.test(path)
  )
    return false;
  return path
    .split("/")
    .every(
      (part) =>
        part.length > 0 &&
        !part.startsWith(".") &&
        !/[. ]$/.test(part) &&
        Buffer.byteLength(part) <= 255 &&
        !/[<>:"\\|?*\u0000-\u001f\u007f]/.test(part) &&
        !/[\uD800-\uDFFF]/u.test(part) &&
        !/^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i.test(
          part,
        ),
    );
}

function packagePath(url: string) {
  const raw = url.split(/[?#]/, 1)[0]!;
  if (/[/\\]{2}|^(?:[a-z][a-z\d+.-]*:|[/\\])|%(?:2f|5c)/i.test(raw)) return;
  try {
    const decoded = decodeURIComponent(raw).replace(/^(?:\.\/)+/, "");
    if (isPortablePaperImagePath(decoded)) return decoded;
  } catch {
    /* A malformed escaped URL cannot be copied faithfully. */
  }
}

async function imageSources(markdown: string, issues: PaperAssetIssue[]): Promise<ImageSource[]> {
  // Avoid building an AST for plain text or an unbounded data URI.
  if (!markdown.includes("![")) return [];
  if (Buffer.byteLength(markdown) > 2_000_000) {
    issues.push({ line: 1, reason: "含图片标记的稿件超过 2 MB 本地打包上限。" });
    return [];
  }
  const { fromMarkdown } = await import("mdast-util-from-markdown");
  const nodes = fromMarkdown(markdown).children;
  const lines = markdown.split(/\r\n|\r|\n/);
  const definitions = new Map<string, Extract<MarkdownNode, { type: "definition" }>>();
  const textLinkReferences = new Set<string>();
  const pending = [...nodes].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node);
    if (node.type === "linkReference") textLinkReferences.add(node.identifier);
    if ("children" in node) {
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]!);
    }
  }
  const sources: ImageSource[] = [];
  let placements = 0;
  function withinLimit(line: number) {
    if (++placements <= MAX_PLACEMENTS) return true;
    issues.push({
      line,
      reason: `单稿最多打包 ${MAX_PLACEMENTS} 处独立图片，请分卷或精简重复图片。`,
    });
    return false;
  }
  for (const block of nodes) {
    if (block.type !== "paragraph") continue;
    for (const image of block.children) {
      const pos = image.position;
      if (!pos) continue;
      // CommonMark leaves an undefined reference as literal text, so it has no image node.
      if (image.type === "text" && image.value.includes("![")) {
        for (let line = pos.start.line; line <= pos.end.line; line++) {
          const raw = lines[line - 1]!;
          const prefix = /^ {0,3}!\[(?:\\.|[^\]\\])*\]\[(?:\\.|[^\]\\])*\]\s*$/.exec(raw);
          if (!prefix) continue;
          const column = raw.indexOf("!") + 1;
          if (
            (line === pos.start.line && column < pos.start.column) ||
            (line === pos.end.line && column >= pos.end.column)
          )
            continue;
          if (!withinLimit(line)) return sources;
          issues.push({ line, reason: "该图片引用没有可解析的定义，请补入本稿的相对图片路径。" });
        }
      }
      if (
        (image.type !== "image" && image.type !== "imageReference") ||
        pos.start.line !== pos.end.line
      )
        continue;
      const line = pos.start.line,
        source = lines[line - 1]!;
      if (source.slice(0, pos.start.column - 1).trim() || source.slice(pos.end.column - 1).trim())
        continue;
      if (!withinLimit(line)) return sources;
      const target = image.type === "image" ? image : definitions.get(image.identifier);
      if (
        !target ||
        source.length > 4096 ||
        target.url.length > 3072 ||
        (target.title?.length ?? 0) > 4096
      ) {
        issues.push({ line, reason: "图片引用过长或缺少引用定义，请使用可核对的本地相对路径。" });
        continue;
      }
      const def =
        image.type === "imageReference" && !textLinkReferences.has(image.identifier)
          ? target.position
          : undefined;
      sources.push({
        line,
        source,
        alt: image.alt ?? "",
        ...(target.title ? { title: target.title } : {}),
        ...(def ? { definition: { startLine: def.start.line, endLine: def.end.line } } : {}),
        url: target.url,
      });
    }
  }
  return sources;
}

function inside(root: string, target: string) {
  const part = relative(root, target);
  return part !== ".." && !part.startsWith(".." + sep) && !isAbsolute(part);
}

async function sourceFolder(workspace: string, directory: string | undefined) {
  const remote = /^[/\\]{2}|^[a-z][a-z\d+.-]*:\/\//i;
  if (!isAbsolute(workspace) || remote.test(workspace) || (directory && remote.test(directory)))
    throw Error("请指定当前会话工作区内的本地稿件目录。");
  const root = await realpath(workspace);
  const shown = resolve(workspace, directory ?? ".");
  const candidate = inside(resolve(workspace), shown)
    ? resolve(root, relative(resolve(workspace), shown))
    : shown;
  if (!inside(root, candidate)) throw Error("稿件目录越界。");
  const base = await realpath(candidate);
  if (!inside(root, base) || !(await stat(base)).isDirectory())
    throw Error("稿件目录越界或不存在。");
  return { root, base };
}

function pngSize(bytes: Buffer) {
  if (
    bytes.length < 57 ||
    !bytes.subarray(0, 8).equals(pngSignature) ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString("latin1", 12, 16) !== "IHDR"
  )
    return;
  const depths: Record<number, number[]> = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
  };
  if (
    !depths[bytes[25]!]?.includes(bytes[24]!) ||
    bytes[26] !== 0 ||
    bytes[27] !== 0 ||
    bytes[28]! > 1
  )
    return;
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  let hasData = false;
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(pos),
      end = pos + 8 + length;
    if (end + 4 > bytes.length || crc32(bytes.subarray(pos + 4, end)) !== bytes.readUInt32BE(end))
      return;
    const tag = bytes.toString("latin1", pos + 4, pos + 8);
    if (tag === "IDAT" && length > 0) hasData = true;
    if (tag === "IEND")
      return hasData && length === 0 && end + 4 === bytes.length ? { width, height } : undefined;
    pos = end + 4;
  }
}

function jpegSize(bytes: Buffer) {
  if (
    bytes.length < 12 ||
    bytes.readUInt16BE(0) !== 0xffd8 ||
    bytes.readUInt16BE(bytes.length - 2) !== 0xffd9
  )
    return;
  let dimensions: { width: number; height: number } | undefined;
  let pos = 2;
  while (pos < bytes.length - 2 && bytes[pos] === 0xff) {
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    const marker = bytes[pos++]!;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > bytes.length - 2) return;
    const length = bytes.readUInt16BE(pos);
    if (length < 2 || pos + length > bytes.length - 2) return;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 11 || length !== 8 + 3 * bytes[pos + 7]!) return;
      dimensions = { width: bytes.readUInt16BE(pos + 5), height: bytes.readUInt16BE(pos + 3) };
    } else if (marker === 0xda) {
      return length >= 8 && length === 6 + 2 * bytes[pos + 2]! && pos + length < bytes.length - 2
        ? dimensions
        : undefined;
    }
    pos += length;
  }
}

async function imageFile(
  root: string,
  base: string,
  name: string,
  remaining: number,
): Promise<ImageFile> {
  const candidate = resolve(base, ...name.split("/"));
  const target = await realpath(candidate);
  if (!inside(root, target)) throw Error("图片链接指向本工作区之外。");
  const info = await stat(target, { bigint: true });
  if (!info.isFile() || (await realpath(candidate)) !== target)
    throw Error("图片不是稳定的普通文件。");
  const limit = Math.min(MAX_IMAGE_BYTES, remaining);
  const sizeError = "单图超过 8 MB 或随稿图片总量超过 24 MB。";
  if (info.size > BigInt(limit)) throw Error(sizeError);
  const bytes = await readMaterialBytes(target, {
    device: String(info.dev),
    inode: String(info.ino),
  });
  if (bytes.length > limit) throw Error(sizeError);
  const format = extname(name).toLowerCase() === ".png" ? "png" : "jpeg";
  const dimensions = format === "png" ? pngSize(bytes) : jpegSize(bytes);
  if (!dimensions) throw Error("图片的实际格式、文件结构或完整性与 PNG/JPEG 引用不符。");
  const { width, height } = dimensions;
  if (
    !width ||
    !height ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width * height > MAX_PIXELS
  )
    throw Error("图片像素尺寸无效或过大，单边最多 16384 像素，总计最多 3200 万像素。");
  return { bytes, format, width, height };
}

/** Each placement retains its original Markdown line, and repeated paths share the same byte snapshot. */
export async function collectResearchPaperAssets(
  workspace: string,
  markdown: string,
  sourceDirectory?: string,
): Promise<PaperAssets> {
  const assets: ResearchPaperAsset[] = [],
    issues: PaperAssetIssue[] = [];
  const sources = await imageSources(markdown, issues).catch(() => {
    issues.push({ line: 1, reason: "稿件中的图片标记无法安全解析，请核对 Markdown 原稿。" });
    return [];
  });
  if (!sources.length) return { assets, issues };
  const folder = await sourceFolder(workspace, sourceDirectory).catch(() => undefined);
  const cache = new Map<string, ImageFile | string>();
  const portableNames = new Map<string, string>();
  let total = 0;
  for (const { url, ...placement } of sources) {
    const name = packagePath(url);
    if (!name || !folder) {
      issues.push({
        line: placement.line,
        reason: name
          ? "稿件目录不在可读的本地工作区内。"
          : "请使用可随稿复制的工作区相对 PNG/JPEG 图片路径。",
      });
      continue;
    }
    const folded = name.toLowerCase();
    const collision = [...portableNames].some(
      ([other, existing]) =>
        (folded === other && existing !== name) ||
        folded.startsWith(other + "/") ||
        other.startsWith(folded + "/"),
    );
    if (collision) {
      issues.push({
        line: placement.line,
        reason: "图片目标存在大小写或文件与父目录冲突，不能在各系统上完整复制。",
      });
      continue;
    }
    let cached = cache.get(name);
    if (!cached) {
      try {
        cached = await imageFile(folder.root, folder.base, name, MAX_PACKAGE_IMAGE_BYTES - total);
        total += cached.bytes.length;
      } catch (error) {
        cached =
          error instanceof Error && !("code" in error)
            ? error.message
            : "稿件所在目录中没有可读取的本地图片。";
      }
      cache.set(name, cached);
    }
    if (typeof cached === "string") issues.push({ line: placement.line, reason: cached });
    else {
      portableNames.set(folded, name);
      assets.push({ ...placement, relativePath: name, ...cached });
    }
  }
  issues.sort((a, b) => a.line - b.line);
  return { assets, issues };
}
