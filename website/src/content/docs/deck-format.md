---
title: The deck format
description: A deck as a folder of short text files, one per slide, with build-up steps, shared styles and components, and an agenda the camera moves over. Excalidraw edits one slide at a time.
---

:::caution[Experimental]
The deck format is new and may still change. `.excalidraw` decks keep working everywhere, and `export` turns a
folder back into one.
:::

A `.excalidraw` deck is one big JSON file. Every slide repeats every shape in full, a build-up copies the whole
picture once per step, and the agenda's zoom slides are scaled copies of the board. A one-word change can touch
hundreds of lines, and an agent has to read megabytes to find it.

A deck folder keeps the same deck as text: one line per shape, one file per slide. A build-up step says only what
it adds, changes or removes. Looks used often are named once. The agenda is declared, and its overview, focus and zoom
slides are made from the board with a camera. The player draws it exactly as it draws the `.excalidraw` file.

```sh
excalideck convert talk.excalidraw      # writes talk.deck/
excalideck talk.deck                    # present it, as with any deck
excalideck edit talk.deck               # edit it in the browser
excalideck check talk.deck
excalideck export talk.deck             # back to talk.excalidraw
```

[Edit a deck in the slide editor](/editor/) covers the editor, and [Editing a deck by hand](/hand-editing/) is the
short version of this page for an agent.

## A folder, not one file

```
talk.deck/
  deck.exd          the running order and the agenda
  styles.exd        named looks and components
  slides/flow.exd   one file per slide, with its build-up steps
  images/           images, as files
  seeds.exd         only in converted decks: see below
```

One file per slide keeps diffs and merges small: two people editing two slides never touch the same file. Images
stay out of the text, so the text stays small enough to read.

A line starting with `#` is a comment. Comments and blank lines are kept when a tool edits a file: they stay above
the line they were above, and if that line is deleted, above the next one.

## A slide

```
slide "Flow" [fade]
text title "Flow" 64,44 fs=48
rect web "Web" .service 200,400 160x80
rect api "API" .warn 600,400 160x80
arrow a1 368,440 pts=224,0 from=web to=api

step "Flow, with a database" [nostagger]
+ rect db "DB" 1000,400 160x80 ^api
~ api 700,400
- a1
```

Each line is `kind id ["label"] [.style] x,y [WxH] key=value… flags`. The kinds are `rect`, `oval`, `diamond`,
`text`, `arrow`, `line`, `image`, `draw` (freehand) and `embed`. Only what differs from the default is written:
`fill="#a5d8ff"`, `stroke=`, `sw=` (stroke width), `fs=` (font size), `dashed`, `sharp` and so on. The id is how an
editor finds the shape again, so it never changes once written.

The excalideck settings go on the line too: `key=`, `order=`, `delay=`, `grid=`, `sat=` (saturation). Transitions and
frame tags go in `[…]` on the `slide` or `step` line, as in a frame name. Anything the line can't say is kept in a
`{json}` block at the end, so converting never drops a field.

`timing within=0.5 between=1 title | web api | a1`, just under a `slide` or `step` line, says the order things
arrive in: groups split by `|`, shapes in a group `within` seconds apart, each group `between` seconds after the one
before. The spacing is written once, there, not as a `delay=` on every shape (which still works, for one shape).

A `step` is the slide before it plus changes: `+` adds a shape (`^api` puts it just above `api`), `~ id` changes some
of its fields, and `-` removes it. `slide "Recap" from=flow:2` starts a new slide from another one's second step.

## Styles and components

```
style service rect stroke="#1971c2" fill="#a5d8ff"
style warn .service fill="#ffc9c9"

component card 200x100
  rect body "Card" .service 0,0 200x100
  text note "note" 10,10
```

`.service` on a line uses a style; a style can build on another. A component is a group of shapes placed with
`use card c1 300,600`. Each placed copy can change its parts: `use card c2 600,600 body.text="Other" note.color="#e03131"`.
Components can contain components. When two say different things, the nearest wins: a step's change, then the `use`
line, then the outer component, then the inner one, then the style.

A copy's parts are named `<copy>.<part>` (`c2.body`), so a step can change one (`~ c2.body fill=#ffc9c9`) and it
moves smoothly from slide to slide. A size after the place (`use card c3 900,600 300x150`) resizes the whole copy:
its parts' places and sizes, its lines' and arrows' points, and the components inside it. Text keeps its size.
`-body` on a `use` line leaves that part out.

On a later step, or a slide that starts `from=` another, `~ c2 700,600` moves the whole copy there. Only a place can
follow a copy's name; anything else is changed part by part. `^` takes a shape or a part (`^c2.body`), not a copy.

`convert` only shares what is exactly the same. It names repeated looks as styles and lists shapes that look alike
but differ, so you can decide what to merge.

## The running order and the agenda

