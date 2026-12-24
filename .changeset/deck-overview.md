---
"excalideck": minor
---

The library's sidebar is now the deck's overview: its slides from top to bottom as a tree, in four views (outline,
filmstrip, rows and strips, section map) that the icons at the bottom or ⌥1–⌥4 switch between. Click a slide to go
there. The deck chooser is a page below it: click the deck's name. The tree comes from two new fields in a frame's
`customData.excalideck`, which excalideck never infers: `depth` indents a slide, and `series` links consecutive
slides that build one picture. `deck.frame()` and the board's slides take both as options, and `check` warns about a
series that starts again and about values it can't use.
