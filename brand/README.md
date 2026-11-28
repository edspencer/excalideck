# excalideck brand kit

The mark is the plugin icon redrawn: a box with an arrow into a dashed region that holds three more. That's the
drill-down, the move excalideck is known for, in one picture. Unlike most tools' chrome, it's **hand-drawn on
purpose**: excalideck is a presenter for hand-drawn diagrams, and the mark is drawn by rough.js, the library Excalidraw
and the player draw with.

## Files

| File | What it is | Use it for |
|---|---|---|
| `generate.mjs` | Builds every file below. **The source of everything else.** | See "Regenerating" |
| `card.mjs` | The social card, as an excalideck builder script | Read by `generate.mjs` |
| `mark.svg` | The mark, 64×64 | Anywhere a square icon is needed; the docs site header |
| `favicon.svg` | A copy of `mark.svg` | `<link rel="icon" type="image/svg+xml">` |
| `favicon.ico` | 16, 32 and 48px PNGs in one ICO | `<link rel="icon" sizes="32x32">`, `/favicon.ico` |
| `apple-touch-icon.png` | 180×180 on white (iOS rounds the corners) | `<link rel="apple-touch-icon">` |
| `icon-512.png` | 512×512 on white | Anywhere a large square raster is wanted |
| `og-image.png` | 1200×630 card | `og:image` / `twitter:image` on the docs site |
| `social-preview.png` | 1280×640 card | GitHub repo Settings → Social preview |

The plugin's own icon (`.claude-plugin/icon.png`) is the original drawing this was taken from, and stays as it is.

## Colours

Excalidraw's palette, the same `[stroke, fill]` pairs as the builder's `PALETTE`: green `#2f9e44`/`#b2f2bb`, blue
`#1971c2`/`#a5d8ff`, violet `#6741d9`/`#d0bfff`, yellow `#f08c00`/`#ffec99`, the region's pale blue `#e7f5ff`, and
ink `#1e1e1e`. The docs site's accent is the blue.

## Regenerating

```sh
(cd website && npm install)   # for sharp
node brand/generate.mjs       # needs Playwright for the cards, as `excalideck render` does
```

Everything is seeded, so the output only changes when the drawing does. Commit the results. The docs site copies
what it needs from here on every build (`website/scripts/copy-from-repo.mjs`), so there's nothing to sync by hand.