```
excalideck 1
title "A talk"
size 1600x900
background #ffffff

agenda spotlight "Today"
  walk
  section today "Where we are"
  section next "What comes next" return=no
  section extras "Extras" off

intro
section today
  flow
  flow:2 series=build
section next
  plan
section extras
  appendix
```

`title` names the deck; without it, the folder's name is used. Indentation is the slide's depth in the [slide list](/editor/#the-slide-list).
`flow:2` is the second step of `slides/flow.exd`. A `section` line starts a section; the slides indented under it are
its own.

The `agenda` line picks a style: `camera`, `one-by-one`, `spotlight`, `route`, `cards`, or `drawing` (a board you
drew yourself). Change that one word to change how the whole agenda looks and moves; the animation isn't written
anywhere in the deck. The quoted text is the agenda's title. The lines under it say only what differs from the
default:

| Line | Means | Without it |
| --- | --- | --- |
| `walk` | before the first section, each item gets its own press | one press shows the agenda |
| `walk today next` | only those items get their own press | |
| `return always` / `return never` | come back to the agenda between sections | back after a section of 5 or more slides |
| `route even` | Route spaces its stops evenly | spaced by section length |
| `background #1d3a5f` | the agenda's background | the style's own |
| `footer "Questions any time"` | a line of text under the whole agenda | none |
| `board agenda-board` | the slide `drawing` shows | |
| `section <id> "Title"` | a section, and its card | |

`background` takes a colour as `#` and six digits, and works with every style but `drawing`, as `footer` does. The
style's text and marks change to stay readable on it.

A section line can end with `picture=` (a slide such as `flow:2`, an image in `images/`, or `none`; by default its
first slide), `return=yes` or `return=no` (just after this section), `off` (no card on the agenda: its slides still
play, in their place) and `skip` (its slides aren't shown when presenting, unless you start on one of them).
`card=` is the shape that stands for it on a drawn board.

While presenting, <kbd>A</kbd> shows the agenda from any slide, marked with how far the talk has really got: done
(its last slide has been shown), "you are here" (the section you pressed A in), next, and not yet visited. Press
<kbd>A</kbd> again to go back. Click an item to go to its section's first slide. The marks are worked out as you
present; an export (`render`, `record`, or the plain .excalidraw) shows them by position instead, as if the talk had
gone in order.

Older decks write the agenda out by hand, `agenda <board>` with `overview`, `focus <section>` and `zoom <section>`
lines in the running order. They still play exactly as they did. The editor shows them as `drawing`, and rewrites
them as settings the first time you change one.

## Editing a slide in Excalidraw

An editor opens one slide or step as an Excalidraw scene and saves it back. Each change goes where it belongs:

- a shape the slide owns: its line changes
- a shape from an earlier step: a `~` line on this step
- a part of a component: an override on the `use` line (`body.fill=#ffc9c9`)
- a whole copy moved or resized: its `use` line's place and size, and nothing else
- a whole copy from an earlier step moved: one `~ copy x,y` line on this step
- a copy pasted or duplicated, on this slide or another: a new `use` line (a partial copy leaves the other parts out)
- a deleted shape: its line goes, or a `-` line if it came from earlier
- a new shape: a `+` line, with a readable id

If the files changed since the slide was opened, both changes are kept: a shape added in each place, or different
fields of the same shape. The same field changed in both places is a clash, and the save says so, to be settled
either way. Deleting a shape deletes it from the later steps and `from=` slides that changed it too. After a save the
slide must compile to exactly what Excalidraw saved, and the rest of the deck must still compile. The other slides
the change reaches, such as later steps of a build-up, are listed.

## Components in the editor

The editor's Components tab shows each component with a picture, the slides it's on (click one to go there), and
Place, Edit, Rename and Delete. Drag one onto the slide, or press Place. Select shapes and press Make component to turn
them into one: they become a single `use` line where they were, looking exactly the same. Click a copy and it selects
as one thing; double-click into it to change a part. The tab lists what that copy changes, with a reset for each and
for all, and Detach turns it back into plain shapes. Edit opens the component itself, saying how many copies on how
many slides change with it; what you change there goes into `styles.exd`. Deleting a component first asks whether its
copies stay as plain shapes or go too.

Find repeats suggests components from shapes that repeat three or more times: the same kind of shape with the same
label, at any size (each copy keeps its own); shapes with others drawn inside them; and shapes of the same kind and
size. Bare text is left out, and the most useful come first. It shows each one and how it differs (its size, words or
colour), so you can untick any, name the component, and preview it. Making
it checks that every slide still looks exactly as before, and nothing changes until you press Make. It's one undo.

## Converted decks

`convert` keeps a converted deck drawing exactly like the original. `seeds.exd` holds each shape's Excalidraw seed,
which decides its hand-drawn wobble, and its place in the old file, which decides which shape is drawn on top during
a transition. Without it, seeds come from the ids and shapes stack in deck order: the deck looks the same but each
shape's wobble differs. Numbers are kept to 2 decimals; `--precision 15` keeps them exact.
