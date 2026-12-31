# MoonrisePDF

简约高效的学术 PDF 阅读与 AI 辅助精读工具（**Tauri v2 + Rust + React + TypeScript + PDF.js**）。

- **Windows 桌面端**：前往 [GitHub Releases](https://github.com/zici233/MoonrisePDF/releases/latest) 下载安装包
- **在线网页版**：https://zici233.github.io/MoonrisePDF/

---

## 核心特性

- **日常纯净阅读**：默认隐藏 AI 侧边栏，虚拟分页低内存渲染、目录大纲（支持自动章节识别）、页内搜索高亮、`Ctrl + 滚轮` 平滑缩放、浅色 / 护眼纸张 / 深色三主题切换。
- **双语对照与仿真排版翻译**：内置几何版面解析器（自动过滤页眉页脚与侧边水印、识别单/双栏阅读顺序、修复连字符断词、公式块高清原图裁剪），支持右侧流式 Markdown + KaTeX 译文与仿真排版视图，左右段落悬停/点击双向高亮联动。
- **模块化一键文献精读 & 论文问答**：内置结构化论文精读模板（可按需勾选速览、研究背景、方法、实验结果、局限性等维度），支持一键导出 Markdown；支持划选 PDF 段落即时提问。
- **14 种主流模型一键接入**：内置 DeepSeek、智谱 GLM、通义千问、Kimi、火山方舟豆包、硅基流动、OpenAI、Anthropic Claude 原生协议、Google Gemini、OpenRouter、Groq、本地 Ollama / LM Studio 及自定义中转，支持各厂商独立保存 API Key 与一键连通性测试。

---


## 开发者指南

仅在需要二次开发或本地调试时才需要配置以下环境。

### 1. 前端开发预览（仅需 Node.js）

```bash
npm install
npm run dev
```

启动后访问 `http://localhost:1420`。

### 2. 本地编译 Windows 原生桌面端

需先安装 Rust 工具链与 Visual Studio C++ 生成工具（勾选“使用 C++ 的桌面开发”）：

```powershell
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools
```

安装完成后重启终端：

```bash
npm run tauri dev    # 启动原生桌面开发窗口
npm run tauri build  # 本地打包 NSIS (.exe) / MSI (.msi) 安装包
```

### 3. 自动发布新版本（GitHub Actions）

项目已配置 `.github/workflows/deploy.yml` 与 `.github/workflows/release.yml`：
- 推送到 `main` 分支：自动构建并更新 GitHub Pages 网页版。
- 推送 `v*` 版本标签（例如 `git tag v0.1.1 && git push origin v0.1.1`）：自动在云端 Windows 环境编译 `.exe` / `.msi` 并发布到 GitHub Releases。
