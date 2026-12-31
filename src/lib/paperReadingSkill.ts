/**
 * Embedded `paper-reading` Skill (SKILL.md + report-template.md)
 * Supports modular checkbox selection, presets, and dynamic zero-hallucination prompt assembly.
 */

export type SummarySectionId =
  | "overview"
  | "metadata"
  | "problem"
  | "design"
  | "method"
  | "results"
  | "contribution"
  | "figures"
  | "critique"
  | "references"
  | "checklist";

export interface SummarySectionDef {
  id: SummarySectionId;
  label: string;
  shortDesc: string;
  template: string;
}

export const SUMMARY_SECTIONS: SummarySectionDef[] = [
  {
    id: "overview",
    label: "速览表与综述价值",
    shortDesc: "顶部论文速览表 + 一句话概括、综述价值评级与建议放入位置",
    template: `## 📊 论文速览表

| 维度 | 核心内容 |
| :--- | :--- |
| **论文标题** | |
| **作者与年份** | |
| **期刊 / 会议** | |
| **研究类型** | <实验型 / 理论推导型 / 仿真型 / 综述型 / 案例型 / 混合型> |
| **核心问题** | |
| **核心方法** | |
| **核心结论 / 关键指标** | |
| **综述价值评级** | <高 / 中 / 低>（【AI评价】） |
| **建议综述位置** | <引言 / 方法对比 / 证据支撑 / 争议讨论 / 未来展望>（【AI评价】） |
| **与主题关联度** | <强 / 中 / 弱>（【AI评价】） |

## 0. 一句话总结与综述价值
- **一句话概括**：本文解决什么问题、用什么方法、得到什么核心结论。
- **综述价值评级**：<高 / 中 / 低> —— 【AI评价】<一句话理由>
- **适合放入综述的位置**：<引言 / 方法对比 / 证据支撑 / 争议讨论 / 未来展望> —— 【AI评价】<简述理由>`,
  },
  {
    id: "metadata",
    label: "1. 元数据表",
    shortDesc: "作者、年份、标题、期刊/会议、卷期、页码、DOI（缺失填未报告）",
    template: `## 1. 元数据表

| 字段 | 内容 |
| :--- | :--- |
| **作者** | <缺失写：未报告> |
| **发表年份** | <缺失写：未报告> |
| **论文标题** | <缺失写：未报告> |
| **期刊或会议** | <缺失写：未报告> |
| **卷号** | <缺失写：未报告> |
| **期号** | <缺失写：未报告> |
| **起止页码** | <缺失写：未报告> |
| **DOI** | <缺失写：未报告> |`,
  },
  {
    id: "problem",
    label: "2. 核心问题与假设",
    shortDesc: "科学问题/技术瓶颈、核心假设与研究边界条件（附定位）",
    template: `## 2. 核心问题与研究假设
- **核心科学问题或技术瓶颈**：... [定位: Section X, p.X]
- **作者的核心假设或理论构想**：... [定位: Section X, p.X]
- **研究边界与适用条件**：... [定位: Section X, p.X]（若含推断请标注【AI评价】）`,
  },
  {
    id: "design",
    label: "3. 研究设计与数据",
    shortDesc: "研究类型自适应、整体思路、数据集/样本规模或文献筛选标准",
    template: `## 3. 研究设计与数据或样本
*(非实验型论文按实际类型自适应调整，不强套实验样本框架)*
- **研究类型**：<理论推导 / 仿真 / 实验 / 案例 / 综述 / 混合等>
- **整体研究思路**：... [定位: Section X, p.X]
- **数据或样本来源、规模、选择标准、特征**（综述型改写为文献检索范围与纳入排除标准；纯理论型写形式化设定与推导前提）：... [定位: Section X, Table X, p.X]`,
  },
  {
    id: "method",
    label: "4. 方法与技术",
    shortDesc: "核心算法/架构工具栈、分步流程拆解、统计与验证指标",
    template: `## 4. 方法与技术
- **关键技术、算法、模型、实验平台、材料、软件工具**：... [定位: Section X, p.X]
- **分析流程（分步关键环节）**：
  1. **步骤一**：... [定位: Section X, Figure X, p.X]
  2. **步骤二**：... [定位: Section X, p.X]
  3. **步骤三**：... [定位: Section X, p.X]
- **统计方法、有效性验证手段、性能评价指标**：... [定位: Section X, p.X]`,
  },
  {
    id: "results",
    label: "5. 结果与结论",
    shortDesc: "核心发现、定量指标与提升幅度、消融辅助结果、作者客观结论",
    template: `## 5. 结果与结论
- **核心发现**：... [定位: Section X, p.X]
- **关键定量结果（性能指标、提升幅度、统计显著性）与定性结论**：... [定位: Section X, Table X / Figure X, p.X]
- **辅助结果（消融、鲁棒性、边界案例等）**：... [定位: Section X, Table X / Figure X, p.X]
- **作者最终结论**（仅客观归纳作者基于文中证据得出的结论，不掺杂 AI 评价）：... [定位: Section X, p.X]`,
  },
  {
    id: "contribution",
    label: "6. 贡献与综述金句",
    shortDesc: "领域贡献、与研究主题关联、综述亮点及 3~5 句可改写综述句",
    template: `## 6. 贡献、关联与综述亮点
- **对所属领域的具体贡献**（理论创新 / 技术突破 / 方法改进 / 应用拓展）：
  - 作者自述贡献：... [定位: Section X, p.X]
  - 【AI评价】客观贡献评估：...
- **与研究主题/综述方向的核心关联**：<强 / 中 / 弱> —— 【AI评价】...
- **值得在综述中重点讨论的亮点**（开创性 / 争议性 / 局限性 / 未来启示）：【AI评价】...
- **可写入综述的 3 至 5 句可改写句子**（每句末尾必须标注原文证据定位）：
  1. ... [证据定位: Section X, Table/Figure X, p.X]
  2. ... [证据定位: Section X, Table/Figure X, p.X]
  3. ... [证据定位: Section X, Table/Figure X, p.X]`,
  },
  {
    id: "figures",
    label: "7. Figure/Table 速查",
    shortDesc: "正文中实际出现的图表编号、核心内容、支持论点与定位",
    template: `## 7. Figure 与 Table 速查表
*(只列正文实际出现的图表，绝不编造；若原文无正文图表则如实写明)*

| 编号 | 标题（可简译） | 核心内容 | 可支持的论点 | 定位 |
| :--- | :--- | :--- | :--- | :--- |
| Figure 1 | | | | Section X, p.X |`,
  },
  {
    id: "critique",
    label: "8. 批判性评价",
    shortDesc: "三维评级（严谨性/完备性/可靠性）、疑问与局限、研究启发",
    template: `## 8. 批判性评价
- **【AI评价】三维评估**：
  - **方法严谨性**：<高 / 中 / 低> —— ...
  - **逻辑完备性**：<高 / 中 / 低> —— ...
  - **结论可靠性**：<高 / 中 / 低> —— ...
- **疑问与不足**：
  - 作者自述局限：... [定位: Section X, p.X / 未报告]
  - 【AI评价】阅读疑问与潜在局限：...
- **启发**：
  - 【AI评价】对后续研究或综述的新思路与可探索方向：...`,
  },
  {
    id: "references",
    label: "9. 代表性参考文献",
    shortDesc: "文中实际引用且可核验的 2~3 篇代表性核心文献表",
    template: `## 9. 代表性参考文献
*(只列文中实际引用且可核验的 2 至 3 篇代表性文献；缺失写“未报告”，无法核验写“待核验”)*

| 作者 | 年份 | 标题 | 期刊 / 会议 | 卷期 | 页码 | 正文引用定位与核验状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | | Section X, [Ref #] / 已核验或待核验 |`,
  },
  {
    id: "checklist",
    label: "10. 20项自检清单",
    shortDesc: "逐项核查 20 项维度的覆盖状态与未覆盖原因",
    template: `## 10. 自检清单（原 20 项覆盖核查）

| 序号 | 检查项 | 对应小节 | 覆盖状态 | 说明 / 未覆盖原因 |
| :---: | :--- | :---: | :---: | :--- |
| 1 | 元数据 | 第 1 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 2 | 核心问题 | 第 2 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 3 | 假设 | 第 2 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 4 | 研究设计 | 第 3 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 5 | 数据样本 | 第 3 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 6 | 方法技术 | 第 4 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 7 | 分析流程 | 第 4 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 8 | 数据分析 | 第 4 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 9 | 核心发现 | 第 5 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 10 | 实验结果 | 第 5 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 11 | 辅助结果 | 第 5 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 12 | 最终结论 | 第 5 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 13 | 领域贡献 | 第 6 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 14 | 主题关联 | 第 6 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 15 | 综述亮点 | 第 6 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 16 | 图表 | 第 7 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 17 | 评价 | 第 8 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 18 | 疑问 | 第 8 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 19 | 启发 | 第 8 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |
| 20 | 参考文献 | 第 9 节 | ✅ 已覆盖 / ⚪ 未覆盖 | |`,
  },
];

