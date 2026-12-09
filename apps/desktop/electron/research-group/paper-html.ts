import type { ResearchArtifact } from "../../contracts/research-group";
import type { ResearchPaperAsset } from "./paper-assets";
import type { ResearchSource } from "../../contracts/research-evidence";

export type PaperHtmlSource = Pick<ResearchSource, "id" | "authors" | "title" | "year" | "url">;

// Also verifies beta.2 deliveries whose provenance predates the persisted HTML digest.
export function renderResearchPaperHtml(
  manuscript: Pick<ResearchArtifact, "id" | "content" | "revision" | "stage" | "toolHandoff">,
  projectId: string,
  quantitative: boolean,
  deliveryStatus: "accepted" | "review",
  sources: PaperHtmlSource[],
  presentation: "legacy" | "reader" = "legacy",
  images: ResearchPaperAsset[] = [],
): string {
  const escape = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const calculations: string[] = [];
  const readable = (value: string) => {
    if (presentation === "legacy") return value;
    return value.replace(/\[(SRC|ANALYSIS):([A-Za-z0-9_-]+)\]/g, (_, kind: string, id: string) => {
      if (kind === "SRC") {
        const source = sources.find((candidate) => candidate.id === id);
        return source ? `（${source.authors}，${source.year}）` : "（来源待核验）";
      }
      if (!calculations.includes(id)) calculations.push(id);
      return `（计算记录 ${calculations.indexOf(id) + 1}，见附录）`;
    });
  };
  const imagesByLine = new Map(images.map((asset) => [asset.line, asset]));
  const definitions = new Set<number>();
  for (const { definition } of images) {
    if (definition) {
      for (let n = definition.startLine; n <= definition.endLine; n++) definitions.add(n);
    }
  }
  const toc: { id: string; text: string }[] = [];
  let index = 0;
  const lines = manuscript.content.split(/\r?\n/),
    html: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (presentation === "reader" && definitions.has(i + 1)) continue;
    const line = lines[i]!,
      heading = line.match(/^(#{1,3})\s+(.+)/);
    const picture = presentation === "reader" ? imagesByLine.get(i + 1) : undefined;
    if (picture) {
      const src = picture.relativePath.split("/").map(encodeURIComponent).join("/");
      html.push(
        `<figure><img src="${escape(src)}" alt="${escape(picture.alt)}" width="${picture.width}" height="${picture.height}" style="max-width:100%;height:auto">${picture.title ? `<figcaption>${escape(picture.title)}</figcaption>` : ""}</figure>`,
      );
    } else if (heading) {
      const id = `section-${++index}`;
      const text = readable(heading[2]!);
      toc.push({ id, text });
      html.push(`<h${heading[1]!.length} id="${id}">${escape(text)}</h${heading[1]!.length}>`);
    } else if (line.trim().startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const current = lines[i++]!;
        if (!/^\s*\|[\s|:\-]+\|\s*$/.test(current))
          rows.push(
            `<tr>${current
              .trim()
              .replace(/^\||\|$/g, "")
              .split("|")
              .map((cell) => `<td>${escape(readable(cell.trim()))}</td>`)
              .join("")}</tr>`,
          );
      }
      i--;
      html.push(`<div class="table"><table>${rows.join("")}</table></div>`);
    } else if (line.trim()) html.push(`<p>${escape(readable(line))}</p>`);
  }
  const label =
    deliveryStatus === "review" ? "审阅稿 · 待核验，尚未作为本轮接受稿交付" : "本轮接受稿";
  const intro =
    presentation === "reader"
      ? deliveryStatus === "review"
        ? `<p>${label}</p>`
        : ""
      : `<p>${label}；输入版本 ${manuscript.revision}；稿件 ${escape(manuscript.id)}</p>`;
  const notes =
    presentation === "reader"
      ? `<aside><h2>来源与计算对应</h2><ul>${sources.map((s) => `<li>${escape(s.authors)}（${escape(s.year)}）。${escape(s.title)}。${/^https?:\/\//.test(s.url) ? ` <a href="${escape(s.url)}">原始来源</a>` : escape(s.url)}</li>`).join("")}</ul>${calculations.length ? `<ol>${calculations.map((id, i) => `<li>计算记录 ${i + 1} 对应同包研究溯源中的 ${escape(id)}。</li>`).join("")}</ol>` : ""}<p>输入版本 ${manuscript.revision}。本轮交付的材料位置与版本见同包研究溯源.json。</p></aside>`
      : `<h2>来源与复现记录</h2><ul>${sources.map((s) => `<li>[SRC:${escape(s.id)}] ${escape(s.authors)} (${escape(s.year)}). ${escape(s.title)}. ${/^https?:\/\//.test(s.url) ? `<a href="${escape(s.url)}">原始来源</a>` : escape(s.url)}</li>`).join("")}</ul><p>项目 ${escape(projectId)}，输入版本 ${manuscript.revision}。${quantitative ? "分析程序、数据副本与参数见项目的 analysis 文件夹；" : "本稿采用非数值路径，固定文本片段与分析记录见研究溯源；"}完整来源、摘要、读取记录与审阅链见研究溯源.json。</p>`;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${manuscript.stage === "design" ? (manuscript.toolHandoff ? "教学或评价工具" : "研究方案") : "教育研究论文终稿"}</title><style>body{margin:auto;max-width:1100px;padding:32px;color:#222;font:16px/1.85 system-ui,sans-serif;background:#faf9f5}nav{padding:16px;background:#fff;border:1px solid #ddd}article{margin-top:24px;padding:32px;background:white}h1,h2,h3{line-height:1.4;scroll-margin-top:20px}p{white-space:pre-wrap;overflow-wrap:anywhere}.table{overflow:auto}table{border-collapse:collapse;width:100%}td{border:1px solid #ddd;padding:8px}a{color:#215d8a}@media(max-width:650px){body{padding:12px}article{padding:16px}}@media print{nav{display:none}body,article{padding:0;background:white}}</style><nav><b>${manuscript.stage === "design" ? "目录" : "论文目录"}</b><ol>${toc.map((t) => `<li><a href="#${t.id}">${escape(t.text)}</a></li>`).join("")}</ol></nav><article>${intro}${html.join("\n")}${notes}</article></html>`;
}
