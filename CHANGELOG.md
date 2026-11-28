# excalideck

## 0.1.0

The first version, never published to npm: installed from a checkout or as the Claude Code plugin.

- Present a `.excalidraw` file as a slide deck, one frame per slide, with shapes morphing between slides: they move,
  zoom open into the region with the same name, draw themselves in and clone out, and arrows stay attached.
- A builder library (`excalideck`) that sizes boxes to their labels and binds arrows, and a layout checker
  (`excalideck check`) that reports overlaps, labels that don't fit, arrows through boxes and what each transition
  will do.
- `excalideck new`, `build`, `dev`, `serve`, `render`, `record`, `doctor` and `busy`, following Ed's CLI contract 1.0.
- A Claude Code plugin with a skill for planning and building decks.
