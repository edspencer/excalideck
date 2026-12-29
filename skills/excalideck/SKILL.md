---
name: excalideck
description: Build and present animated slide decks of hand-drawn architecture diagrams (Excalidraw style) where boxes and arrows morph, zoom and draw themselves between slides. Use when the user wants slides, a talk, a walkthrough or an animated explanation of a system/architecture/process, wants to present an existing .excalidraw file, or wants to change a deck folder (a folder with a deck.exd and slides/*.exd files).
---

# excalideck

excalideck turns an `.excalidraw` file into a presentation: **every frame is a slide**, and shapes that
appear on consecutive slides **morph** (move, resize, recolour). New ones fade/pop/draw in, and a box can
**grow into a region** to reveal what's inside. You write the deck as a short Node script with the builder
library; the output is a normal `.excalidraw` file the user can also open and edit at excalidraw.com.

**Is there already a deck folder** (a folder with a `deck.exd` in it)? Then don't write a script or convert it: read
[deck-folders.md](deck-folders.md) and edit its text files. The rest of this page is for making a new talk with a script,
though how matching works, the transitions and the layout rules are the same.

Everything runs locally. Nothing is uploaded anywhere, so it is fine for confidential architecture.

Tools (the `excalideck` command is on PATH when this plugin is enabled; otherwise use
`node ${CLAUDE_PLUGIN_ROOT}/bin/excalideck`):

| Command | Use |
|---|---|
| `excalideck new talk` | writes `talk.mjs` (a starter script) and builds `talk.excalidraw` |
| `excalideck build talk.mjs` | run the script → `talk.excalidraw`, then check it. Re-run after every edit |
| `excalideck check talk.excalidraw` | **always run this.** Layout errors per slide + what every transition will do |
| `excalideck render talk.excalidraw` | PNG per slide + `sheet.png` (all slides). **Look at `sheet.png`** with your image-reading tool |
| `excalideck serve talk.excalidraw --open` | present it in a browser; reloads on change |
| `excalideck dev talk.mjs` | for the user: rebuild + check + live-reload on every save |
| `excalideck record talk.excalidraw` | a `.webm` video of the deck playing through |
| `excalideck guide` | how to edit a deck folder: the same text as [deck-folders.md](deck-folders.md) |
| `excalideck doctor` | when something won't run: one line per check, with a fix under each failure |

Every command takes `--help`. Errors are `excalideck: <message>` on stderr, and the exit codes are the usual
ones: 0 fine, 1 failed, 2 a usage error (including a flag on a command that can't act on it). `check` exits 1
when a slide has an error, so you can gate on it.

`render` and `record` need Playwright (`npm i -D playwright && npx playwright install chromium`, or a global
install). If it isn't available and you have a browser tool, `serve` the deck and open
`<url>&static&frame=N` to view slide N.

The library: in a talk script, `import { Deck, PALETTE } from "excalideck";`. `excalideck build` resolves it,
so don't run talk scripts with plain `node`.
Full API: [api.md](api.md). Complete worked example: `${CLAUDE_PLUGIN_ROOT}/examples/snapline/build.mjs`.
Read the example before writing your first deck. It shows every pattern below.

## Workflow

1. **Agree on the story first**: a list of slides, one idea each, ordered **outside-in**: context (the system
   as one box among users and neighbours) → its main parts → data/flows → one part in detail → back out.
   Ask the user what they want the audience to understand. Use their real component names.
2. **Write the script.** One `deck.frame()` per slide. Put the layout that several slides share in a
   function so shapes stay in the same place (see *Make morphs read well*).
3. `excalideck build talk.mjs` (it runs the script and the checker). Fix every ✗ error and every ! warning. Read the
   **Transitions** section and make sure each one does what you intended: the right things morph, the
   drill-down anchors on the right box, and nothing important "exits" when it should have morphed (that
   usually means a label changed).
4. `excalideck render talk.excalidraw` and **look at `sheet.png`**. Check spacing, balance, readability and
   arrows crossing labels. Then iterate.
5. Give the user `excalideck serve talk.excalidraw --open` (or `dev talk.mjs`) and the keys: → next,
   ← back, O overview, R replay, T/A try other transitions/appear styles, F full screen.

## How matching works (this is what you're designing for)

Between slide N and N+1, shapes pair up by:
- **Label text** (case- and whitespace-insensitive): "API Gateway" ↔ "API Gateway". The shape type may change.
- **Standalone text**: identical text.
- **Arrows**: by the labels of the shapes at both ends. If only one end matches, the arrow **re-attaches**,
  e.g. `User → Shop` becomes `User → API` when Shop opens up into a region containing API.
- **Duplicates**: 3× "Worker" where there was 1 → two **clone out** of the original.
- Unmatched shapes leave (exit) or arrive (enter, staggered left→right, arrows after their boxes).

So: **to keep something on screen, keep its label identical. To make something new, give it a new label.**
Renaming a box ("Orders" → "Order Service") makes it fade out and a new one fade in. Avoid that unless you mean it.

## Transitions: `deck.frame(title, { transition, appear })`

| transition | effect | use for |
|---|---|---|
| `morph` (default) | matched shapes glide/resize/recolour | building up a diagram, re-arranging, highlighting |
| `zoom` | camera dives into (or pulls out of) the shape whose size changes most; everything else flies past | **drill-down**: a box on this slide → a region with the same label on the next. And back out |
| `camera` | flies across the canvas to wherever the frame is (`at: [x, y]`) | a change of topic. Place the frame far away (2000px+) |
| `fade` | cross-fade | title → content, end slide, unrelated slides |
| `cut` | instant | |

| appear | effect |
|---|---|
| `fade` (default) | quiet; good for most content slides |
| `draw` | outlines sketch themselves in, then fill; arrows wait for both ends. Great for the first diagram |
| `pop` | scale up with overshoot. Good for adding a few new components |
| `rise` | drift up. Good for title slides |

Options: `speed: "slow" | "normal" | "fast"` or a number (`0.8` = a little quicker), `stagger: false`, `drift: true` (slow camera sway while on screen),
`view: [x, y, w, h]` (camera inside the slide).

## Recipes

**Drill-down** (the signature move):
```js
// slide N
f.box("Payments", { x: 600, y: 380, w: 260, h: 120 });
// slide N+1, transition "zoom" (camera dive) or "morph" (box grows in place)
f.region("Payments", { x: 260, y: 140, w: 1000, h: 660, color: "green" });  // same label
f.box("Ledger", { ... }); f.box("Fraud Check", { ... });                       // new parts inside
```
Neighbours that appear on both slides (e.g. "API Gateway") stay and move to the region's edges, and their
arrows re-attach to the new inner parts. Coming back out is the same thing reversed: zoom again to a slide
with the box.

**Highlight a path**: repeat the same layout with `opacity: 20` on everything off the path, and
`color: PALETTE.red[0], strokeWidth: 4` on the path's arrows. Add `f.badge(1, {x, y})`… to number steps.
Then go back to normal opacity on the next slide.

**Build-up**: same layout across slides, each adding a few boxes (`appear: "pop"`).

**Scale-out / replication**: draw N copies with the same label: they clone out of the single original.

**Before/after**: keep labels, move boxes. Or change a box's colour to show it was replaced.

**Topic board** (an agenda opener, and a "you are here" between sections): a teal board of 16:9 topic cards that
start grey, turn to colour once covered, and that the camera moves between.
```js
const board = deck.board({ title: "The Big Picture", subtitle: "Five ideas", corner: "Name · Event",
  topics: [{ title: "Where We\nAre Today", color: "blue" }, { title: "What's Next", color: "violet" } /* ≤ 9 */] });
