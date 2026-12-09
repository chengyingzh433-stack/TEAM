import { expect, test } from "@playwright/test";
import { link, mkdir, readFile, readdir, symlink, truncate, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { crc32 } from "node:zlib";
import {
  collectResearchPaperAssets,
  isPortablePaperImagePath,
} from "../../electron/research-group/paper-assets";

// The same 3×2 solid image encoded as PNG and JPEG, with no user material or external fixture.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGMQ0QiAIAY4CwAffANJ8lmxEwAAAABJRU5ErkJggg==",
  "base64",
);
const jpeg = Buffer.from(
  "/9j/wAARCAACAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9sAQwACAgICAgIDAgIDBQMDAwUGBQUFBQYIBgYGBgYICggICAgICAoKCgoKCgoKDAwMDAwMDg4ODg4PDw8PDw8PDw8P/9sAQwECAgIEBAQHBAQHEAsJCxAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ/90ABAAB/9oADAMBAAIRAxEAPwD8m6KKK/XD4s//2Q==",
  "base64",
);

test("independent local images retain source rows, titles and their byte-identical portable delivery", async ({}, info) => {
  const root = info.outputPath("workspace"),
    source = join(root, "方案"),
    figures = join(source, "配图");
  await mkdir(figures, { recursive: true });
  await writeFile(join(figures, "拉杆 (1).PNG"), png);
  await writeFile(join(figures, "侧视.JPEG"), jpeg);
  const markdown = [
    "# A卷",
    "",
    '![A卷的拉杆](<./配图/拉杆 (1).PNG> "图1")',
    "",
    "# B卷",
    "",
    "![B卷][rod]",
    "![侧视](配图/侧视.JPEG)",
    "",
    '[rod]: 配图/拉杆%20%281%29.PNG "同一装置"',
  ].join("\r\n");
  const result = await collectResearchPaperAssets(root, markdown, "方案");
  expect(result.issues).toEqual([]);
  expect(
    result.assets.map(({ line, alt, title, format, width, height }) => [
      line,
      alt,
      title,
      format,
      width,
      height,
    ]),
  ).toEqual([
    [3, "A卷的拉杆", "图1", "png", 3, 2],
    [7, "B卷", "同一装置", "png", 3, 2],
    [8, "侧视", undefined, "jpeg", 3, 2],
  ]);
  expect(result.assets.map((asset) => asset.source)).toEqual(
    [3, 7, 8].map((line) => markdown.split("\r\n")[line - 1]),
  );
  expect(result.assets[0]!.relativePath).toBe("配图/拉杆 (1).PNG");
  expect(result.assets[1]!.definition).toEqual({ startLine: 10, endLine: 10 });
  const shared = await collectResearchPaperAssets(
    root,
    markdown + "\n\n普通链接 [另一用途][rod]。",
    "方案",
  );
  expect(shared.assets[1]!.definition).toBeUndefined();
  expect(result.assets[0]!.bytes).toBe(result.assets[1]!.bytes);
  expect(result.assets[0]!.bytes).toEqual(png);
  expect(result.assets[2]!.bytes).toEqual(jpeg);
  const delivery = info.outputPath("交付");
  await mkdir(delivery);
  await writeFile(join(delivery, "paper.md"), markdown);
  for (const image of result.assets) {
    const file = join(delivery, image.relativePath);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, image.bytes);
  }
  expect(await readFile(join(delivery, "./配图/拉杆 (1).PNG"))).toEqual(png);
  expect(await readFile(join(delivery, decodeURIComponent("配图/拉杆%20%281%29.PNG")))).toEqual(
    png,
  );
  expect(await readFile(join(delivery, "配图/侧视.JPEG"))).toEqual(jpeg);
  expect(await readdir(source)).toEqual(["配图"]);
  expect((await collectResearchPaperAssets(root, markdown)).assets).toEqual([]);
});

test("references do not fetch remote data, search other folders, traverse parents, or follow an escaping symlink", async ({}, info) => {
  const root = info.outputPath("workspace"),
    outside = info.outputPath("outside");
  await mkdir(root);
  await mkdir(outside);
  await writeFile(join(outside, "private.png"), png);
  await symlink(outside, join(root, "escape"), "dir");
  await mkdir(join(root, "elsewhere"));
  await writeFile(join(root, "elsewhere", "unplaced.png"), png);
  const paths = [
    "https://127.0.0.1:1/remote.png",
    "data:image/png;base64,AA",
    "file:///tmp/private.png",
    "//host/figure.jpg",
    "/etc/test.png",
    "../outside/private.png",
    "%2e%2e/outside/private.png",
    "escape/private.png",
    "unplaced.png",
    "a%2Fprivate.png",
    "图.svg",
  ];
  const source = paths.map((path) => `![图](${path})`).join("\n");
  const result = await collectResearchPaperAssets(root, source);
  expect(result.assets).toEqual([]);
  expect(result.issues.map((issue) => issue.line)).toEqual(paths.map((_, index) => index + 1));
  expect(result.issues[7]!.reason).toContain("工作区之外");
  expect(JSON.stringify(result)).not.toContain(outside);
  expect((await collectResearchPaperAssets(root, "![图](private.png)", outside)).assets).toEqual(
    [],
  );
});

