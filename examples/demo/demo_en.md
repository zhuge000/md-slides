---
title: MD Slides · Demo & Syntax Tutorial
theme: ocean
aspect: 16:9
font: sans
---

# Getting started & basics

## MD Slides

**Write slides in Markdown, override the layout when you need to, export to any format.**

Edit on the left, preview on the right. This `demo_en.md` is at once a product introduction, a Markdown syntax tutorial, and a real presentation deck.

New to Markdown? Use the buttons in the MD pane's top toolbar to apply formatting without memorizing syntax.

The MD pane offers an editing mode and a live-preview mode for hand-written editing and instant preview.

---

## 01 · Page breaks & metadata

A `---` on its own line starts a new slide; YAML wrapped in `---` at the top is metadata.

| Field | Purpose |
| --- | --- |
| `title` | Window title and slide list |
| `theme` | Slide color palette |
| `aspect` | `16:9` or `4:3` canvas |
| `font` | Font scheme |
| `hiddenSlides` | 1-based hidden slide numbers (e.g. `[2, 5]`); hidden slides are excluded from presentation and export but remain editable in the MD window and dimmed in preview |

> The slide list supports single/Galaxy thumbnail views, chapter folding, drag-reordering, duplication, deletion and hiding; `Ctrl+Z` undoes, `Ctrl+Y` redoes.

---

## 02 · Headings & emphasis

`#` marks a chapter (grouping only, never rendered on a slide), `##` is the slide title, and `###`–`######` are in-slide headings; inline `**bold**`, `*italic*`, `~~strikethrough~~`. The MD pane folds both `#` chapters and `##` pages, and Galaxy chapter folding can be linked to the MD window.

### This is a level-three heading

This line has **bold**, *italic* and ~~strikethrough~~ — what you write is what you get.

The top bar switches the app's light/dark theme and the UI language (中文 / English / 日本語 built in; add more by providing a matching JSON dictionary under `src/i18n/locales/`); the slide palette itself comes from frontmatter.

---

## 03 · Lists & task lists

`-` for unordered, `1.` for ordered, two-space indents for nesting, `- [x]` for tasks:

- Live preview: type a character and the right pane reflows instantly
- Editor tools: find & replace, code-block language, paste images
- Optional powers
  - A matching `_layout.json` overrides only slides you position by hand
  - Every other slide stays in automatic Markdown flow

1. Open a `.md` file
2. Drag content in the preview
3. Present or export

- [x] GFM supported
- [ ] Use the font size control in the MD pane to fit content that overflows a slide

---

## 04 · Quotes, links & inline code

`>` makes a quote, `[text](url)` a link, backticks wrap `inline code`.

> All content comes from `.md`; `_layout.json` only stores coordinates, annotations, effects and notes. Delete it and the deck still renders and presents fine.

Inline math works here too: $E = mc^2$. The resource manager shows every image and media file referenced by the project.

---

# Charts & media

## 05 · Fenced code & highlighting

Three backticks plus a language name open a fenced block; both editor and slides highlight it:

```ts
export function hello(name: string): string {
  return `hello, ${name}`;
}
```

```python
def greet(name):   # define a function
    print("hi", name)
```

> The editor toolbar can change the code language; the dark theme uses its own syntax colors, independent of the slide palette.

---

## 06 · GFM tables

Pipes plus a `| --- |` separator row make a table; `:---:` alignment works too.

| Feature | Where | Notes |
| --- | --- | --- |
| Present | Top bar ▶ | Toolbar slides in from any of the four edges; right-click also reveals it |
| Presenter view | Top-bar checkbox | Notes on a second screen; swap internal/external displays |
| Export ▾ | Top bar | PPTX / PDF / HTML / PNG / ZIP / A4 print |
| Import PPTX | Top bar | Converts text, images and tables back to Markdown + layout |

Drag a table in the preview (or select it and drag a corner) to freeze this slide's layout and write the coordinates into `_layout.json`.

---

## 07 · Math with KaTeX

Use `$...$` inline and `$$...$$` for a display block; KaTeX renders both.

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$






When exporting PDF, PNG or PPTX, formulas are rasterized or drawn as vectors along with the slide — no network needed.

---

## 08 · Mermaid diagrams

```mermaid
flowchart LR
  MD[demo.md] --> MERGE[Compose slide scene]
  JSON[demo_layout.json] --> MERGE
  MERGE --> CANVAS[Edit canvas]
  MERGE --> PLAY[Presentation & presenter view]
  MERGE --> PPTX[Export PPTX / PDF / HTML]
```

The diagram block can be dragged as a whole and resized proportionally from its corners; the shapes themselves always come from this Markdown snippet.

---

## 09 · Images & animation

`![alt](relative/path)` inserts an image; paths are relative to the `.md` file, with assets in the matching `_assets/` folder.

![Architecture diagram](demo_assets/arch.png)

![Bar chart](demo_assets/2.png)

![Animated GIF](demo_assets/motion.gif)








Drag an image to promote it into a free element, then move, rotate or crop it; the element stays linked to its original Markdown image.

---

## 10 · Raw HTML & video

Markdown accepts raw HTML: `<video>` becomes a playable clip and relative addresses resolve to project assets.

<video src="demo_assets/video.mp4" controls width="480"></video>

<video src="demo_assets/video_silent.mp4" controls width="480"></video>

> The first clip has an audio track, the second is silent. **Leave a blank line between `<video>` tags** so each one can be dragged and resized independently in the preview; the two clips on this slide are arranged side by side in `demo_layout.json` — try dragging one. Tip: if the preview does not follow your Markdown edits, the slide may be frozen — use "Re-flow from Markdown" in the preview toolbar.

---

# Advanced & export

## 11 · Frozen layout & annotations

A slide you drag becomes "frozen": the layout file stores coordinates and annotations, never the Markdown text.

- Dragging a content block freezes the whole page's coordinates (`boxes`)
- The annotation toolbar adds shapes, arrows, text and free images (`elements`)
- The animation-order panel controls entrance order (`anim` / `animOrder`)
- Notes appear only in presenter view (`notes`)

> This English demo ships without a `_layout.json`, so every page here is pure automatic Markdown layout. The Chinese `demo.md` demonstrates frozen coordinates and annotations on slides 11 and 12.

---

## 12 · Effects, notes & presenting

Element effects support appear / fade / flyIn / wipe / zoom, triggered by click / after / with.

> Use `←` `→` or Space to advance, `Esc` to quit; move the pointer to any screen edge to slide out the toolbar (pointer, pen, laser pointer and timer), or right-click.

Presenter view is off by default; only with two displays and the top-bar checkbox checked does the second window open, and a single button swaps the displays if they were detected the wrong way round.

---

## 13 · Export, print & import

| What you want | Which feature |
| --- | --- |
| Keep editing in PowerPoint | Export PPTX |
| Handouts and printing | Export PDF / A4 print PDF |
| Publish as a web page | Export HTML |
| Per-slide images or a full bundle | Export PNG / ZIP |
| Bring an existing deck back to md | Import PPTX |

PDF export offers high-resolution raster (best compatibility) and vector text (selectable and searchable). A4 printing ignores layout overrides and animations and flows only the Markdown preview content; its print preview supports wheel zoom and drag panning.

---

## Start writing

1. Pick a `.md` file with "Open MD" in the top bar
2. Copy any syntax shown on the slides above
3. Only when you need manual positioning, let the app generate the matching `_layout.json`

> Every slide here demonstrates the very syntax it explains — change one character and the preview tells you the result immediately.
