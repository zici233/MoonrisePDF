# MoonrisePDF

简约高效的 Windows 学术 PDF 阅读器（**Tauri v2 + Rust + React + TypeScript + PDF.js**）。

- **日常纯净阅读**：默认隐藏 AI 侧边栏，虚拟分页低内存渲染、目录大纲、页内搜索、`Ctrl + 滚轮` 缩放、浅色/护眼纸张/深色三主题切换，支持 Windows `.pdf` 文件关联双击打开。
- **右侧流式双语对照（范式 A）**：内置几何版面解析器（过滤页眉页脚与侧边水印、自动识别双栏阅读顺序、修复连字符断词、公式块高清原图裁剪），右侧边栏流式展示 Markdown + KaTeX 译文，支持左右段落悬停/点击双向高亮联动。
- **一键文献整理 & 论文问答**：自动提取高密度论文章节，生成结构化精读报告（核心贡献、背景、方法、实验、局限性与专有名词对照表）并一键导出 Markdown；支持划选 PDF 段落即时提问。
- **多厂商模型接入 + 本地持久化缓存**：内置 **14 种主流厂商**一键预设（DeepSeek、智谱 GLM、通义千问、Kimi、火山方舟豆包、硅基流动、OpenAI、Anthropic Claude 原生协议、Google Gemini、OpenRouter、Groq、本地 Ollama / LM Studio 及自定义中转），支持各厂商独立保存 API Key 与一键连通性测试；按文件 SHA-256 持久化缓存译文与文献整理结果（桌面端使用 Rust SQLite，浏览器预览模式使用 localStorage）。

## 快速启动

### 1. 浏览器开发预览（仅需 Node.js，立即可用）
```bash
npm install
npm run dev
```
打开 `http://localhost:1420` 即可体验完整的 PDF 阅读、版面解析、右侧流式对照翻译与一键文献整理功能。

### 2. 编译运行 Windows 原生 Tauri v2 桌面端
如需编译原生 Windows `.exe` / `.msi` 安装包（极简 ~10MB 体积、原生 Rust 无跨域流式请求与 SQLite 缓存），需先安装 Rust 与 Visual Studio C++ 生成工具：

```powershell
# 1. 安装 Rust 工具链
winget install Rustlang.Rustup

# 2. 安装 Visual Studio C++ Build Tools（勾选“使用 C++ 的桌面开发”）
winget install Microsoft.VisualStudio.2022.BuildTools
```

安装完成后重启终端，执行：
```bash
npm run tauri dev    # 启动原生 Windows 桌面开发窗口
npm run tauri build  # 打包 Windows NSIS / MSI 安装包
```

## 快捷键
- `Ctrl + O`：打开本地 PDF 文件（或直接拖放 PDF 到窗口）
- `Ctrl + F`：页内高亮搜索
- `Ctrl + \`：一键开启 / 关闭右侧 AI 对照翻译边栏
- `Ctrl + 滚轮`：平滑缩放页面