test("code, quotations, prose links, table cells and inline pictures never become independent figure placements", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  await writeFile(join(root, "image.png"), png);
  const source = [
    "```markdown",
    "![](missing.png)",
    "```",
    "",
    "> ![](missing.png)",
    "",
    "[图](missing.png)",
    "",
    "| 例子 |",
    "|---|",
    "| ![](missing.png) |",
    "",
    "公式后 ![](missing.png)",
    "",
    "  ![独立](image.png)  ",
  ].join("\n");
  const result = await collectResearchPaperAssets(root, source);
  expect(result.issues).toEqual([]);
  expect(result.assets.map((asset) => [asset.line, asset.source])).toEqual([
    [15, "  ![独立](image.png)  "],
  ]);
});

test("archive paths are portable decoded NFC names with safe components and image extensions", () => {
  for (const path of [
    "拉杆装置_俯视图.png",
    "A卷 (1)/图-乙.JPEG",
    "一级/二级/示意 图.jpg",
    "café/左图.png",
  ])
    expect(isPortablePaperImagePath(path), path).toBe(true);
  for (const path of [
    "",
    "../a.png",
    "foo/../a.png",
    "/a.png",
    "C:/a.png",
    "a\\b.png",
    "file:///a.png",
    "//host/a.png",
    ".lancer/a.png",
    "foo/./a.png",
    "x//a.png",
    "AUX.png",
    "LPT1/a.jpg",
    "x/COM¹.jpg",
    "图. /a.png",
    "a/2e%2Fpic.png",
    "%252e%252e/a.png",
    "a/%5c.jpg",
    "café".normalize("NFD") + ".png",
    "a/\u0000.png",
    "a/图.png.exe",
    "太".repeat(90) + ".png",
  ])
    expect(isPortablePaperImagePath(path), path).toBe(false);
});

test("extensions, structure, pixel and individual file limits are verified before any image reaches the writer", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  const badCrc = Buffer.from(png);
  badCrc[30] = badCrc[30]! ^ 255;
  const wide = Buffer.from(png);
  wide.writeUInt32BE(19_000, 16);
  wide.writeUInt32BE(crc32(wide.subarray(12, 29)), 29);
  const damagedJpeg = Buffer.from(jpeg);
  damagedJpeg.writeUInt16BE(0xffff, 4);
  const files: Record<string, Buffer> = {
    "disguised.png": jpeg,
    "damaged.png": badCrc,
    "huge-pixels.png": wide,
    "bad.jpg": damagedJpeg,
    "cut.jpg": jpeg.subarray(0, -2),
    "zero.png": Buffer.alloc(0),
    "large.png": Buffer.alloc(0),
  };
  for (const [name, content] of Object.entries(files)) await writeFile(join(root, name), content);
  await truncate(join(root, "large.png"), 8_000_001);
  const result = await collectResearchPaperAssets(
    root,
    Object.keys(files)
      .map((name) => `![](${name})`)
      .join("\n"),
  );
  expect(result.assets).toEqual([]);
  expect(result.issues).toHaveLength(7);
  expect(result.issues[2]!.reason).toContain("像素");
  expect(result.issues[6]!.reason).toContain("8 MB");
});

test("repeated uses share bytes while unique portable targets and total placements remain bounded", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  // A standard ancillary text chunk grows the actual PNG without changing its pixels.
  const chunk = Buffer.alloc(6_100_012, 65);
  chunk.writeUInt32BE(chunk.length - 12);
  chunk.write("tEXt", 4);
  chunk[9] = 0;
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  const padded = Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]);
  await writeFile(join(root, "1.png"), padded);
  for (const name of ["2.png", "3.png", "4.png"]) await link(join(root, "1.png"), join(root, name));
  const grouped = await collectResearchPaperAssets(
    root,
    ["1.png", "1.png", "2.png", "3.png", "4.png"].map((s) => `![](${s})`).join("\n"),
  );
  expect(grouped.assets.map((asset) => asset.line)).toEqual([1, 2, 3, 4]);
  expect(grouped.assets[0]!.bytes).toBe(grouped.assets[1]!.bytes);
  expect(grouped.issues).toEqual([{ line: 5, reason: expect.stringContaining("24 MB") }]);
  const many = await collectResearchPaperAssets(
    root,
    Array.from({ length: 129 }, () => "![](1.png)").join("\n"),
  );
  expect(many.assets).toHaveLength(128);
  expect(many.assets[127]!.bytes).toBe(many.assets[0]!.bytes);
  expect(many.issues[0]).toMatchObject({ line: 129 });
  const conflict = await collectResearchPaperAssets(root, "![](1.png)\n![](1.PNG/figure.jpg)");
  expect(conflict.issues[0]).toMatchObject({ line: 2, reason: expect.stringContaining("冲突") });
});

test("an undefined standalone image reference is reported without treating literal code as an asset", async ({}, info) => {
  const root = info.outputPath("workspace");
  await mkdir(root);
  const result = await collectResearchPaperAssets(
    root,
    ["![甲][absent]", "", "```md", "![乙][absent]", "```"].join("\n"),
  );
  expect(result.assets).toEqual([]);
  expect(result.issues).toEqual([{ line: 1, reason: expect.stringContaining("没有可解析的定义") }]);
});
