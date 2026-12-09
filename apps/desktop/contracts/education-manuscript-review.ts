/** Reader-visible standards shared by the research panel and the ordinary research-writing path. */
export const EDUCATION_MANUSCRIPT_STANDARDS = [
  {
    title: "研究问题与对象",
    check:
      "指出哪一类学习者、教师、课程、评价或教学材料，以及希望解释的教育现象。学科原理用来设计任务、判断作答；单纯的学科问答按题意回答。已明确要做教育选题时，把学科内容落到可观察的教与学。",
  },
  {
    title: "体裁与证据",
    check:
      "方案审任务、取样、评分、实施条件和伦理；试题评析审题干与要求；综述审检索、原研究与分歧；质性论文审原始片段、编码与反例；测评审量规和有效性；效果主张审真实实施、比较条件与可比的结果。",
  },
  {
    title: "分析与解释",
    check:
      "把决定结论的主张定位到原文、学生作品或数据。分清作答、学生、班级与教师；核对分母、时点和比较对象。反直觉结果要检查分布、替代解释以及对处理选择的敏感性。",
  },
  {
    title: "例证与交付",
    check:
      "明确标注预设与实测、独立作答与提示后作答。依赖图表的题目要在交付文件中实际找到图表。正文用学术引注，读者能找到主要贡献及边界；工具回执、分工和版本指纹另存。",
  },
  {
    title: "审稿决定",
    check:
      "按稿件位置记录问题、依据、改法和复核结果。无来源的核心结果、数据冲突、把方案写成发现或题目缺关键材料时应退修；可核查的设计可作为设计交付。文字改动后对照原材料复核数字、否定和因果强度。",
  },
] as const;

export function educationManuscriptReviewGuide(): string {
  return EDUCATION_MANUSCRIPT_STANDARDS.map(({ title, check }) => `- ${title}。${check}`).join(
    "\n",
  );
}
