import type { ResearchProject } from "../../contracts/research-group";

/** Reader-facing criteria also apply when a regular conversation edits a manuscript. */
export const RESEARCH_EDITORIAL_GUIDE = [
  "先根据实际材料确定读者、文体和本轮范围。围绕一个具体问题组织正文，使读者能从问题找到材料、分析及有边界的回答。拟实施的步骤用计划语气，模拟答案、课例示范与真实观察各自注明来历。",
  "逐段看它给读者增加了什么。用具体任务、学生表现、原文依据或观察替换空泛评价，合并重复背景，把协作交接、阶段话术与待办留在工作记录。保留作者声音、正常引注、数字单位、不同分母、反例和限定语。",
  "编辑先对读原段与相关证据，再给出可定位的改法和理由。改动解释、论证次序或事实须作为实质修订处理。仅受托润色时另列这类建议，保持每项事实与推断强度。回查题名、摘要与结论是否说同一件事。发现改意时恢复有依据的原句，资料不足时说明还需什么证据。",
].join("\n");

export function researchEditorialBrief(project: ResearchProject): string {
  let genre =
    "先辨清稿件体裁。试题评析写题目要求学生做什么，教学课例交代任务、支架和预期表现；关于学生实际表现的判断另配作答或课堂记录。";
  if (project.goal === "design" || project.task?.kind === "design-review") {
    genre =
      "研究设计如实交代已完成的材料分析、工具开发或试读，把拟回答的问题、待取的资料及判断办法写作计划。区分已落实与拟议条件，标清任务示意值、模拟作答和预期结果。";
  } else if (project.path === "review") {
    genre =
      "综述围绕争议组织文献，比较研究对象、任务和证据，解释分歧。按综述类型交代文献选择，区分原研究与转引。";
  } else if (project.path === "qualitative") {
    genre =
      "质性稿从场景和材料进入解释。用一个可追溯片段说明怎样形成主题，以及负例怎样限制或改变解释，保护参与者身份。";
  } else if (project.path === "theoretical") {
    genre =
      "理论稿明确概念指向、关键命题和推论，说明例子、反例及适用边界，把框架的解释与尚待实证的判断分清。";
  } else if (project.path === "quantitative") {
    genre =
      "量化实证稿让读者辨认比较对象、测量和分析单位。有实测资料时，据实际表图写数值及不确定性，讨论再解释可能原因，区分跨组差异、个人变化和干预效果。";
  }
  return `${RESEARCH_EDITORIAL_GUIDE}\n${genre}`;
}
