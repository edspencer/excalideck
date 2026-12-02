---
"excalideck": minor
---

Topic boards: `deck.board()` makes an agenda of topic cards that start grey, turn to colour as you cover them, and
that the camera moves between, for opening a talk and coming back to between sections. It's built from new pieces
you can use anywhere: a `view` frame option (a camera inside one slide), a `drift` tag and option (a slow camera
push-in while a slide is up; D toggles it), `f.background()` with an optional grid, `f.image()` with greyscale
`saturation`, and `key` and `order` options for matching shapes by name and choosing when they arrive. The player
now clips each slide to its frame, as Excalidraw does, and brings a full-slide background in before everything else.

`mark: false` on a board's `focus()`, `zoom()` or `tour()` previews a card without marking it covered. A new example,
`examples/snapline-board`, tells the Snapline demo as a five-section talk that comes back to the board between
sections.

The player no longer shimmers when shapes scale: a shape that's only moving and scaling (in a camera move, a zoom
or a pop) is drawn once and scaled, so its hand-drawn wobble stays put instead of being redrawn on every frame.
I turns the slide counter in the corner on and off (remembered between visits, or `?nohud` in the URL), and
`excalideck record` leaves it out of videos.
