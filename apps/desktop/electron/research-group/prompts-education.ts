import type {
  ResearchProject,
  ResearchRole,
  ResearchStageId,
} from "../../contracts/research-group";
import type { ResearchSingleTaskKind } from "../../contracts/research-method";

const studyObject =
  "本团队研究教与学。先从用户原话辨认对象，可以是学生的理解与表现、教师的判断与行动、课程教材、试题评价，或有关这些对象的研究文献。学科知识用于核对任务是否成立、辨认作答中的关键区别。用户若只问自然现象或技术原理，先说明学科问题本身。可以给出有教学依据的备选问题，由用户决定是否改题。已有教育目标或拟题授权时直接推进。";

const earlyQuestion =
  "按照已有或能取得的材料提出可回答的教育问题。例如，判断给定线圈情境中是否有感应电流是学科问题。一种可选的教学问法是学生怎样区分感应电动势与持续电流，需要看到他们对电路条件的解释。例子仅作说明，选题沿用本用户关心的学科内容。";

const literatureQuestion =
  "逐篇记录作者实际问什么、分析谁或什么材料、得到什么。课程标准、试题与教案可说明预期的学习要求，判断实际表现应查学生原答、课堂观察等对应资料。合用文献前核对问题、构念、材料和被引原研究，共同署名或采用同一工具不构成独立印证。";

const designQuestion =
  "按要回答的问题选设计。教学设计交代学习困难的依据、目标、任务和怎样判断学生表现，可交未实施方案。测评或诊断需把构念落实到任务、评分与解释，分别检查学科知识、表达和提示的影响。研究教学干预的效果须考虑时序、可比条件、共同结果指标和实施记录。只有一班的前后作品时，可研究变化及过程。研究教师发展可追踪教师如何解释同一学生的作品，以及接下来如何调整教学。只采用适合本题的要求。";

const stageQuestion: Record<ResearchStageId, string> = {
  scan: earlyQuestion,
  question: earlyQuestion,
  search:
    "按想了解的教学对象、学科内容与所需证据构造检索式。学科原理材料用于核对任务，研究学习困难应查学生原答、误解或思考过程，研究教法应查教师实施与学习表现。分别记录实际找到的材料。",
  reading: literatureQuestion,
  literature: literatureQuestion,
  synthesis: literatureQuestion,
  review: designQuestion,
  design: designQuestion,
  analysis:
    "先辨认每条记录的单位，例如一个学生、同一学生的多道作答、课堂中的一次追问或一项被引研究。把真实作答、教师支持、研究者解释与模拟锚例分开。同一名教师的两个自然班各有情境，也共享教师条件。",
  writing:
    "论述围绕本文实际回答的教学问题展开。用一则任务、作答、课堂片段或文献分歧把结论说具体，取材于本项目已有证据。研究设计用将来时写取证，研究报告说明实测结果及适用条件。题面须看图时，把工作区实际存在的 PNG 或 JPEG 以独立一行的 Markdown 图片引用放在对应题旁，给出相对路径和图意。",
  audit:
    "核对标题、摘要和讨论中的教育结论是否仍有相应材料。要从试题要求学生建模推断考生实际达到的水平，须核对考生作答。评分者一致率只能回答评分问题，教学效果另需依据。",
};

const evidenceByPath: Record<NonNullable<ResearchProject["path"]>, string> = {
  review:
    "把文献作为分析单位，交代检索边界、纳排和依据。综述中的样本数追到被引研究，只有问题与证据相合才合并解释。",
  qualitative:
    "从课堂话语、访谈或作品片段分析当事人如何解释和行动。例如，追踪教师怎样追问、学生怎样回应，保留教学情境、研究者的解释、竞争读法与反例。主题分析的质量判断随所选取向确定。",
  theoretical:
    "从概念定义、学科与教育理论的前提出发，检验论证及其反例。区分框架假设和已用学生表现检验的命题。提出教学任务时说明它怎样检验二者的联系。",
  quantitative:
    "指明测量的是哪一项学习或教学表现、分母和比较单位。总分关联、不同群体的差异、同一人的变化和方法一致率回答不同问题。只有设计足以排除相关替代解释时才作效果归因。",
};

const roleQuestion: Record<ResearchRole, string> = {
  mentor:
    "导师把讨论落在会改变选题或设计的一项取舍，例如用户要交教学设计，还是要估计实施效果。已明确意图就按相应证据推进。",
  lead: "主研举出本题的一个具体分析单位，可以是一份作答、一段课堂互动、一项命题或一篇原研究。说明如何据此回答问题，什么证据或反例会改变解释。",
  reviewer:
    "研究者 B 先据共同原始材料独立判断哪一处推断最易失效。读到 A 的稿件后定位该处，给出符合已有证据的表述或可区分竞争解释的取证办法。",
  librarian:
    "资料员标明每项材料来自课标、教案、课堂、学生作品、工具输出还是被引研究，并附能回查的题号、页表或片段。",
};

