---
title: Transitions
description: The five transitions (morph, zoom, camera, fade, cut), the four ways new shapes appear, and the speed and stagger options.
---

Each slide says how the deck arrives at it: a **transition**, and an **appear style** for the shapes that are new. In
Excalidraw they're tags in the frame's name, `05 Inside Payments [zoom pop]`. In a script they're options,
`deck.frame("Inside Payments", { transition: "zoom", appear: "pop" })`.

## Transitions

| Transition | What happens | Use it for |
|---|---|---|
| `morph` *(default)* | matched shapes glide, resize and recolour | building up a diagram, rearranging, highlighting |
| `zoom` | the camera dives into, or pulls out of, the shape whose size changes most, and everything else flies past | **drilling down**: a box on one slide, a region with the same label on the next. And back out |
| `camera` | flies across the canvas to wherever the frame is | a change of topic. Put the frame far away, 2000px or more |
| `fade` | cross-fade | the title, the last slide, slides that have nothing in common |
| `cut` | instant | |

<img class="shot" src="/media/camera.gif" width="720" height="405" loading="lazy" alt="The view flies across a wide canvas from one frame to another drawn far away" />

`zoom` picks its anchor itself: the matched pair whose size changes most, usually the box that becomes a region. Every
other shape gets the same camera move, so the whole slide feels like one dive. If nothing changes size much, `zoom`
behaves like `morph`, and `excalideck check` warns you.

## Appear styles

How shapes that weren't on the previous slide arrive. They come in left to right, and arrows wait for both their ends.

| Appear | What happens | Good for |
|---|---|---|
| `fade` *(default)* | fade in | most content slides |
| `draw` | outlines sketch themselves in, then fill | the first diagram |
| `pop` | scale up with a little overshoot | adding a few new components |
| `rise` | drift up | title slides |

<img class="shot" src="/media/draw.gif" width="720" height="405" loading="lazy" alt="Boxes sketch their outlines in and then fill, left to right, with arrows drawn last" />

## Speed and stagger

| Tag | Option | |
|---|---|---|
| `slow` | `speed: "slow"` | 1.6× as long |
| `normal` | `speed: "normal"` | the usual length. Only needed to undo a default, like a board's `slow` |
| `fast` | `speed: "fast"` | 0.6× as long |
| `speed=0.8` | `speed: 0.8` | any positive number multiplies the length: below 1 is quicker, above 1 slower |
| `nostagger` | `stagger: false` | new shapes all arrive at once instead of left to right |

`excalideck check` shows a slide's speed next to its transition when it isn't the usual one, as `×1.6` or `×0.8`.

## Timing each entrance

The automatic stagger is quick: new shapes arrive at most a tenth of a second apart. To build a list at your own pace,
give each item a **delay**, in milliseconds from when the slide's new shapes start to come in. Bullets half a second
apart, with a second between groups, are `0, 500, 1000`, then `2000, 2500`. In a script it's an option,
`f.text("First point", { y: 200, delay: 0 })`; in Excalidraw it's `customData.excalideck.delay` on the element. It
has to be a number, 0 or more: anything else is ignored, and `excalideck check` warns about it.

- A delay replaces the automatic timing for that shape. Shapes without one keep it, so you can time just a few.
- It's scaled by the slide's speed: a delay of 1000 on a `slow` slide is 1.6 seconds.
- It counts from the start of the slide's entrances, not from the shape before it, so delays don't add up. Matched
  shapes morph and old ones leave as usual.
- Arriving from a slide with [drift](#drift), the picture eases to a stop first: 0.9 seconds after you press the key in
  a `fade`, 1.15 in a `morph` or `zoom`, times the slide's speed. In a `fade`, entrances begin at 0.38 seconds, so a
  delay of 1020 leaves half a second of stillness before the shape.
- `nostagger` and `fade` still honour delays: they only change the shapes that don't have one.
- An arrow can have a delay too, but never arrives before both the shapes it joins. An arrow without one waits for
  them as usual, so an arrow to a delayed shape comes in after it.
- In a `zoom`, the camera moves first. A delayed shape doesn't fly in with it: it waits for the camera to stop, then
  appears in place, its delay counted from then.

## Drift

`drift` (the tag, or `drift: true` in a script) gives a slide a slow push-in and sway while it's on screen, like a
documentary camera over a photo. It only ever zooms in, so the edges of the frame never show, and it blends in and
out as you arrive at and leave the slide. [Topic boards](/board/) use it by default. <kbd>D</kbd> turns it off while
you present, and it's off for anyone whose system asks for reduced motion.

## A camera inside one slide

A frame can show just part of its drawing, scaled up to fill the slide: `deck.frame("Close up", { view: [x, y, w, h] })`,
in frame coordinates. The output is the drawing itself, scaled, so two slides with the same shapes and different views
morph like a camera move. That's how a [topic board](/board/) moves from card to card. `view` keeps the frame's shape,
growing the rectangle you give it to 16:9 if it needs to, and stays inside the frame.

## Trying them out while you present

In the player, <kbd>T</kbd> overrides the transition for every slide, and each press moves on to the next one:
`morph`, `zoom`, `camera`, `fade`, `cut`, then back to "as named in each frame". <kbd>A</kbd> does the same for the
appear style, <kbd>S</kbd> cycles the speed (normal, slow motion ×2 and ×4, fast), and <kbd>R</kbd> replays the
transition into the slide you're on. None of it changes the file: it's for trying ideas. When you find one you like,
put it in the frame's name. [Presenting a deck](/presenting/) has the rest of the keys.
