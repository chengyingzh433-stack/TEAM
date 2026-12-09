import { zipSync, strToU8, type Zippable } from "fflate";
import type { ResearchArtifact, ResearchProject } from "../../contracts/research-group";
import type { ResearchPaperAsset } from "./paper-assets";

const xml = (text: string) =>
  text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
const run = (text: string) => `<w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
const paragraph = (text: string, style = "Normal") =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${run(text)}</w:p>`;

// Page dimensions are in twips. DrawingML sizes use 635 EMU per twip and 9525 EMU per 96-dpi pixel.
const pageWidth = 11906,
  pageHeight = 16838,
  pageMargin = 1440;
const drawingNamespace = "http://schemas.openxmlformats.org/drawingml/2006";
const relationshipNamespace = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function imageParagraph(asset: ResearchPaperAsset, occurrence: number, relationship: string) {
  const scale = Math.min(
    9525,
    ((pageWidth - 2 * pageMargin) * 635) / asset.width,
    ((pageHeight - 2 * pageMargin) * 635) / asset.height,
  );
  const size = `cx="${Math.max(1, Math.round(asset.width * scale))}" cy="${Math.max(1, Math.round(asset.height * scale))}"`;
  const name = `题图 ${occurrence}`;
  const title = asset.title ? ` title="${xml(asset.title)}"` : "";
  const picture =
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${occurrence}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relationship}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
  return (
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent ${size}/>` +
    `<wp:docPr id="${occurrence}" name="${name}" descr="${xml(asset.alt)}"${title}/>` +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    `<a:graphic><a:graphicData uri="${drawingNamespace}/picture">${picture}</a:graphicData></a:graphic>` +
    "</wp:inline></w:drawing></w:r></w:p>"
  );
}

/** The writer uses the supplied image bytes, never an external link or a second filesystem read. */
export function createResearchDocx(
  project: ResearchProject,
  manuscript: ResearchArtifact,
  status: "review" | "accepted",
  assets: readonly ResearchPaperAsset[] = [],
): Uint8Array {
  const classroomCopy =
    project.teachingWorkflow && manuscript.stage === "design" && status === "accepted";
  const sources = project.evidence?.sources ?? [];
  const cited: string[] = [];
  const calculations: string[] = [];
  const missing: string[] = [];
  const readable = (text: string) =>
    text
      .replace(/\[SRC:([A-Za-z0-9_-]+)\]/g, (_, id: string) => {
        if (!cited.includes(id)) cited.push(id);
        const source = sources.find((s) => s.id === id && manuscript.sourceIds?.includes(id));
        if (!source) {
          if (!missing.includes(id)) missing.push(id);
          return `[${cited.indexOf(id) + 1}，来源待核验]`;
        }
        return `（${source.authors}，${source.year}）`;
      })
      .replace(/\[ANALYSIS:([A-Za-z0-9_-]+)\]/g, (_, id: string) => {
        if (!calculations.includes(id)) calculations.push(id);
        return `（计算记录 ${calculations.indexOf(id) + 1}，见附录）`;
      });
  const blocks: string[] = [];
  const headings: { id: number; text: string; level: number }[] = [];
  const lines = manuscript.content.split(/\r\n|\r|\n/);
  const images = new Map(assets.map((asset) => [asset.line, asset]));
  const definitionLines = new Set<number>();
  for (const { definition } of assets)
    if (definition)
      for (let line = definition.startLine; line <= definition.endLine; line++)
        definitionLines.add(line);
  const media = new Map<string, { asset: ResearchPaperAsset; id: string; target: string }>();
  let occurrence = 0;
  let fenced = false;
  for (let i = 0; i < lines.length; i++) {
    if (definitionLines.has(i + 1)) continue;
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (classroomCopy && !fenced && !line.trim()) continue;
    const asset = images.get(i + 1);
    if (!fenced && asset?.source === line) {
      let part = media.get(asset.relativePath);
      if (!part) {
        const index = media.size + 1;
        part = { asset, id: `image${index}`, target: `media/image${index}.${asset.format}` };
        media.set(asset.relativePath, part);
      }
      blocks.push(imageParagraph(asset, ++occurrence, part.id));
      if (asset.title) blocks.push(paragraph(asset.title));
      continue;
    }
    const heading = !fenced && line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const id = headings.length + 1,
        text = readable(heading[2]!),
        level = heading[1]!.length;
      headings.push({ id, text, level });
      const style =
        classroomCopy && headings.length === 1 && level === 1 ? "Title" : "Heading" + level;
      blocks.push(
        `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:bookmarkStart w:id="${id}" w:name="section_${id}"/>${run(text)}<w:bookmarkEnd w:id="${id}"/></w:p>`,
      );
    } else if (
      !fenced &&
      line.trim().startsWith("|") &&
      /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(lines[i + 1] ?? "")
    ) {
      const rows: string[][] = [];
      const separatorLine = i + 1;
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const current = lines[i++]!;
        if (i - 1 === separatorLine) continue;
        rows.push(
          current
            .trim()
            .replace(/^\||\|$/g, "")
            .split(/(?<!\\)\|/)
            .map((cell) => readable(cell.trim().replace(/\\\|/g, "|"))),
        );
      }
      i--;
      const count = Math.max(...rows.map((row) => row.length));
      blocks.push(
        `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((edge) => `<w:${edge} w:val="single" w:sz="4" w:color="B0B0B0"/>`).join("")}</w:tblBorders></w:tblPr><w:tblGrid>${Array.from({ length: count }, () => `<w:gridCol w:w="${Math.floor(9000 / count)}"/>`).join("")}</w:tblGrid>${rows.map((row, index) => `<w:tr>${index === 0 ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${Array.from({ length: count }, (_, cell) => `<w:tc><w:tcPr><w:tcW w:w="${Math.floor(9000 / count)}" w:type="dxa"/></w:tcPr>${paragraph(row[cell] ?? "")}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`,
      );
    } else blocks.push(paragraph(fenced ? line : readable(line)));
  }
  const label = status === "accepted" ? "本轮接受稿" : "审阅稿 · 待核验";
  const intro = classroomCopy
    ? []
    : [
        paragraph(label, "Title"),
        paragraph(`输入版本 ${project.revision}；稿件 ${manuscript.id}`),
        paragraph("模型审阅与本轮接受不代替作者核验、研究许可或发表审查。"),
      ];
  if (classroomCopy && headings[0]?.level !== 1)
    intro.push(paragraph(project.goal === "tool" ? "教学或评价工具" : "教学研究方案", "Title"));
  if (status === "review")
    intro.push(paragraph("本稿尚未作为本轮接受稿交付；正文、引用、计算及相关审阅仍须核对。"));
  if (missing.length)
    intro.push(
      paragraph(`尚缺项：${missing.length} 条正文引用未在本稿声明的来源中找到，详见附录。`),
    );
  const toc = classroomCopy
    ? ""
    : paragraph("目录", "Title") +
      headings
        .map(
          (h) =>
            `<w:p><w:pPr><w:ind w:left="${(h.level - 1) * 240}"/></w:pPr><w:hyperlink w:anchor="section_${h.id}">${run(h.text)}</w:hyperlink></w:p>`,
        )
        .join("");
  const appendix =
    !classroomCopy || cited.length || calculations.length
      ? [paragraph("附录：来源与计算对应", "Heading1")]
      : [];
  for (const id of cited) {
    const source = sources.find((s) => s.id === id && manuscript.sourceIds?.includes(id));
    appendix.push(
      paragraph(
        source
          ? `[${cited.indexOf(id) + 1}] ${source.authors} (${source.year}). ${source.title}. ${source.url}；内部来源编号：${id}`
          : `[${cited.indexOf(id) + 1}] 来源待核验；内部来源编号：${id}`,
      ),
    );
  }
  for (const id of calculations)
    appendix.push(
      paragraph(
        `计算记录 ${calculations.indexOf(id) + 1}：${id}；${manuscript.analysisIds?.includes(id) && project.analyses?.some((a) => a.id === id) ? "实际结果与复跑位置见同包研究溯源.json" : "本稿计算记录待核验"}`,
      ),
    );
  if (!classroomCopy)
    appendix.push(
      paragraph(
        "原始稿件及内部引用保持在同包 Markdown；材料、结果和审阅版本见研究溯源.json。本包不等于可搬移研究归档。",
      ),
    );
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const imageNamespaces = media.size
    ? ` xmlns:r="${relationshipNamespace}" xmlns:wp="${drawingNamespace}/wordprocessingDrawing" xmlns:a="${drawingNamespace}/main" xmlns:pic="${drawingNamespace}/picture"`
    : "";
  const imageParts = [...media.values()];
  const imageTypes = [...new Set(imageParts.map(({ asset }) => asset.format))]
    .map((format) => `<Default Extension="${format}" ContentType="image/${format}"/>`)
    .join("");
  const imageRelationships = imageParts
    .map(
      ({ id, target }) =>
        `<Relationship Id="${id}" Type="${relationshipNamespace}/image" Target="${target}"/>`,
    )
    .join("");
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const parts: Record<string, string> = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageTypes}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    "_rels/.rels":
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="document" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/_rels/document.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${imageRelationships}</Relationships>`,
    "word/document.xml": `<w:document ${ns}${imageNamespaces}><w:body>${intro.join("")}${toc}${blocks.join("")}${appendix.join("")}<w:sectPr><w:pgSz w:w="${pageWidth}" w:h="${pageHeight}"/><w:pgMar w:top="${pageMargin}" w:right="${pageMargin}" w:bottom="${pageMargin}" w:left="${pageMargin}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": `<w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>${Array.from({ length: 6 }, (_, i) => `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="${i}"/></w:pPr><w:rPr><w:b/><w:rFonts w:eastAsia="黑体"/><w:sz w:val="${32 - Math.min(i, 4) * 2}"/></w:rPr></w:style>`).join("")}</w:styles>`,
  };
  const archive: Zippable = Object.fromEntries(
    Object.entries(parts).map(([name, value]) => [name, strToU8(declaration + value)]),
  );
  for (const { asset, target } of imageParts)
    archive[`word/${target}`] = [asset.bytes, { level: 0 }];
  return zipSync(archive);
}
