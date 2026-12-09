import { createHash, randomUUID } from "node:crypto";
import { mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join } from "node:path";
import type { ComposerAttachment } from "../../contracts/desktop-state";
import type { ResearchAttachmentRef } from "../../contracts/research-group";
import { parseMaterialContents, readMaterialBytes } from "./material-import";

export async function registerChatAttachments(
  attachments: readonly ComposerAttachment[],
  imageDir: string,
  memberSessionId?: string,
): Promise<ResearchAttachmentRef[]> {
  return Promise.all(
    attachments.map(async (attachment) => {
      let path = attachment.fsPath;
      if (!path && attachment.kind === "image") {
        // Clipboard pixels have no Finder path. Keep one local file for identical pastes.
        const bytes = Buffer.from(attachment.data, "base64");
        const suffix = attachment.mimeType.split("/")[1];
        if (!suffix || !/^[a-z0-9]+$/i.test(suffix)) throw Error("无效图片格式。");
        await mkdir(imageDir, { recursive: true, mode: 0o700 });
        path = join(imageDir, createHash("sha256").update(bytes).digest("hex") + "." + suffix);
        try {
          await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        }
      }
      if (!path || !isAbsolute(path)) throw Error("未取得本地文件地址，请重新选择文件。");
      try {
        const canonical = await realpath(path);
        const info = await stat(canonical, { bigint: true });
        if (!info.isFile()) throw Error();
        return {
          id: randomUUID(),
          name: attachment.name || basename(path),
          path: canonical,
          device: String(info.dev),
          inode: String(info.ino),
          memberSessionId,
        };
      } catch {
        throw Error("附件不存在或无法访问，请重新选择：" + attachment.name);
      }
    }),
  );
}

export function describeChatAttachments(text: string, refs: readonly ResearchAttachmentRef[]) {
  if (!refs.length) return text;
  const list = refs
    .map(({ id, name, path }) => JSON.stringify({ attachmentId: id, name, path }))
    .join("\n");
  return [
    text.trim(),
    "用户发送的本地附件地址。按任务需要使用 research_group 的 attachment-read 和 attachmentId，可用 offset 分段续读；登记附件不等于采用为研究证据。",
    list,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function readChatAttachment(ref: ResearchAttachmentRef, offset: unknown) {
  const start = offset ?? 0;
  if (typeof start !== "number" || !Number.isSafeInteger(start) || start < 0)
    throw Error("附件读取位置无效。");
  const bytes = await readMaterialBytes(ref.path, ref);
  const extension = (extname(ref.name) || extname(ref.path)).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(extension)) {
    if (start !== 0) throw Error("图片无需分段读取。");
    const { nativeImage } = await import("electron");
    let image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) throw Error("此图片无法预览。");
    const size = image.getSize();
    if (Math.max(size.width, size.height) > 1280)
      image = image.resize(size.width >= size.height ? { width: 1280 } : { height: 1280 });
    return {
      result: { name: ref.name },
      media: { type: "image", mimeType: "image/png", data: image.toPNG().toString("base64") },
    };
  }
  const parsed = await parseMaterialContents(bytes, extension, { file: ref.path }, ref.name);
  if (parsed.error || !parsed.locations.some((l) => l.text.trim()))
    throw Error(parsed.error || "此文件没有可提取的正文，请提供可读文本或 OCR 版本。");
  const body = parsed.locations.map((l) => l.locator + " " + l.text).join("\n");
  if (start >= body.length) throw Error("读取位置超过附件正文范围。");
  const end = Math.min(start + 6000, body.length);
  return {
    name: ref.name,
    text: body.slice(start, end),
    offset: start,
    nextOffset: end < body.length ? end : null,
    warnings: parsed.warnings.slice(0, 3).map((w) => w.slice(0, 240)),
  };
}
