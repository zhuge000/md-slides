# MD Slides · Clean Markdown, Stylish Slides

> **One `.md` file is one slide deck.** The same `.md` flows into an A4 printable document and splits into full-screen slides on `---`. Markdown is always the single source of truth; an optional `<name>_layout.json` stores only the coordinates, annotations and effects you adjusted by hand.

[简体中文](README_zh.md) · English

- MD Slides is a completely local desktop app: write Markdown on the left, see a live slide preview on the right, split slides with `---` on its own line, and present or export entirely offline — no account, no cloud, no internet needed. Delete the layout file and your slides still work.
- New to Markdown? Use the formatting buttons — the built-in demo deck doubles as a feature guide and a basic syntax tutorial.
- Paste images and videos straight into the Markdown pane; they are saved automatically into the matching assets folder.
- When plain flow layout isn't enough for presenting, use the WYSIWYG slide preview to drag elements, add annotations and animations.
- Need to print? Export either full-slide pages or an A4 document.

Don't want to set up or build from source? Download the ready-to-run EXE:

[Download the latest release](https://github.com/zhuge000/md-slides/releases/latest)

## Interface & animated demos

![Basic feature demo (English UI)](.github/imgs/demo1_en.gif)

*Basics: write Markdown on the left, live preview on the right, `---` for page breaks, one-click presentation (recorded with the English UI; the Chinese UI works identically).*

| Light theme (English UI)                                | Dark theme (English UI)                               |
| ----------------------------------------- | ---------------------------------------- |
| ![English light theme](.github/imgs/main_light_en.png) | ![English dark theme](.github/imgs/main_dark_en.png) |

| Light theme (Chinese UI)                                | Dark theme (Chinese UI)                               |
| ----------------------------------------- | ---------------------------------------- |
| ![Chinese light theme](.github/imgs/main_light_cn.png) | ![Chinese dark theme](.github/imgs/main_dark_cn.png) |

### App theme & slide palette switching

![App theme and slide palette switching](.github/imgs/demo2_theme_swich_en.gif)

### Adding text annotations

![Adding text annotations](.github/imgs/demo3_addannotate_en.gif)

### Switching UI language

![Switching UI language](.github/imgs/demo3_language_swich_en.gif)

### Export options

Chinese UI:

![Export options in Chinese](.github/imgs/demo4_export_cn.gif)

English UI:

![Export options in English](.github/imgs/demo4_export_en.gif)

### Full-screen presenting

![Full-screen presentation](.github/imgs/demo5_present_en.gif)

## Features

- **Full Markdown & GFM**: headings, emphasis, strikethrough, task lists, blockquotes, links, GFM tables, highlighted fenced code, KaTeX math, Mermaid diagrams, images and GIFs, raw HTML `<video>`
- **No Markdown knowledge needed**: the MD pane's formatting toolbar inserts headings, bold/italic/strikethrough/underline, links, quotes, lists, task lists, code blocks with language switching, and text colors with one click; switch between plain editing and live-preview modes at any time
- **Typography drives pagination**: the editor's font size and line height scale proportionally into the slide preview and A4 print layout, so you can see directly whether content overflows a slide and decide where to insert `---`; dense slides auto-scale with an overflow hint instead of silently clipping
- **Drag-to-freeze layout (optional)**: drag content blocks, tables, diagrams and videos to fix their coordinates and resize them proportionally; add shapes, arrows, text and free images; element effects and animation order; speaker notes; edit a content block's Markdown in place and write it back to the source; park elements freely outside the canvas (cropped on presentation/export) and bring selected out-of-canvas elements back with one click
- **Editing & reliability**: find/replace, undo/redo with history panel, clipboard image and video paste, Excel-to-Markdown table paste, asset manager (clean unused files + check and relink missing images/videos), slide reorder/duplicate/delete, auto-save with retry and backup snapshot restore, external-change detection; preview supports cursor-anchored wheel zoom, slider/percentage input, fit-to-window and empty-area panning, and the A4 preview supports wheel zoom and drag panning
- **Presenting**: full screen, four-edge slide-out toolbar (pointer/pen/laser/timer/page jump, `G` / `Home` / `End` shortcuts), element animations (appear / fade / flyIn / wipe / zoom; click / after / with triggers) with a reorderable animation step list, dual-screen presenter view (automatic display detection, notes, next-slide thumbnail, timer), inner/outer display swap
- **Export & import**: PPTX (with embedded playable mp4), slide-size PDF (high-res raster or selectable, searchable vector text), A4 print PDF, static HTML, per-slide PNG, project ZIP; import PPTX, DOCX, PDF back into Markdown + layout
- **UI & extensible localization**: light/dark app theme, six slide palettes and four fonts (saved in frontmatter, shared by preview/presentation/export); all interface strings live in JSON dictionaries under `src/i18n/locales/`, currently with Chinese / English / 日本語 built in and compile-time key checking against the Chinese baseline — adding another UI language only requires a matching JSON dictionary and registering it

## Quick start

Don't feel like configuring or building from source? Download the portable EXE from the Releases page — only 15 MB, double-click to run with no installation. You can create a new `.md` file or open the bundled demo (`demo.md`), which is itself the user guide.

[Download the latest release](https://github.com/zhuge000/md-slides/releases/latest)

---

The steps below are for running or building from source. Requires Node.js 20+, pnpm, Rust stable (plus Visual Studio Build Tools and WebView2 Runtime on Windows). Be sure to enter the project root first, otherwise `pnpm tauri dev` fails with `Command "tauri" not found`:

```bash
cd path/to/md-slides         # enter the cloned project root
pnpm install
pnpm tauri dev               # development run
pnpm typecheck && pnpm test  # type check + unit tests
pnpm tauri build --no-bundle # portable exe: src-tauri/target/release/md-slides.exe
```

`examples/demo/demo.md` (Chinese) and `examples/demo/demo_en.md` (English) each double as the feature manual, a Markdown syntax tutorial and a 15-slide demo deck, sharing sample images, GIFs and CC0 videos in `examples/demo/demo_assets/`.

## Downloads & License

- Prebuilt binaries: [Releases](https://github.com/zhuge000/md-slides/releases) (portable `md-slides.exe` for Windows 11 x64)
- License: MIT, see [LICENSE](LICENSE). Sample images/GIFs/videos are self-drawn or CC0 public domain.

## Platform support

Built on Tauri 2, Windows, macOS and Linux are all supported; current release status:

| Platform | Status | Notes |
| --- | --- | --- |
| Windows 11 x64 | Available | Portable `md-slides.exe` in [Releases](https://github.com/zhuge000/md-slides/releases); requires WebView2 Runtime (usually preinstalled on Windows 11) |
| macOS | Build pending | No prebuilt package yet; follow "Quick start" above to build locally |
| Linux | Build pending | No prebuilt package yet; follow "Quick start" above to build locally (requires Tauri's system WebKit dependencies) |

If you would like a macOS / Linux prebuilt release, please leave a comment in Issues.

## Author

- Author: 朱戈 (Zhu Ge) · Email: <wychs@163.com>
- Developed: 2026-12-25 · Current version: 20261230
