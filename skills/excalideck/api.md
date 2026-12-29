# excalideck builder API

```js
import { Deck, PALETTE } from "excalideck";            // or the path to lib/excalideck.mjs
const deck = new Deck(options?);
const f = deck.frame("Slide title", frameOptions?);   // one per slide, in order
// …draw on f…
deck.save("talk.excalidraw");
```

All coordinates are **relative to the frame's top-left** (frames are 1600×900 by default).
Every drawing method returns a handle `{ el, id, x, y, w, h, cx, cy, right, bottom }` you can pass to
`arrow()` or use to position other shapes (e.g. `x: api.right + 80`).

## `new Deck(options)`
| option | default | |
|---|---|---|
| `width`, `height` | 1600, 900 | frame size |
| `columns` | 4 | frames per row when auto-placing on the canvas |
| `seed` | 1 | changes the hand-drawn wobble; output is deterministic for a given seed |
| `font` | `"excalifont"` | `excalifont` · `virgil` · `helvetica` · `mono` · `lilita` (heavy display). `text()`/`box()` take `font` too |
| `roughness` | 1 | 0 clean · 1 sketchy · 2 very sketchy |
| `background` | `"#ffffff"` | |

## `deck.frame(title, options)`
| option | values |
|---|---|
| `transition` | `morph` (default) · `zoom` · `camera` · `fade` · `cut`: how we arrive at this slide |
| `appear` | `fade` (default) · `pop` · `draw` · `rise`: how new shapes arrive |
| `speed` | `slow` (×1.6) · `normal` (×1) · `fast` (×0.6), or a number that multiplies the transition's length, e.g. `0.8`. Tag: `[slow]`, `[speed=0.8]` |
| `stagger` | `false` to bring new shapes in all at once |
| `at` | `[x, y]` canvas position. Default: a grid. Use a far-away position for `camera` |
| `drift` | `true`: slow camera push-in/sway while the slide is up |
| `view` | `[x, y, w, h]`: show only that part, scaled to fill the frame (kept 16:9, inside the frame). Same shapes + different view on the next slide = a camera move |
| `depth` | indent in the editor's slide list (0 agenda, 1 section divider, 2 its slides…). Parent = nearest slide above with a smaller depth. Declared, never inferred |
| `series` | id linking consecutive slides that build one picture into a single slide in the slide list. One run per id |

The frame is named `NN title [tags]`, which is what the player reads.

## Drawing
| method | notes |
|---|---|
| `f.title(text, o?)` | 48px heading at (64, 44) |
| `f.caption(text, o?)` | 20px grey text on the bottom edge |
| `f.text(text, { x, y, size=20, color, align="left"\|"center"\|"right", opacity })` | for `center`, `x` is the centre |
| `f.box(label, o)` | labelled shape. `x, y` (top-left) or `cx, cy` (centre); `w, h` (auto-fit if omitted); `color` (palette key, default `blue`); `shape` `rectangle`\|`ellipse`\|`diamond`; `size` (font px, 20); `dashed`; `opacity` 0–100; `strokeWidth`; `stroke`/`fill` (hex overrides); `textColor`; `round: false` (square corners); `roughness` |
| `f.region(label, o)` | dashed grouping box, label top-left. `x, y, w, h` or `around: [handles]` + `pad` (40) + `top` (50); `color`; `size` (24); `opacity`; `solid`; `fill`. Placed behind the shapes it contains |
| `f.arrow(from, to, o?)` | bound at both ends. `label`; `labelSize` (18); `dashed`; `color` (hex); `strokeWidth`; `opacity`; `via: [[x, y], …]` bend points (sharp; `curved: true` to smooth); `both` (two heads); `none` (no head); `delay` |
| `f.badge(n, { x, y, color })` | 46px numbered circle for step numbers |
| `f.row(labels, { x, y, gap=60, ...boxOptions })` | boxes left→right; returns handles |
| `f.column(labels, { x, y, gap=40, ...boxOptions })` | boxes top→bottom; returns handles |
| `f.measure(text, size)` | `{ w, h }` of text in px |
| `f.background(color, { grid, gridColor })` | fills the slide behind everything; `grid` cell px. Key `"background"`, so it morphs |
| `f.image(src, { x, y, w, h, key, saturation, opacity })` | embeds a png/jpg/gif/webp/svg (path, file URL or data: URL). `saturation: 0` = greyscale. Give a `key` to morph it |

`text()`, `box()`, `image()` also take `key` (match across slides by this name instead of the label), `order`
(arrive before (<0) or after (>0) the left-to-right order) and `delay` (ms after the slide's entrances begin, scaled
by its speed, in place of the automatic stagger: e.g. bullets at `0, 500, 1000`, next group at `2000, 2500`).
`arrow()` takes `delay` too, but never arrives before both of its shapes. In a `zoom`, a delayed shape waits for the
camera to stop, then appears in place.

## `deck.board(options)` — topic-card agenda
Options: `topics` (≤ 9; string or `{ title, image, color, name }`: words, picture, or both; `name` labels the slide for a
picture-only card), `title`, `subtitle`, `corner`, `background` (`"#2fa58a"`, or `"none"` to sit on the deck's white),
`grid` (80; 0 off), `cards` (`"clean"` square photo cards, default when any topic has an image; `"sketch"` hand-drawn),
`outline`, `font` (title + card labels, e.g. `"lilita"` for a bold look), `keepColor` (true), `drift` (true), `grey`, `textColor`. Text and outline colours default to suit the background.
Methods, each adds one slide (and takes `transition`, `appear`, `speed`, `drift`, `depth`, `series`, `name`, `at`):
`board.overview()` · `board.focus(i)` (camera towards card i, 0-based; it colours in) · `board.zoom(i)` (card fills the
screen) · `board.tour()` (overview → focus each → overview; `zoom: true` to zoom each instead). Covered cards stay in
colour; `mark: false` on any of these lights a card for that slide only (a preview). Moves between board slides
default to `speed: "slow"`; `speed: "normal"` undoes that. `tour()` passes its options to every slide it adds, except
`name` and `at`, which go to the first.

## `PALETTE`
`blue green violet yellow orange red cyan teal pink gray`. Each is `[stroke, fill]`,
e.g. `PALETTE.red[0]` = `"#e03131"` for a highlighted arrow.

## Checking programmatically
```js
import { check, formatReport } from "excalideck/check";
const report = check(deck.toJSON());   // { slides[], transitions[], errors, warnings }
console.log(formatReport(report));
```
