import { EDUCATION_MANUSCRIPT_STANDARDS } from "../../../../contracts/education-manuscript-review";

export function ResearchCurrentHelp() {
  return (
    <details className="research-group-records">
      <summary>当前能力与使用说明</summary>
      <p>
        教育研究课题组使用导师、A、B、资料员的独立持续会话。新融合流程按研究入口、
        本轮目标及依赖推进 S0–S8；旧两阶段和七阶段课题保留历史。CYZ 论文工作台仍为独立模式。
      </p>
      <p>
        新建时明确选择融合流程、本轮目标和研究路径。支持有限量化、范围明确的文献综述、
        已有文本质性及理论概念研究，也可只做精读、引用核查、设计评估、章节修改或全文审阅。
        缺数据时方案仍可审阅，实施与分析等待材料；来源不足不能宣称已核验。
      </p>
      <p>
        导入材料后核对变更范围，再采用到当前版本；旧稿及会话继续保留。模型按任务、阶段角色、
        项目、应用配置继承；执行容量只限制新增调用，未知请求须核实后继续。
        主记录损坏而读取备份时只读保护，不能直接以旧备份重新派发。
      </p>
      <p>
        可导出同版本 Word、Markdown、HTML 与溯源，审阅稿和本轮接受稿分别标记。 Word
        支持正文、标题及表格，目录为静态跳转；图片、公式和复杂行内排版尚有限制。
        归档须明确材料分发权限，缺项列取得方式；导入创建新暂停课题，不恢复旧会话或在途请求。
      </p>
      <details>
        <summary>教育教学研究审稿标准</summary>
        <dl>
          {EDUCATION_MANUSCRIPT_STANDARDS.map(({ title, check }) => (
            <div key={title}>
              <dt>
                <strong>{title}</strong>
              </dt>
              <dd>{check}</dd>
            </div>
          ))}
        </dl>
      </details>
    </details>
  );
}
