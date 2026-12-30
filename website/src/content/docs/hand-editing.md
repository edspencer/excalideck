---
title: Editing a deck by hand
description: "How to change a deck folder's text files directly, for an agent or a person: the lines, what moves between slides, timing, and checking your work."
---

<!-- Made from skills/excalideck/deck-folders.md by website/scripts/guide-pages.mjs: change it there. -->

This is what `excalideck guide` prints. [The deck format](/deck-format/) has every detail.

A deck folder is a folder with a `deck.exd` in it. It is plain text, made to be edited directly. Someone may have it
open in the slide editor or the player: both update when you save a file. Don't convert or export it to change it. If
`excalideck` isn't installed, `npx excalideck` runs it.

    deck.exd            the running order, the sections and the agenda
    slides/<name>.exd   one slide, and the steps that build on it
    styles.exd          named looks and components (optional)
    images/             pictures (optional)
    seeds.exd           converted decks only. Leave it alone: it holds each shape's hand-drawn wobble and its
                        stacking order, and transitions change without it

## Find the slide

People say "slide 26". `excalideck check talk.deck` lists the slides as the audience sees them, each with its file:

    26. More vans  [morph + pop]  5 boxes  slides/peak.exd step 2

Step 2 is the first `step` in that file; in `deck.exd` it is `peak:2`. Agenda slides are made from `deck.exd` and have no
file of their own. Titles can repeat, so go by the number.

## A slide

    slide "Flow" [fade]
    text title "Flow" 64,44 fs=48
    rect web "Web" .service 200,400 160x80
    rect api "API" 600,400 160x80 fill="#ffc9c9"
    arrow a1 368,440 pts=224,0 from=web to=api

    step "Flow, with a database"
    ~ api 700,400
    ~ a1 pts=324,0
    + rect db "DB" 1000,400 160x80
    + arrow a2 868,440 pts=124,0 from=api to=db

A line is `kind id "label" .style x,y WxH key=value flags`. Kinds: `rect` `oval` `diamond` `text` `arrow` `line`
`image` `draw` `use` (a component). Slides are 1600x900. `x,y` is the top left corner.

- A `step` is the slide before it plus changes: `+` adds a line, `~ id` changes only the fields it names, `- id`
  removes.
- Shapes always need a `WxH`. Text doesn't: leave it out and it's measured. If you reword a `text` line that has a
  `WxH`, delete the `WxH`. (With `align=center`, `x` is still the left edge, so move `x` to keep it centred.)
- An arrow's `x,y` is its start and `pts` is each later point **relative to that start**. `from=` and `to=` say which
  shapes it joins, but don't place it: when you move a shape, work out its arrows again. Leave about 8px at each end.
- `[tags]` on `slide` or `step` say how the deck arrives there: `morph` (default) `zoom` `fade` `cut`, `pop` `draw`
  `rise`, `slow` `fast` `speed=0.8`.
- Ids never change, even when the label does. An id that describes an old label is fine. New shapes need new ids.
- `^api` on a `+` line puts the new shape just above `api` in the drawing order.
- `slide "Recap" from=flow:2` starts a slide as a copy of another slide's step; the lines under it are changes to that.
- Lines starting with `#` are comments. Keep them.
- Common keys: `fill` `stroke` `sw` `fs` `op` (0-100) `color` `dashed` `dotted` `sharp`. Copy the look of nearby shapes.

A `.service` on a line is a style from `styles.exd`. Change it there to change every shape that uses it. `use card c2
600,600` is a copy of the component `card`, also in `styles.exd`. Its parts are `c2.<part>`: reword one on the `use`
line (`body.text="Other"`), or in a step with `~ c2.body "Other"`. To move a copy in a step: `~ c2 700,600`. A picture
is a file in `images/`, placed with `image pic 100,100 400x300 file=photo.png`.

## What moves, and what fades

From one slide to the next, shapes pair up by **label**, not by id. The same label moves. A new label fades in and the
old one fades out. So:

- **Rewording a box:** change it in every slide file that has it, or it stops moving between them. Search `slides/` for
  the old label. Later steps of the same file follow by themselves.
- Several shapes with one label (or one `key=`) fly out of the one on the slide before. To stop it, give each its own
  `key=`.
- To let a label change and still move, give the shape the same `key=` on both slides.

## Timing

Things arrive on a slide by themselves, left to right, starting before the shapes that move have stopped.

- **"After everything has moved":** `delay=500` on each new shape. That's exactly when the moves end, at any speed. In a
  `[zoom]`, use `delay=0`. Add to it to spread shapes out: `500`, `800`, `1100`.
- An arrow waits for the new shapes it joins, but not for shapes that are only moving. An arrow joining two shapes that
  were already there needs its own `delay=500`.
- `delay` does nothing on a shape that was already on the slide before.
- For a list that builds up from nothing, put one line under the `slide` or `step`:
  `timing within=0.5 between=1 title | first second | a1`. It can't start late, so it's no use for "after the moves".

## The running order

`deck.exd` lists the slides in order. The slides under `section <id>`, indented two spaces, belong to it. To move a
section, move that whole block; the agenda's cards follow. (Move its `section <id> "Title"` line under `agenda` too,
to keep the file readable.) A new slide is a new file in `slides/` plus a line in `deck.exd`; a new section needs a
line under `agenda` and a block. List each step you want shown (`flow`, `flow:2`): a step that isn't listed isn't
shown.

## Check it

    cp -R talk.deck /tmp/before.deck                           # before you start
    excalideck check talk.deck --since /tmp/before.deck        # after: only what your change did
    excalideck check talk.deck --slide 26                      # one slide, and the moves into and out of it
    excalideck render talk.deck --frame 26 --out /tmp/shots    # then look at /tmp/shots/26.png (slide 8 is 08.png)

Use a new name for each copy: `cp -R` onto a folder that's already there copies into it, and you'd be comparing with an
old deck. A deck may have old problems; `--since` leaves them out. Under the transitions, a shape that newly both `exits` and
`enters` was probably meant to move: its label now differs between the two slides. `check` doesn't look at delays, and
`render` shows finished slides, not the movement, so say so if you couldn't watch it.

That copy is also your undo: edits made outside the editor don't have one. Change only the lines you mean to, and read a
file again just before you write it, because someone may be editing the deck too.

Making slides rather than changing them? `excalideck guide good-decks` is a short, optional page on what makes a good
one.
