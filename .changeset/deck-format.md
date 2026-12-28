---
"excalideck": minor
---

Experimental: a deck can be a folder of text files, one per slide, instead of one `.excalidraw` file. Build-up steps
say only what changes, repeated looks are named once, and the agenda's slides are made from the board with a camera.
`excalideck convert` writes a folder from an `.excalidraw` deck and `excalideck export` writes it back; `serve`,
`check`, `render` and `record` take a folder too. The player now exposes `__deck.timeline(from, to)` for tests.