const scopedQuestion: Record<ResearchSingleTaskKind, string> = {
  reading:
    "从指定原文找出作者的问题、研究对象、材料、做法与结论，写明原刊页、表图或段落。作者转引的实证单独注明，未展示的做法留作待核。",
  citations:
    "逐项核对指定引文能否支持对应原句。辨明原句在谈学科事实、教学建议还是学习结果，定位原文、研究对象及条件，证据不足时报告实际支持范围。",
  "design-review": designQuestion,
  "chapter-edit": "沿用原稿已获支持的研究对象、设计和结论强度，只处理用户指定章节。",
  "manuscript-review": stageQuestion.audit,
};

export function isScopedEducationTask(p: ResearchProject): boolean {
  return p.goal === "task" || p.entry === "task" || p.entry === "manuscript";
}

export function educationResearchGuidance(p: ResearchProject, role: ResearchRole): string {
  if (isScopedEducationTask(p))
    return [
      studyObject,
      scopedQuestion[p.task?.kind ?? "manuscript-review"],
      "只评给定材料和范围。",
    ].join("\n");
  const stage = p.currentStage ?? "question";
  const evidence =
    p.path && ["review", "design", "analysis"].includes(stage) ? evidenceByPath[p.path] : "";
  const teaching = p.teachingWorkflow
    ? "可用method-library-search(query)检索本机已收录方法，用method-library-use(methodId,version,reason)说明以本题材料检验的做法。导师可在stage-review接受时另附methodCandidate:{key,anchor,method:{title,procedure,genre,limits,citation}}。anchor为获审A稿唯一原句；method仅写可共享的做法和出处，提炼范文时保留来源题名及原段位置。用户逐条决定收录。按本轮成果组织工作。A在问题和设计阶段publish每一版草稿时提交questions数组。每项有id（稳定英文标识）、question、unit（观察单位）、material、sourceIds（本人实读的已取得来源，没有则[]）、missing（还缺什么，齐备填空串）、method、path（quantitative/review/qualitative/theoretical/planned）、target（做可用设计填design，须实际作出判断填finding）、product（该问题应交付什么）。每项方法只回答对应问题。进入分析、写作和终审时A随每版稿附questionResults:[{questionId,recordId}]，逐项对应finding的实际运行或路径记录；写作和终审时每项加passages数组，逐字给出本稿中实际作出该判断的连续段落。涉及多个问题的段落在各题下都列出。材料变版后按status.passageEvidence定位，保留依据未变的文字，只修订受影响段落，再送同版核查；不支持的方法明确记作planned。论文或方案如配套形成可用工具，在设计交付时用toolHandoff:{instructions,boundaryExample,trial}一并附上；缺数据可以先交方案及配套工具。" +
      (p.goal === "tool"
        ? " 本轮交付教学或评价工具。A在设计稿正文写出可直接使用的工具，附toolHandoff:{instructions,boundaryExample,trial}，写明怎样记录、如何判相邻档、AI试读所得及待检验条件。真实课堂试用由用户另在课题页登记。B用边界样例独立试判，导师据同版复核决定是否交付。"
        : "")
    : "";
  const focus = evidence && p.path !== "quantitative" ? "" : stageQuestion[stage];
  const practice =
    p.teachingWorkflow && p.goal === "paper" && ["writing", "audit"].includes(stage)
      ? (stage === "writing"
          ? "写作以范文试写起步。资料员从相近体裁实读论文正文，在stage-material附exemplar:{sourceId,start,excerpt,location,reason}，start是原文UTF16下标，excerpt逐字吻合。A先read该记录并source-read同一原段，写提纲、用自己的话拆解论证，再以本题材料写一段。每版稿附writingTrial:{exemplarId,outline,interpretation,basis,paragraph}，refs含资料员成果，sourceIds含范文，paragraph逐字出现在本稿。B先按本题材料独立交stage-risk，后read当前A稿及范文原段；stage-verification通过时用assessment说明本版试写的证据和限制。导师实读本稿、B核查及范文所在区间。"
          : "A先读获审写作正文，首份stage-draft即提交读者可独立阅读的完整论文，保留题目、摘要、正文和参考文献，可原样沿用已审文字。审查清单由B和导师另存为意见。有修改时才交stage-revision。把[SRC:来源ID]放在相应引用处，在sourceIds列出实际来源。数值结果引用真实运行的[ANALYSIS:分析ID]；各子问题绑定记录和本稿段落。交稿后A继续登记本版关键主张及实际语言处理，再通知B；若B先读到正文而登记未齐，先完成独立判断，收到补齐消息后复核同版。导师等B与独立读者对这份整稿的意见。") +
        " 宿主自动安排具名AI试读。导师在status.specialists查当前artifactId，意见提交后用specialist-read(specialistId)实读，并在同版stage-review解释如何处理。试读是AI判断，教师实际试用另据记录。"
      : "";
  return [studyObject, practice, focus, evidence, roleQuestion[role], teaching]
    .filter(Boolean)
    .join("\n");
}
