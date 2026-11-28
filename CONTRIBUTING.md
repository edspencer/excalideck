# Working on excalideck

```
player/         the presenter: index.html + player.js (ES module, canvas + rough.js), fonts, vendor
src/scene.js    shared by player and CLI: load .excalidraw → slides, element keys, match() between slides
src/check.js    layout lint + transition report (pure Node)
src/metrics.js  measured glyph widths for the bundled fonts, so Node can size text without a canvas
lib/            the builder library (Deck / Frame)
cli/            the `excalideck` command; register.mjs lets talk scripts `import "excalideck"`
skills/         the Claude Code skill (SKILL.md + api.md), the main way people use this
examples/       snapline/build.mjs → snapline.excalidraw (the demo, and a template)
media/          README GIFs and video
```

- `npm test` runs the tests. `npm run build:example && npm run check:example` must stay at 0 errors and 0 warnings.
- The player is served from the repo root (GitHub Pages serves `main` at `/`), so `player/` imports `../src/`.
- Matching logic lives only in `src/scene.js`. If the player's behaviour changes, `check` should report it the same way.
- To regenerate the media: `node bin/excalideck record examples/snapline/snapline.excalidraw --out /tmp/s.webm`,
  then cut GIFs with ffmpeg at the printed timestamps.
- `claude plugin validate .` checks the plugin and marketplace manifests.
