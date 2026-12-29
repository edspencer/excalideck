# excalideck

**Present Excalidraw files as slide decks where the diagram morphs from one slide to the next.**
Boxes glide to new positions, open up into the parts inside them, draw themselves in, and clone out.
Arrows stay attached throughout. It's made for walking an audience through software architecture
from the outside in.

![Snapline demo: a system diagram building up, opening into a region, and filling in its data stores](media/hero.gif)

**[▶ Try it in your browser](https://excalideck.edspencer.net/)** (press → to advance, O for the
overview, ? for keys), or [watch the whole 30-second demo](media/snapline.mp4).

Every slide is a **frame** in one ordinary `.excalidraw` file, so you can still open and edit it at
[excalidraw.com](https://excalidraw.com). excalideck works out which shapes on one slide are the "same"
shapes on the next, and animates the difference.

| | |
|---|---|
| **Drill down**: a box zooms open into a region with the same name; everything else flies past<br><img src="media/drilldown.gif" width="420"> | **Draw on**: outlines sketch themselves in, and arrows wait for both their boxes<br><img src="media/draw.gif" width="420"> |
| **Highlight a path**: everything else dims while one flow turns red<br><img src="media/highlight.gif" width="420"> | **Clone out**: three workers split off from the original one<br><img src="media/clone.gif" width="420"> |
| **Camera**: fly across the canvas to a frame drawn somewhere else<br><img src="media/camera.gif" width="420"> | **The source**: one Excalidraw file with ten frames<br><img src="media/snapline-in-excalidraw.png" width="420"> |
| **Topic board**: an agenda of cards that turn to colour as the camera visits each one (`deck.board()`)<br><img src="media/board.gif" width="420"> | |

## Make decks with Claude Code

excalideck ships as a Claude Code plugin: a skill that teaches Claude how to plan an outside-in talk, lay out
clean diagrams, and check its own work, plus the `excalideck` command.

```bash
claude plugin marketplace add edspencer/excalideck
claude plugin install excalideck@excalideck
```

Then ask for what you want:

> *Make a 7-slide excalideck talk explaining how our checkout service works: start with the customer and
> the system as one box, open it up into its services, follow an order through, then drill into the
> payments service.*

Claude writes a short builder script, runs `excalideck build` to generate the deck and lint it (overlapping
boxes, labels that don't fit, arrows cutting through boxes, and a report of what every transition will
morph), renders the slides to PNG to look at them, and hands you `excalideck serve talk.excalidraw`.

To change a deck folder (`talk.deck/`, one small text file per slide), just ask any agent: the deck's first line points it
to `excalideck guide`, which explains the files.

**Nothing leaves your machine.** The builder, checker and player all run locally, and the hosted player reads
dropped files in your browser without uploading them. That makes it fine for confidential architecture.

## Make decks by hand in Excalidraw

1. Draw each slide inside a **frame** (frame tool, `F`), and start each frame's name with a number: `01 Title`, `02 Overview`.
2. For the next step, **duplicate the frame** (Ctrl/Cmd+D) and change the copy: move boxes, add some, recolour, dim.
3. Optionally put **tags** in the frame name to choose the transition into it: `05 Inside Payments [zoom pop]`.
4. Drag the file onto the [player](https://excalideck.edspencer.net/player/), or run `excalideck serve deck.excalidraw`.

### What counts as "the same shape"
| Element | Matched across slides by |
|---|---|
| Box, ellipse or diamond with text | its label (case-insensitive), even if the shape type changes |
| Standalone text | identical text |
| Arrow | the labels at both ends. If only one end matches, it **re-attaches** (`User → Shop` becomes `User → API`) |
| Extra copies of a label | they **clone out** of the original |
| Unlabelled shape | same type, in the same place |

A box whose label matches a **region** on the next slide grows into it. That's the drill-down.

### Tags
| Transition | | Appear style | |
|---|---|---|---|
| `morph` *(default)* | matched shapes glide, resize and recolour | `fade` *(default)* | fade in |
| `zoom` | camera dives into (or out of) the shape that changes size most | `draw` | sketch in, then fill |
| `camera` | fly across the canvas to the frame | `pop` | scale up with a little overshoot |
| `fade` | cross-fade | `rise` | drift up |
| `cut` | instant | | |

Also `slow`, `normal`, `fast` or `speed=0.8` (any multiplier of the transition's length), `nostagger`, and `drift`
(a slow camera push-in while the slide is up).

## Write decks as code

```js
// talk.mjs: build with `excalideck build talk.mjs`
import { Deck } from "excalideck";

const deck = new Deck();

let f = deck.frame("Overview", { appear: "draw" });
f.title("Overview");
const user = f.box("Customer", { x: 140, y: 400, shape: "ellipse", color: "orange" });
const shop = f.box("Shop", { x: 640, y: 380, w: 320, h: 140, size: 32 });
f.arrow(user, shop, { label: "orders" });

f = deck.frame("Inside the shop", { transition: "zoom", appear: "pop" });
f.title("Inside the shop");
const user2 = f.box("Customer", { x: 40, y: 400, shape: "ellipse", color: "orange" });
f.region("Shop", { x: 300, y: 160, w: 860, h: 600 });          // same label → the box opens into this
const web = f.box("Storefront", { x: 360, y: 410 });
const api = f.box("Orders API", { x: 640, y: 410, color: "green" });
const db = f.box("Orders DB", { x: 640, y: 590, shape: "ellipse", color: "violet" });
f.arrow(user2, web); f.arrow(web, api); f.arrow(api, db);

deck.save("talk.excalidraw");
```

Boxes size themselves to their labels using the real font metrics. Arrows are bound to their shapes. The output
is deterministic, so a talk lives happily in git. The full API is in [skills/excalideck/api.md](skills/excalideck/api.md),
and [examples/snapline/build.mjs](examples/snapline/build.mjs) is the complete demo, written as a template.

## Command line

```bash
npm install -g excalideck   # or: npx excalideck, or use the plugin, which puts it on PATH
```

| Command | |
|---|---|
| `excalideck new talk` | starter script `talk.mjs` + `talk.excalidraw` |
| `excalideck build talk.mjs` | run the script, then check the result |
| `excalideck dev talk.mjs` | rebuild and check on save, and serve with live reload |
| `excalideck check deck.excalidraw` | layout problems per slide + what each transition will do (`--slide 9`, `--since <copy>`, `--json`, `--verbose`) |
| `excalideck serve deck.excalidraw` | present it at `http://127.0.0.1:5190` (reloads on change; `-o` opens a browser) |
| `excalideck library` | every deck in `~/.excalideck/config.json` on one page: click one to edit it, or present it; `excalideck add <folder>` fills it |
| `excalideck render deck.excalidraw` | PNG per slide + `sheet.png` with all of them * |
| `excalideck record deck.excalidraw` | a `.webm` of the deck playing through * |
| `excalideck guide` | how to edit a deck folder's files, for an agent or by hand |
| `excalideck doctor` | can it run here? One line per check, a fix under each failure (`--json`) |
| `excalideck busy` | is the one running here busy? For scripts (`--json`) |

`excalideck` on its own serves the one deck in the folder, or the bundled example if there isn't one, so
`npx excalideck` shows you what this does. `excalideck <command> --help` explains one command.

\* needs Playwright: `npm i -D playwright && npx playwright install chromium` (a global install works too).
Everything else has no dependencies. Requires Node 20.6+.

It follows [Ed's CLI contract 1.0](https://github.com/edspencer/cli-contract): the same commands, flags, exit
codes and output as his other local tools, checked in CI by `npx cli-conformance`. `AGENTS.md` lists the parts
that don't apply (there's no `service`, as a deck presenter is started for a talk and stopped after it, and no
`update` yet: run `npm install -g excalideck@latest`).

**Player keys:** → / Space / PageDown next (clickers work) · ← back · 1–9 jump · **O** overview of the whole
board · **R** replay a transition · **T** / **A** try a different transition / appear style live · **S** slow
motion · **L** load a file · **F** full screen · **D** drift on/off · **I** slide counter on/off.

## How it works

The player reads the Excalidraw JSON, turns each frame into a slide, and gives every element a key: its label,
or for arrows, the labels at either end. Between two slides it pairs elements by key, then builds a timeline:
exits fade first, matched shapes move, and new ones arrive left to right, with arrows waiting for their
boxes. `zoom` finds the pair whose size changes most and applies the same camera move to everything else.

Each animation frame is redrawn with [rough.js](https://github.com/rough-stuff/rough), the library
Excalidraw itself draws with, using each element's saved random seed. That's why a box keeps its exact
hand-drawn wobble while it moves. Arrow ends remember where on their shape's outline they attach, so they
stay glued during morphs. The matching code is shared with `excalideck check`, so the report tells you
exactly what the player will do.

## Limits

- It re-implements Excalidraw's rendering rather than embedding Excalidraw. Rectangles, ellipses, diamonds,
  arrows, text, images and freehand all render, but elbow arrows, rounded diamonds and some arrowhead
  styles are approximate. The bundled font covers Latin text.
- A label that wraps differently on two slides cross-fades instead of morphing.
- Embeds (iframes, YouTube) aren't shown.

## Credits

Not affiliated with Excalidraw, but built on its work: the Excalifont and Virgil fonts
([OFL](player/THIRD_PARTY.md)) and the file format. Drawing by [rough.js](https://github.com/rough-stuff/rough) (MIT).

MIT © Ed Spencer
