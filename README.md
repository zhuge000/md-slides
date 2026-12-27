# MD Slides · 用 Markdown 写幻灯片

> **一份 `.md` 就是一套幻灯片。** 同一份 `.md`，既能按 A4 流式打印成文档，也能按 `---` 分页全屏放映；内容和排版的主来源永远是 Markdown，可选的 `<文件名>_layout.json` 只记录你手动调整过的坐标、标注与动效。

[English](README.en.md) · 简体中文

MD Slides 是一个本地桌面应用：左边写 Markdown，右边实时预览，独占一行的 `---` 分页，放映、演讲者视图、导出全部离线完成。删掉布局文件，幻灯片照样能放。

## 特性

- **Markdown 全语法**：标题、强调、列表/任务列表、引用、链接、GFM 表格、围栏代码块高亮、KaTeX 公式、Mermaid 流程图、图片与 GIF、原始 HTML `<video>`
- **MD 字号与分页判断**：编辑器字号/行距同时按等比作用于幻灯片预览与 A4 打印排版；放大 MD 字号即可直接看到幻灯片内容是否超出页面，据此决定在哪里插入 `---` 分页
- **画布排版**：拖动内容块/表格/流程图/视频固定坐标、等比缩放、形状/箭头/文字/自由图片标注、元素动效与动画顺序、演讲者备注；画布外可自由临时停放（放映与导出按画布裁剪），越出画布的选中元素可一键「回到画布」
- **编辑体验**：查找替换、撤销重做、剪贴板图片粘贴、Excel 表格粘贴转 Markdown、资源管理（未引用清理 + 缺失图片/视频检查与重链）、页面栏排序/复制/删除；预览支持以鼠标为中心滚轮缩放、滑杆/百分比输入、适应窗口与按住空白区平移，A4 预览支持滚轮缩放与按住页面拖动平移
- **放映**：全屏、四边滑出工具栏（指针/画笔/激光笔/计时/页码跳转）、演讲者视图（双屏自动识别、备注、下一页缩略图、计时）、内外屏交换
- **导出**：PPTX（含内嵌可播放 mp4）、PDF（光栅或矢量文字）、A4 打印 PDF、静态 HTML、逐页 PNG、项目 ZIP；支持导入 PPTX 反向生成 Markdown + 布局
- **界面**：中文 / English / 日本語 三语切换，明暗主题，6 套幻灯片配色 + 4 种字体（写回 frontmatter，预览/放映/导出统一）

## 快速开始

需要 Node.js 20+、pnpm、Rust 稳定版，Windows 另需 Visual Studio Build Tools 与 WebView2 Runtime。务必先进入项目根目录，否则 `pnpm tauri dev` 会报 `Command "tauri" not found`：

```bash
cd path/to/md-slides         # 进入克隆后的项目根目录
pnpm install
pnpm tauri dev               # 开发运行
pnpm typecheck && pnpm test  # 类型检查 + 单元测试
pnpm tauri build --no-bundle # Windows 免安装 exe：src-tauri/target/release/md-slides.exe
```

`examples/demo/demo.md`（中文）和 `examples/demo/demo.en.md`（English）既是软件说明书、Markdown 语法教程，也是各 15 页的演示文稿；两者共用 `examples/demo/demo_assets/` 下的示例图片、GIF 与 CC0 视频。

## 下载与许可

- 预编译版本见 [Releases](https://github.com/zhuge000/md-slides/releases)（Windows 11 x64 免安装 `md-slides.exe`）
- 许可：MIT，见 [LICENSE](LICENSE)。示例图片/GIF/视频为自绘或 CC0 公共领域素材。

## 平台支持

基于 Tauri 2，Windows、macOS、Linux 三个桌面平台均可支持；当前发布进度如下：

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| Windows 11 x64 | 已发布 | 免安装 `md-slides.exe`，见 [Releases](https://github.com/zhuge000/md-slides/releases)；需 WebView2 Runtime（Win11 通常自带） |
| macOS | 待构建 | 暂未提供预编译包，可参照上方「快速开始」在本地自行构建 |
| Linux | 待构建 | 暂未提供预编译包，可参照上方「快速开始」在本地自行构建（需 Tauri 所需的系统 WebKit 等依赖） |

如需要 macOS / Linux 预编译版本，欢迎在 Issues 留言反馈。

## 作者

- 作者：朱戈 · 邮箱：wychs@163.com
- 开发时间：2026-12-25 · 当前版本：20261225
