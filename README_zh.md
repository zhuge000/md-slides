# MD Slides · 既是简约的 Markdown 也是时尚的幻灯片

> **一份 `.md` 就是一套幻灯片。** 同一份 `.md`，既能按 A4 流式打印成文档，也能按 `---` 分页全屏放映；内容和排版的主来源永远是 Markdown，可选的 `<文件名>_layout.json` 只记录你手动调整过的坐标、标注与动效。

[English](README.md) · 简体中文

- MD Slides 是一个完全本地的桌面应用：左边写 Markdown，右边实时预览，用独占一行的 `---` 分页，放映、演讲者视图、导出全部离线完成，无需账号、云端或联网。删掉布局文件，幻灯片照样能放。
- 不懂Markdown语法没关系，直接有按钮调格式，还有说明文档既是软件功能说明，又是基础语法教程
- 支持图片、视频直接复制粘贴插入，自动生成对应保存目录。
- 流式排版的Markdown不方便演示，就用右侧所见即所得的幻灯片预览排版窗口，可以添加常用标注与动画效果
- 想打印也可以导出幻灯片尺寸或A4尺寸的内容

不想看代码可马上下载直接运行的exe文件：

[前往 Releases 下载最新版本](https://github.com/zhuge000/md-slides/releases/latest)



## 界面与动图演示

![基本功能演示（英文界面）](.github/imgs/demo1_en.gif)

*基本功能：左侧写 Markdown、右侧实时预览，`---` 分页，一键放映（英文界面录制，中文界面操作完全一致）。*

| 亮色主题（英文界面）                                | 暗色主题（英文界面）                               |
| ----------------------------------------- | ---------------------------------------- |
| ![英文亮色主题](.github/imgs/main_light_en.png) | ![英文暗色主题](.github/imgs/main_dark_en.png) |

| 亮色主题（中文界面）                                | 暗色主题（中文界面）                               |
| ----------------------------------------- | ---------------------------------------- |
| ![中文亮色主题](.github/imgs/main_light_cn.png) | ![中文暗色主题](.github/imgs/main_dark_cn.png) |

### 明暗界面与幻灯片主题切换

![明暗界面与幻灯片主题切换](.github/imgs/demo2_theme_swich_en.gif)

### 添加文字标注

![添加文字标注](.github/imgs/demo3_addannotate_en.gif)

### 界面语言切换

![界面语言切换](.github/imgs/demo3_language_swich_en.gif)

### 导出选项

中文版：

![中文版导出选项](.github/imgs/demo4_export_cn.gif)

英文版：

![英文版导出选项](.github/imgs/demo4_export_en.gif)

### 全屏放映

![全屏放映](.github/imgs/demo5_present_en.gif)

## 特性

- **Markdown 全语法**：标题、强调、删除线、任务列表、引用、链接、GFM 表格、围栏代码块高亮、KaTeX 公式、Mermaid 流程图、图片与 GIF、原始 HTML `<video>`
- **不懂语法也能排版**：MD 窗口顶部工具栏一键插入标题、加粗/斜体/删除线/下划线、链接、引用、列表、任务列表、代码块（可切换语言）与文字颜色；编辑模式 / 自动预览模式随时切换
- **MD 字号与分页判断**：编辑器字号/行距同时按等比作用于幻灯片预览与 A4 打印排版；放大 MD 字号即可直接看到幻灯片内容是否超出页面，据此决定在哪里插入 `---` 分页；内容过密时会自动等比缩放并提示拆分，不会悄悄裁掉
- **画布排版（可选）**：拖动内容块/表格/流程图/视频固定坐标、等比缩放，形状/箭头/文字/自由图片标注，元素动效与动画顺序，演讲者备注；可直接编辑内容块的 Markdown 并写回源文件；画布外可自由临时停放（放映与导出按画布裁剪），越出画布的选中元素可一键「回到画布」
- **编辑体验与可靠性**：查找替换、撤销重做与历史面板、剪贴板图片粘贴、Excel 表格粘贴转 Markdown、资源管理（未引用清理 + 缺失图片/视频检查与重链）、页面栏排序/复制/删除、自动保存与失败重试及备份快照恢复、外部修改检测；预览支持以鼠标为中心滚轮缩放、滑杆/百分比输入、适应窗口与按住空白区平移，A4 预览支持滚轮缩放与按住页面拖动平移
- **放映**：全屏、四边滑出工具栏（鼠标状态/画笔/激光笔/计时/页码跳转，支持 `G` / `Home` / `End` 快捷键）、元素动效（appear / fade / flyIn / wipe / zoom，click / after / with 触发）与可排序动画步骤、演讲者视图（双屏自动识别、备注、下一页缩略图、计时）、内外屏交换
- **导出与导入**：PPTX（含内嵌可播放 mp4）、幻灯片尺寸 PDF（高清光栅或可选中可搜索的矢量文字）、A4 打印 PDF、静态 HTML、逐页 PNG、项目 ZIP；支持导入 PPTX、DOCX、PDF 反向生成 Markdown + 布局
- **界面与多语言可扩展**：明暗主题、6 套幻灯片配色 + 4 种字体（写回 frontmatter，预览/放映/导出统一）；界面文案集中在 `src/i18n/locales/` 下的 JSON 字典中，目前内置中文 / English / 日本語，并以中文为基准在编译期校验键完整性——新增界面语言只需补一份同键 JSON 并注册到语言列表

## 快速开始

懒得配置和运行源码的朋友有福了：  
直接下载发布页的exe文件，只有15MB，绿色软件双击打开即用，可新建md文件也可以导入演示文档（demo.md），演示文档就是使用说明。

[前往 Releases 下载最新版本](https://github.com/zhuge000/md-slides/releases/latest)

---

下面是从源码运行或自行构建的步骤。需要 Node.js 20+、pnpm、Rust 稳定版，Windows 另需 Visual Studio Build Tools 与 WebView2 Runtime。务必先进入项目根目录，否则 `pnpm tauri dev` 会报 `Command "tauri" not found`：

```bash
cd path/to/md-slides         # 进入克隆后的项目根目录
pnpm install
pnpm tauri dev               # 开发运行
pnpm typecheck && pnpm test  # 类型检查 + 单元测试
pnpm tauri build --no-bundle # Windows 免安装 exe：src-tauri/target/release/md-slides.exe
```

`examples/demo/demo.md`（中文）和 `examples/demo/demo_en.md`（English）既是软件说明书、Markdown 语法教程，也是各 15 页的演示文稿；两者共用 `examples/demo/demo_assets/` 下的示例图片、GIF 与 CC0 视频。

## 下载与许可

- 预编译版本见 [Releases](https://github.com/zhuge000/md-slides/releases)（Windows 11 x64 免安装 `md-slides.exe`）
- 许可：MIT，见 [LICENSE](LICENSE)。示例图片/GIF/视频为自绘或 CC0 公共领域素材。

## 平台支持

基于 Tauri 2，Windows、macOS、Linux 三个桌面平台均可支持；当前发布进度如下：

| 平台             | 状态  | 说明                                                                                                              |
| -------------- | --- | --------------------------------------------------------------------------------------------------------------- |
| Windows 11 x64 | 已发布 | 免安装 `md-slides.exe`，见 [Releases](https://github.com/zhuge000/md-slides/releases)；需 WebView2 Runtime（Win11 通常自带） |
| macOS          | 待构建 | 暂未提供预编译包，可参照上方「快速开始」在本地自行构建                                                                                     |
| Linux          | 待构建 | 暂未提供预编译包，可参照上方「快速开始」在本地自行构建（需 Tauri 所需的系统 WebKit 等依赖）                                                           |

如需要 macOS / Linux 预编译版本，欢迎在 Issues 留言反馈。

## 作者

- 作者：朱戈 · 邮箱：<wychs@163.com>
- 开发时间：2026-12-25 · 当前版本：20261230
