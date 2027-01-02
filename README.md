<div align="center">

<img src="./public/icon.png" alt="MoonrisePDF" width="88" />

<h2 id="title">MoonrisePDF</h2>

[![Platform Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-0078D6?style=flat-square&logo=windows&logoColor=white)](https://github.com/zici233/MoonrisePDF/releases/latest)
[![Online Web Demo](https://img.shields.io/badge/Web%20在线版-免安装直开-2563eb?style=flat-square&logo=googlechrome&logoColor=white)](https://zici233.github.io/MoonrisePDF/)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-FFC131?style=flat-square&logo=tauri&logoColor=black)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19%20%2B%20PDF.js-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Latest Release](https://img.shields.io/github/v/release/zici233/MoonrisePDF?style=flat-square&color=10b981)](https://github.com/zici233/MoonrisePDF/releases/latest)
![Downloads](https://img.shields.io/github/downloads/zici233/MoonrisePDF/total?style=flat-square&color=f59e0b)

**简约高效的学术 PDF 阅读与 AI 辅助精读工作台，支持实时流式双语对照、原版仿真排版、模块化文献精读与划词论文问答。**

日常深度阅读强烈推荐使用 **[Windows 原生桌面端](https://github.com/zici233/MoonrisePDF/releases/latest)**（~10 MB 零环境依赖、无跨域限制、本地 SQLite 无限持久化缓存）。临时体验或跨平台设备可直接打开 **[在线网页版](https://zici233.github.io/MoonrisePDF/)**。

📦 **获取最新版：** [Windows 桌面安装包 (.exe / .msi)](https://github.com/zici233/MoonrisePDF/releases/latest) · [🌐 在线网页版（免安装）](https://zici233.github.io/MoonrisePDF/) · [🚀 版本更新](#update) · [🛠️ 开发者指南](#dev-guide) · [💬 问题反馈](https://github.com/zici233/MoonrisePDF/issues)

</div>

---

## 📖 目录

- [快速开始（3 步开箱即用）](#quick-start)
- [阅读与双语对照方式](#modes)
- [Paper-Reading 模块化文献精读与论文问答](#paper-reading)
- [大模型服务与 API 配置](#services)
- [版面解析引擎、文件支持与快捷键说明](#features)
- [版本更新与自动推送说明](#update)
- [开发者指南（从源码运行与自动发版）](#dev-guide)
- [常见问题（FAQ）](#faq)

---

<a id="quick-start"></a>

## ⚡ 快速开始（3 步开箱即用）

基本流程为：**① 下载安装桌面端（首选） → ② 填入大模型 API Key → ③ 打开 PDF 即看即译**。全程无需配置 Python、Node.js、数据库或任何后台命令行服务。

<a id="download"></a>

### 第 1 步：下载安装 Windows 桌面端（首选）或打开网页版

从 [**GitHub Releases 最新发行版**](https://github.com/zici233/MoonrisePDF/releases/latest) 直接下载编译好的安装包，双击安装即可：

| 运行方式 | 获取入口 | 适用场景与核心特点 |
| :--- | :--- | :--- |
| 🌟 **Windows 桌面端（首选推荐）** | [前往 Releases 下载](https://github.com/zici233/MoonrisePDF/releases/latest)<br/>推荐 `MoonrisePDF_*_x64-setup.exe`（或 `.msi`） | **零环境依赖**（~10 MB）；Rust 原生流式请求**无任何 CORS 跨域限制**；**本地 SQLite 无限容量缓存**译文与精读报告；支持 Windows `.pdf` 双击关联直开 |
| 🌐 **在线网页版（免安装体验）** | [zici233.github.io/MoonrisePDF](https://zici233.github.io/MoonrisePDF/) | 适合临时试读或 macOS / Linux / 平板浏览器直接访问；PDF 仅在本地浏览器内存中解析，不上传任何服务器（受浏览器 ~5 MB `localStorage` 与接口跨域策略限制） |

> [!NOTE]
> 由于开源项目未购买商业代码签名证书，Windows 首次运行下载的安装包若弹出 SmartScreen 提示（“Windows 已保护你的电脑”），点击 **「更多信息」 → 「仍要运行」** 即可正常完成安装。安装后若仅作纯净 PDF 阅读，无需配置任何密钥即可直接使用。

<a id="setup-api"></a>

### 第 2 步：配置并测试大模型 API Key

1. **选择厂商并填入密钥**：点击顶部工具栏右上角的 **⚙️ 设置** 图标，在 **14 种内置厂商预设**（国内主流 / 海外官方与聚合 / 本地与自定义）中点击对应平台，粘贴你的 **API Key**。
   - *各厂商的 API Key 与最近使用的模型均**独立持久化保存**，来回切换厂商绝不会丢失已填密钥。*
2. **选择或拉取模型**：可直接点击下方推荐模型标签，或点击 **「拉取最新模型」** 从接口实时获取可用模型列表。
3. **测试连通性并保存**：点击左下角 **⚡ 测试连通性**，确认返回延迟与实际响应模型正常后，点击 **「保存配置」**。

<a id="start-reading"></a>

### 第 3 步：打开 PDF，滑到哪页流式翻译哪页

1. **打开文献**：按 `Ctrl + O` 选择本地 PDF、直接将 `.pdf` 文件拖入窗口任意位置，或在资源管理器中双击已关联的 `.pdf` 文件。
2. **开启双语对照**：按 `Ctrl + \`（或点击工具栏最右侧 **「AI 对照」** 按钮）展开右侧 AI 工作台。
3. **即看即译（省钱零等待）**：默认勾选「自动流式翻译当前正在阅读的页面」——无需等待整篇 30 页论文后台跑完，**滑到哪一页才实时流式翻译哪一页**；快速翻页时会自动中断非当前页的排队请求，极大节省 Token 消耗。

---

<a id="modes"></a>

## 🎯 阅读与双语对照方式

MoonrisePDF 可在「极简高速阅读器」与「全功能双语精读工作台」之间一键切换。右侧边栏左边缘支持**鼠标自由拖拽调宽**。

| 阅读与翻译模式 | 适用场景与功能说明 |
| :--- | :--- |
| **纯净日常阅读**<br/>（关闭右侧 AI 边栏） | 默认隐藏 AI 边栏，虚拟分页低内存平滑滚动（远端页面自动释放 GPU Canvas 内存）；支持**浅色 / 护眼纸张（Sepia）/ 深色反色**三主题切换、4 色荧光笔划选与框选高亮、橡皮擦、页内关键词高亮搜索及无书签 PDF **自动章节目录识别** |
| **对照翻译（流式卡片）**<br/>（右侧 `对照翻译` 标签页） | 按几何阅读顺序将当前页拆解为独立的标题、正文段落、公式块与图表说明卡片，实时渲染 **Markdown + KaTeX 数学公式**；支持**单段一键展开英文原文**与**单段独立刷新重译**（无需重跑整页） |
| **原版对照（仿真排版）**<br/>（右侧 `原版对照` 标签页） | 切换后侧边栏自动拓宽为双联文档宽度，模拟原论文的**多级标题层级、居中标题、正文两端对齐、图注左导引线与小字号脚注**，以无重叠、零裁切的纯净中文文档流随左栏翻页同步滚动 |
| **左右段落双向高亮联动** | 在右侧悬停或点击任意中文译文段，左侧原版 PDF 对应几何包围盒即时浮现通透淡蓝高亮框并平滑滚动居中；点击左侧 PDF 页边距的**蓝色锚点圆点**，右侧同样自动滚动定位到对应译文 |
| **复杂公式高清原图直出** | 自动识别多行分式、积分、求和、下括号及带编号独立陈列公式，聚合完整包围盒后**从原 PDF 高清裁剪公式原图**嵌入「对照翻译」与「原版对照」视图中（自适应浅色/护眼融合与深色反色混合），彻底杜绝复杂公式提取残缺与大模型公式幻觉 |
| **图表 1:1 高清原图对照** | 零 Python 纯前端自动识别 `Fig./Figure/图` 与 `Table/Tab./表` 区域并像素级自动裁白边，在「对照翻译」与「原版对照」中按原位置（插图在题注上方、表格在题注下方）1:1 嵌入；支持点击弹出全屏大图预览（`Esc` 关闭），表格深色反色融合、插图保留自然色彩不负片 |

---

<a id="paper-reading"></a>

## 📄 Paper-Reading 模块化文献精读与论文问答

除双语翻译外，右侧工作台内置了完整的 **Paper-Reading 学术精读 Skill** 与 **上下文论文问答**，无需将 PDF 导出到第三方网页工具。

### 1. 模块化文献精读报告（`文献整理` 标签页）

内置 **3 套一键预设**（`极速速读` / `综述精读` / `完整全量 11 节`），并支持按需自由勾选 **11 个结构化分析模块**，自动遍历全文提取带 `--- Page X ---` 精确页码标记的文本流生成报告：

- **可选模块**：`速览表与综述价值`、`1. 元数据表（含 DOI）`、`2. 核心问题与假设`、`3. 研究设计与数据`、`4. 方法与技术`、`5. 结果与结论`、`6. 贡献与综述金句（3~5 句可改写引用句）`、`7. Figure/Table 速查表`、`8. 批判性评价`、`9. 关键参考文献`、`10. 关键信息核对清单`。
- **综述定制与零编造规范**：支持填写你的「所属领域」与「综述/研究方向」，生成内容严格标注原文 `[定位: Section X, p.X]`，并将客观原文事实与 `【AI评价】` 明确分离。
- **一键归档**：生成完毕后支持**一键复制 Markdown** 或**导出为 `<论文名>_精读报告.md`**，直接存入 Obsidian、Notion 或 Zotero 笔记，同时自动写入本地 SQLite 缓存。

### 2. 划词引用与上下文问答（`论文问答` 标签页）

- **划词即问**：在左侧 PDF 上用鼠标划选任意难懂的段落或推导（非荧光笔模式下），会自动浮现 **「✨ AI 精读解释 | 复制」** 快捷悬浮条，点击即可将该段原文作为引用带入问答框。
- **当前页感知**：问答自动挂载当前阅读页的完整版面上下文与多轮对话历史，支持流式 Markdown + KaTeX 公式推导解答，并提供一键快捷提问词。

---

<a id="services"></a>

## 🔑 大模型服务与 API 配置

> [!IMPORTANT]
> **各厂商 API 推荐与推理模型自适应说明：**
> - **日常主力高性价比首选**：强烈推荐配置 **DeepSeek 官方 API**（`deepseek-chat`）或 **硅基流动 SiliconFlow**，单篇常规论文按需阅读翻译仅需数分钱，速度与学术术语准确度极佳。
> - **零成本起步**：可申请 **智谱 AI** 官方免费 Flash 模型（如 `glm-4-flash`），或在本机运行 **Ollama / LM Studio**（无需 API Key，数据 100% 不出本机）。
> - **固定温度推理模型自动兼容**：针对 `o1` / `o3` / `o4` / `gpt-5`、`kimi-k2.5`、`deepseek-reasoner` 等禁止自定义 `temperature` 的思考/推理模型，底层已内置**自动省略温度参数与 `400` 无感重试机制**，切换模型无需手动调参。

### 内置 14 种模型服务对照表

| 分类 | 推荐度 | 厂商预设名称 | 协议类型 | 默认接入地址 / 特点说明 |
| :--- | :--- | :--- | :--- | :--- |
| **国内主流** | 🌟 **强烈推荐** | **DeepSeek** | OpenAI 兼容 | `https://api.deepseek.com/v1` · 学术中英互译性价比标杆，默认 `deepseek-chat` |
| **国内主流** | 🌟 **推荐** | **硅基流动 (SiliconFlow)** | OpenAI 兼容 | `https://api.siliconflow.cn/v1` · 聚合 Qwen / DeepSeek 等多款高速开源模型 |
| **国内主流** | 🌟 **免费起步** | **智谱 AI (GLM)** | OpenAI 兼容 | `https://open.bigmodel.cn/api/paas/v4` · 提供 `glm-4-flash` 等免费/低价模型 |
| **国内主流** | 推荐 | **通义千问 (阿里云百炼)** | OpenAI 兼容 | `https://dashscope.aliyuncs.com/compatible-mode/v1` · 默认 `qwen-plus` |
| **国内主流** | 推荐 | **月之暗面 (Kimi)** | OpenAI 兼容 | `https://api.moonshot.cn/v1` · 长文本表现稳定，自动兼容 `kimi-k2.5` 固定温度 |
| **国内主流** | 推荐 | **火山方舟 (豆包)** | OpenAI 兼容 | `https://ark.cn-beijing.volces.com/api/v3` · Model ID 可填模型名或推理接入点 ID |
| **海外与聚合** | 🌟 **推荐** | **OpenAI** | OpenAI 兼容 | `https://api.openai.com/v1` · 支持 `gpt-4o-mini` / `gpt-4.1` / `o3` 等全系 |
| **海外与聚合** | 🌟 **原生协议** | **Anthropic Claude (原生)** | **Anthropic 原生** | `https://api.anthropic.com/v1` · 原生 `/v1/messages` 流式协议（非中转包装） |
| **海外与聚合** | 推荐 | **Google Gemini** | OpenAI 兼容 | `https://generativelanguage.googleapis.com/v1beta/openai` · 默认 `gemini-2.5-flash` |
| **海外与聚合** | 🌟 **多模型聚合** | **OpenRouter** | OpenAI 兼容 | `https://openrouter.ai/api/v1` · 一个 Key 畅调全球主流模型，支持浏览器跨域直连 |
| **海外与聚合** | 超高速 | **Groq** | OpenAI 兼容 | `https://api.groq.com/openai/v1` · 极低延迟流式输出 |
| **本地与自定义** | 🔒 **本地离线** | **本地 Ollama** | OpenAI 兼容 | `http://localhost:11434/v1` · 免 API Key，论文数据完全不出本机 |
| **本地与自定义** | 🔒 **本地离线** | **本地 LM Studio** | OpenAI 兼容 | `http://localhost:1234/v1` · 免 API Key，图形化本地模型服务 |
| **本地与自定义** | 灵活扩展 | **自定义 OpenAI 兼容中转** | OpenAI 兼容 | 可自由填写任意第三方 API 网关、企业内部模型网关或自建代理地址 |

---

<a id="features"></a>

## ⚙️ 版面解析引擎、文件支持与快捷键说明

### 1. 内置学术几何版面解析器亮点
无需下载数百 MB 的外部 Python 视觉模型，纯前端毫秒级完成高精度学术排版重构：
- **自适应双栏与首页分带 XY-Cut**：精准识别 ACM（首页三栏作者 + 双栏正文）、IEEE（罗马数字小型大写标题 `I. INTRODUCTION` + 字母子节）、NeurIPS / CVPR 及偏移装订线 arXiv 论文，严格遵循「跨栏前置元数据 → 左栏自上而下 → 右栏自上而下」阅读顺序。
- **噪音剥离与段落缝合**：自动过滤旋转的 `arXiv` 侧边水印、内页页眉页脚、流程图内部零散文字标签及实验表格纯数值单元格；智能修复行尾连字符断词（`trans-\nformer` → `transformer`），完整保留悬挂缩进参考文献与多级项目符号列表。
- **自定义领域术语表**：在设置面板支持按行填写专属术语映射（如 `Agent -> 智能体`），保障全文翻译术语前后统一。

### 2. 文件支持与数据存储说明

| 支持项 | 支持状态与详细说明 |
| :--- | :--- |
| **常规文字层学术 PDF（输入）** | ✅ **完美支持**：单栏、双栏、多栏作者首页、含复杂公式/多表/附录的各类会议、期刊与学位论文 PDF |
| **LaTeX 论文源码（输入）** | ✅ **完美支持**：单文件 `.tex`、Overleaf `.zip`、arXiv `.tar.gz`/`.tgz`/`.tar`/`.gz` 及本地源码文件夹，自动解析 `\input`、`.bib`、矢量 PDF 插图与 `tabular` 表格，支持「排版视图 / 查看源码」一键切换 |
| **无内嵌书签的 PDF（目录）** | ✅ **自动生成目录**：若 PDF 未内嵌大纲书签，自动扫描全文字号分布与多级编号构建可点击跳转的章节树 |
| **纯图片扫描版 PDF（无文字层）** | ⚠️ **仅支持阅读与高亮，不支持直接 AI 提取**：项目不内置 OCR 引擎；纯扫描件请先使用 Acrobat / ABBYY 等工具生成 OCR 文字层后再打开翻译 |
| **阅读报告导出（输出）** | ✅ 支持导出标准 **Markdown (`.md`)** 结构化文献精读笔记 |
| **原 PDF 文件安全性** | 🔒 **只读零破坏**：所有荧光笔高亮、段落译文与精读报告均按文件 `SHA-256` 存储在应用独立数据库中，绝不篡改原始 PDF 文件 |
| **本地缓存位置（桌面端）** | Windows 桌面端自动持久化于 `%APPDATA%\com.moonrisepdf.reader\moonrise_cache.sqlite`（二次打开同一篇论文毫秒级秒恢复全部已译段落与总结，零重复扣费） |

### 3. 常用快捷键一览

| 快捷键 / 操作 | 功能说明 |
| :--- | :--- |
| `Ctrl + O` | 打开本地 PDF / LaTeX 源码文件（也支持直接将 `.pdf` / `.tex` / `.zip` / `.tar.gz` 拖放到窗口任意位置） |
| `Ctrl + F` | 开启页内关键词高亮搜索 |
| `Ctrl + \` | 一键开启 / 收起右侧 AI 双语对照与精读侧边栏 |
| `Ctrl + 鼠标滚轮` | 以当前视口平滑缩放 PDF 页面（`50%` ~ `300%`） |
| `Esc` | 处于荧光笔或橡皮擦标注模式时，一键退出标注工具恢复正常划词选择 |

---

<a id="update"></a>

## 🚀 版本更新与自动推送说明

软件内置**可选的 GitHub Release 更新检测功能**（启动后后台静默检查，不阻塞阅读；可在设置弹窗底部随时关闭「启动时自动检查 GitHub 新版本更新」，也可对特定版本点击「跳过此版本」或手动点击「检查更新」）。

- **v0.2.3**
  - **LaTeX 论文源码原生导入（零外部依赖）**：支持直接导入单文件 `.tex`、Overleaf `.zip`、arXiv `.tar.gz`/`.tgz`/`.tar`/`.gz` 及本地 LaTeX 源码文件夹；自动展开 `\input`/`\include`、解析 `.bib`/`.bbl` 引用与 `\ref`/`\eqref` 交叉引用、直出 KaTeX 公式、渲染矢量 `.pdf` 与位图插图、转换 `tabular` 为响应式 Markdown 表格，并支持「排版视图 / 查看源码」一键切换。
  - **完全对齐 CC Switch 的 API 导入与多节点秒切**：支持一键粘贴或读取 `ccswitch://v1/import?...` 深度链接、CC Switch `settingsConfig` / Claude `settings.json`、Codex `config.toml`、`.env` 与 `curl` 命令并实时脱敏预览；支持 `Anthropic` 模式下 `Bearer` ↔ `x-api-key` 401/403 无感自动回退、Base URL 自动补齐 `/v1` 与实时请求地址预览，右侧栏底部支持一键弹出多节点切换菜单与 JSON 备份导入导出。
  - **左右对照体验升级**：新增清晰可拖拽的 `7px` 中间分隔条与拖拽手柄；左右任意一侧点击段落或卡片时自动精确对齐双方水平视线（同行齐平），并补充底部滚动缓冲避免页尾段落无法对齐。
- **v0.2.1**
  - **图表 1:1 高清原图裁切对照（零 Python 纯前端）**：自动识别论文中的 `Fig./Figure/图` 与 `Table/Tab./表` 区域，在「对照翻译」与「原版对照」中按原位置（插图在题注上方、表格在题注下方）1:1 嵌入高清原图。
  - **像素级自动裁白边与防串栏/防粘连**：支持双栏/跨栏/单栏严格分栏定位、跳过页眉与旋转 arXiv 水印、智能切分无正文间隔的上下叠放表图，并自动裁剪多余空白与过滤空框噪点。
  - **点击大图预览 & 三主题自适应**：点击任意插图或表格原图即可弹出全屏 Lightbox 大图预览（支持 `Esc` 或点击背景关闭）；表格支持深色反色/浅色正片叠底融合，插图保留自然色彩不负片反色。
- **v0.2.0**
  - **高精度学术版面解析全面升级**：新增双栏列隔离基线聚行、ACM 首页三栏作者分带隔离、IEEE 小型大写标题与字母子节支持、字符长度加权行字号（修复行内分式断段）、多表密集页字号抗漂移与双轨表格过滤、悬挂缩进参考文献防断裂。
  - **复杂多行公式高清原图直出**：自动聚合多行分式/积分/求和/双竖线范数公式包围盒，在「对照翻译」与「原版对照」中同步居中展示高清公式快照，并自适应浅色、护眼纸张与深色反色主题。
  - **WebView2 全局透明度渲染修复**：新增构建期 CSS 兼容降级插件，彻底消除 Tailwind v4 `color-mix(in oklab)` 在部分 Windows WebView2 环境下退化为实心色块的问题。
  - **推理模型温度自适应 & 更新推送弹窗**：自动兼容固定温度推理模型（`o1`/`o3`/`gpt-5`/`kimi-k2.5`/`deepseek-reasoner`），新增可选的新版本发布推送弹窗与空 API Key 前置友好提示。
- **v0.1.0**
  - 首发版本：支持虚拟分页 PDF 阅读、三套阅读主题、流式双语对照、文献精读整理、论文问答、14 种主流大模型预设接入、桌面端 SQLite 持久化缓存与在线网页版部署。

---

<a id="dev-guide"></a>

## 🛠️ 开发者指南（从源码运行与自动发版）

> 普通用户直接从 [Releases](https://github.com/zici233/MoonrisePDF/releases/latest) 下载安装即可，**无需阅读本节**。仅二次开发或自行本地编译需要以下环境。

### 1. 前端开发预览（仅需 Node.js 18+）

```bash
npm install
npm run dev
```

启动后浏览器访问 `http://localhost:1420` 即可调试完整阅读与版面解析功能。

### 2. 本地编译 Windows 原生 Tauri v2 桌面端

需先安装 Rust 工具链与 Visual Studio C++ 生成工具（安装时勾选「使用 C++ 的桌面开发」）：

```powershell
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools
```

安装完成后重启终端执行：

```bash
npm run tauri dev    # 启动原生 Windows 桌面开发窗口（支持热更新）
npm run tauri build  # 本地打包生成 NSIS (.exe) 与 MSI (.msi) 安装包
```

### 3. GitHub Actions 云端自动部署与发版

仓库已内置两条自动化工作流，无需在本地安装 Rust 即可云端发版：
- **自动更新在线网页版**（[`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)）：推送代码至 `main` 分支后自动构建并发布到 GitHub Pages。
- **自动构建并发布 Windows Release**（[`.github/workflows/release.yml`](./.github/workflows/release.yml)）：同步修改 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 版本号后，推送 `v*` 标签（如 `git tag v0.2.1 && git push origin v0.2.1`），GitHub 云端 Windows Runner 将自动编译 `.exe` / `.msi` 并发布至 GitHub Releases，旧版客户端将自动收到更新提示。

---

<a id="faq"></a>

## ❓ 常见问题（FAQ）

- **【🔥高频问题】Q：点击「拉取最新模型」报错 `401 Unauthorized: Missing bearer authentication in header` 怎么办？**
  - **A**：说明当前选中的厂商还没有填写 API Key。由于各厂商 API Key 是独立保存的，切换到新厂商（如 OpenAI、DeepSeek）后，请先在上方输入框填入该平台的有效 API Key，再点击拉取或测试连通性（`v0.2.0` 起未填必填密钥会直接给出中文提示）。

- **【🔥高频问题】Q：使用 `kimi-k2.5`、`o1` / `o3`、`deepseek-reasoner` 等思考/推理模型时报 `400 invalid temperature: only 1 is allowed`？**
  - **A**：升级至 **`v0.2.0` 及以上版本**即可（网页版刷新页面即生效）。新版本已针对所有固定温度模型自动省略 `temperature` 参数，并对任何返回 `400 temperature` 错误的新模型自动无感重试。

- **【🔥高频问题】Q：为什么在网页版（或本地浏览器预览）填好的 API Key 和翻译缓存，打开桌面端 `.exe` 后看不到了？**
  - **A**：**网页版与原生桌面端的数据存储是完全隔离的**：
    - 在线网页版的数据存在你当前浏览器的 `localStorage` 中；
    - Windows 原生桌面端使用独立的 WebView2 数据目录与本地 `%APPDATA%\com.moonrisepdf.reader\moonrise_cache.sqlite` 数据库。切换到桌面端后重新填入一次 API Key 即可长期稳定保存。

- **Q：升级新版本后，之前打开过的论文为什么还是旧的段落切分效果？**
  - **A**：软件会按 PDF 文件的 `SHA-256` 自动恢复本地历史译文缓存。若想用新版版面引擎重新翻译当前页，点击右侧翻译栏右上角的 **🔄 刷新（强制重新翻译本页）** 按钮即可立即刷新并覆盖缓存。

- **Q：在线网页版测试连通性失败，但在桌面端正常是怎么回事？**
  - **A**：在线网页版由浏览器直接向模型接口发起 `fetch` 请求，受浏览器 **CORS（跨域资源共享）** 安全策略限制（DeepSeek、OpenAI、OpenRouter、硅基流动、Anthropic 等支持浏览器直连的厂商可正常使用；部分不支持跨域的中转站或未设置 `OLLAMA_ORIGINS=*` 的本地 Ollama 会被浏览器拦截）。遇到跨域限制时，请直接使用无任何跨域限制的 **Windows 原生桌面端**。

- **Q：打开纯扫描版 PDF 可以翻译吗？**
  - **A**：纯图片扫描件没有内嵌 PDF 文字层，软件可以正常作为阅读器浏览、缩放和用荧光笔框选标注，但无法直接提取文字进行翻译。建议先用 Adobe Acrobat Pro、ABBYY FineReader 等工具对扫描件做一次 OCR 生成文字层后再用 MoonrisePDF 打开。
