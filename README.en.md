# MD Slides · Write Slides in Markdown

> **In one sentence: one `.md` file is a whole slide deck.** The same `.md` flows into an A4 printable document and splits into full-screen slides on `---`. Markdown is always the single source of truth; an optional `<name>_layout.json` stores only the coordinates, annotations and effects you adjusted by hand.

[简体中文](README.md) · English

MD Slides is a local desktop app for authoring slides in Markdown. Split pages with `---`, preview live, present, and export entirely offline. Delete the layout file and your slides still work.

## Highlights

- **Full Markdown/GFM**: headings, emphasis, task lists, blockquotes, tables, highlighted code, KaTeX math, Mermaid diagrams, images, GIF and raw HTML `<video>`
- **Editor typography drives pagination**: the editor's font size and line height scale proportionally into the slide preview and A4 print layout, so you can see directly whether content overflows a slide and decide where to insert `---`
- **Drag-to-freeze layout**: move and proportionally resize content blocks, tables, diagrams and videos; shapes, arrows, text and free images; element animations and speaker notes; unlimited off-canvas parking plus a "bring back to canvas" action
- **Editing**: find/replace, undo/redo, clipboard image paste, Excel-to-Markdown table paste, asset manager (unused cleanup + missing image/video relinking), slide reorder/duplicate/delete; cursor-anchored wheel zoom, slider/input zoom, fit-width and empty-area panning in the preview (wheel zoom and drag panning in the A4 preview too)
- **Presenting**: full screen, slide-out toolbar (pointer/pen/laser/timer/page jump), presenter view with notes and next-slide thumbnail, display swap
- **Export**: PPTX (with embedded playable mp4), PDF (raster or selectable vector text), A4 print PDF, static HTML, per-slide PNG and project ZIP; import PPTX back to Markdown + layout
- **UI**: Chinese, English and Japanese; dark/light app theme; six slide palettes and four fonts (saved in frontmatter, shared by preview/presentation/export)

## Build from source

Requires Node.js 20+, pnpm, Rust stable (plus Visual Studio Build Tools and WebView2 Runtime on Windows). Run from the project root:

```bash
pnpm install
pnpm tauri dev               # development
pnpm typecheck && pnpm test  # type check + unit tests
pnpm tauri build --no-bundle # portable exe: src-tauri/target/release/md-slides.exe
```

`examples/demo/demo.md` (Chinese) and `examples/demo/demo.en.md` (English) each double as the manual, a Markdown syntax tutorial and a 15-slide demo deck, sharing self-drawn / CC0 sample assets in `examples/demo/demo_assets/`.

## Downloads & License

- Prebuilt Windows binaries: [Releases](https://github.com/zhuge000/md-slides/releases)
- License: MIT, see [LICENSE](LICENSE). Sample assets are self-drawn or CC0 public domain.

## Platform support

Built on Tauri 2, Windows, macOS and Linux are all supported; current release status:

| Platform | Status | Notes |
| --- | --- | --- |
| Windows 11 x64 | Available | Portable `md-slides.exe` in [Releases](https://github.com/zhuge000/md-slides/releases); requires WebView2 Runtime (usually preinstalled on Windows 11) |
| macOS | Build pending | No prebuilt package yet; follow "Build from source" above to build locally |
| Linux | Build pending | No prebuilt package yet; follow "Build from source" above (requires Tauri's system WebKit dependencies) |

Open an issue if you would like a macOS / Linux prebuilt release.

## Author

- Author: 朱戈 (Zhu Ge) · Email: wychs@163.com
- Developed: 2026-12-25 · Current version: 20261225
