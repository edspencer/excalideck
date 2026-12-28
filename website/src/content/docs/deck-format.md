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
excalideck check talk.deck
excalideck export talk.deck             # back to talk.excalidraw
```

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

`convert` only shares what is exactly the same. It names repeated looks as styles and lists shapes that look alike
but differ, so you can decide what to merge.

## The running order and the agenda

```
excalideck 1
title "A talk"
size 1600x900
background #ffffff

agenda agenda-board
  section today card=card-1 "Where we are"
  section next card=card-2 "What comes next"

overview
focus today
zoom today
  flow
  flow:2 series=build
overview
zoom next nomark
```

`title` names the deck; without it, the folder's name is used. Indentation is the [overview](/library/)'s depth. `flow:2` is the second step of `slides/flow.exd`. The agenda names
a `board` picture and its sections. `overview`, `focus <section>` and `zoom <section>` make agenda slides from it
with a camera, as the builder's [board](/board/) does. Cards turn to colour once their section is covered: a zoom
covers its section, a focus doesn't; `mark` and `nomark` say otherwise. Reorder the sections here and the agenda
slides follow.

## Editing a slide in Excalidraw

An editor opens one slide or step as an Excalidraw scene and saves it back. Each change goes where it belongs:

- a shape the slide owns: its line changes
- a shape from an earlier step: a `~` line on this step
- a part of a component: an override on the `use` line
- a deleted shape: its line goes, or a `-` line if it came from earlier
- a new shape: a `+` line, with a readable id

If the files changed since the slide was opened, both changes are kept: a shape added in each place, or different
fields of the same shape. The same field changed in both places is a clash, and the save says so, to be settled
either way. Deleting a shape deletes it from the later steps and `from=` slides that changed it too. After a save the
slide must compile to exactly what Excalidraw saved, and the rest of the deck must still compile. The other slides
the change reaches, such as later steps of a build-up, are listed.

## Converted decks

`convert` keeps a converted deck drawing exactly like the original. `seeds.exd` holds each shape's Excalidraw seed,
which decides its hand-drawn wobble, and its place in the old file, which decides which shape is drawn on top during
a transition. Without it, seeds come from the ids and shapes stack in deck order: the deck looks the same but each
shape's wobble differs. Numbers are kept to 2 decimals; `--precision 15` keeps them exact.