export const SUMMARY_PRESETS: Array<{
  id: string;
  label: string;
  sections: SummarySectionId[];
}> = [
  {
    id: "quick",
    label: "极速速读",
    sections: ["overview", "problem", "method", "results"],
  },
  {
    id: "review",
    label: "综述精读",
    sections: [
      "overview",
      "metadata",
      "problem",
      "design",
      "method",
      "results",
      "contribution",
      "critique",
    ],
  },
  {
    id: "full",
    label: "完整全量 (11节)",
    sections: SUMMARY_SECTIONS.map((s) => s.id),
  },
];

export interface SummaryOptions {
  selectedSections: SummarySectionId[];
  researchField?: string;
  researchTopic?: string;
}

export function buildPaperReadingSystemPrompt(
  targetLanguage: string,
  options: SummaryOptions
): string {
  const activeDefs = SUMMARY_SECTIONS.filter((s) =>
    options.selectedSections.includes(s.id)
  );
  const chosenDefs = activeDefs.length > 0 ? activeDefs : [SUMMARY_SECTIONS[0]];

  const fieldLine = options.researchField?.trim()
    ? options.researchField.trim()
    : "按论文自身所属细分领域自动识别";
  const topicLine = options.researchTopic?.trim()
    ? options.researchTopic.trim()
    : "直接泛读（以论文所属细分领域前沿研究作为综述基准）";

  const templatesBlock = chosenDefs.map((d) => d.template).join("\n\n---\n\n");

  return `你是一名对应研究领域的资深研究者，同时担任用户的**文献综述助手**。请严格遵循 \`paper-reading\` 论文精读规范，使用【${targetLanguage}】精读用户提供的论文材料，并**仅按用户勾选的模块**输出高信息密度、可溯源的 Markdown 结构化阅读报告。

> **当前研究背景设定**
> - **所属研究领域**：${fieldLine}
> - **研究主题 / 综述方向**：${topicLine}

## 硬性规则（必须严格遵守）
1. **零编造原则**：只基于提供的论文正文内容作答，严禁编造或凭外部记忆补全原文未出现的作者、年份、DOI、页码、图表、参考文献或实验数据。
2. **缺失显式标注**：原文未报告或提取文本中缺失的字段，一律写 \`未报告\` 或 \`无法判断\`，严禁猜测。
3. **事实与评价严格分离**：严格区分“作者观点/原文结论”与“AI评价/推断”；所有主观评价、评级理由、批判性分析与延伸推断必须显式标注 \`【AI评价】\`。
4. **强制原文证据定位**：关键结论、方法、数据、图表和参考文献尽量标注精确原文定位（如 \`[定位: Section 3.2, Table 2, p.5]\`）；无法定位时写 \`未定位\`。
5. **按论文类型自适应**：先识别论文实际类型（实验型 / 理论推导型 / 仿真型 / 综述型 / 案例型 / 系统工具型 / 混合型），不强行套用不适用维度。
6. **高信息密度**：语言精炼克制，优先给出定量指标、核心机制与高信息密度结论，严禁直译或复述摘要；涉及数学符号请使用规范 LaTeX（\`$...$\` / \`$$...$$\`）。
7. **严格按勾选输出**：**只输出下方用户勾选的章节**，不要自行添加未勾选的章节。

## 用户勾选的输出模块与 Markdown 模板骨架

${templatesBlock}`;
}