board.overview(); board.focus(0); board.zoom(0);       // board → camera on card 1 → card 1 fills the screen
deck.frame("Where we are today", { transition: "fade" }) /* …section slides… */;
board.overview(); board.focus(1);                       // back to the board: card 1 stays in colour
// or just board.tour(): overview → each card → overview
```
Offer it when the talk has 3–9 clear sections. Topic titles: 2–4 words, `\n` to split. `image:` per topic for a
photo (greyscale until covered); a topic can be words, a photo, or both. `background: "none"` puts the board on a
white deck instead of the teal grid. `board.tour({ mark: false })` previews every card without marking it covered.
A whole talk built this way: `${CLAUDE_PLUGIN_ROOT}/examples/snapline-board/build.mjs`.

**Close-up without a drill-down**: `deck.frame(t, { view: [x, y, w, h] })` shows part of the same drawing scaled up;
consecutive slides with the same shapes and different views read as a camera move. Add `drift: true` for a slow
documentary push-in on a slide that stays up a while.

## Layout and style rules

- Frames are **1600×900**. Slide title via `f.title()` (top-left, 48px). Keep content inside
  x 40–1560, y 120–840. `f.caption()` puts small grey text on the bottom edge.
- **≤ 4 words per box**; use `\n` to split longer labels over two lines. Labels are 20px by default, never
  below 16px. Omit `w`/`h` to auto-size, but **set a common `w` for boxes in the same column or row** so
  they line up.
- **≤ ~12 boxes per slide.** More than that: split into two slides or drill down.
- Lay out on a rough grid: columns ~250–280px apart, rows ~160px apart. Left-to-right in the direction of
  the main flow. People/clients on the left, external systems on the right, data stores right or below.
- Colour by role and stay consistent: `blue` services, `green` the thing in focus, `violet` databases,
  `yellow` queues/events, `orange` people, `gray` external systems, `red` caches or problems, `cyan`
  edge/CDN, `teal` workers. Ellipses for people and databases, rectangles for everything else.
- Regions: dashed boxes with the label top-left. Leave ≥ 40px between a region edge and its contents
  (`region(label, { around: [boxes], pad: 40 })` does it for you). Nest at most two deep.
- Arrows: draw them after the boxes. Bind every arrow to shapes (always pass box objects), so arrows
  follow shapes during morphs. If `check` says an arrow passes through a box, move the box or add a bend:
  `via: [[x, y]]`. Label arrows sparingly (2–3 words, verbs: "publishes", "reads").
- **Make morphs read well**: a component that persists across slides should keep its position unless the
  move *is* the point. Write a function for the shared layout with options (`dim`, `hot`, `scaled`, …) like
  `system()` in the example, and call it from several slides.
- First slide: title + subtitle, `appear: "rise"`. Last slide: "Questions?" with `transition: "fade"`.

## Editing an existing .excalidraw instead

If the user hand-draws in Excalidraw: each slide is a **frame** (frame tool, F), named `01 Title`,
`02 … [zoom pop]` (number = order, tags in brackets = transition into it). They duplicate a frame
(Ctrl/Cmd+D) for the next build step. Run `excalideck check` on their file and explain the transition
report in plain language. Suggest label fixes where an intended morph shows up as exit+enter.
