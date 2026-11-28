# excalideck docs site

The documentation site for excalideck, served at **https://excalideck.edspencer.net**: Astro 7 and Starlight 0.42,
so it needs Node 22.12 or later. It's modelled on Localidraw's site.

A standalone package: it isn't part of the root `excalideck` package, so it never affects the CLI's tests or the npm
tarball. The build tools are in `dependencies`, not `devDependencies`, so a plain `npm install` works even with
`NODE_ENV=production`, which is what Cloudflare's build does.

## Develop

```bash
cd website
npm install
npm run dev                       # a dev server
npm run build && npm run preview  # build, then serve the built site
npm run check-links               # after a build: every internal link and #fragment in dist/ resolves
```

## Structure

- `src/content/docs/`: the pages (`.md` / `.mdx`, with Starlight frontmatter). `index.mdx` is the home page
  (Starlight's splash template), with the live player embedded.
- `astro.config.mjs`: the site config and **the sidebar, which is maintained by hand**: Starlight doesn't discover
  pages. Add a new page there; `npm test` in the repo root fails on a page missing from it, or an entry without a page.
- `src/site.mjs`: the site's URL, repo, tagline and **the default port**, a copy of `DEFAULT_PORT` in
  `cli/paths.mjs`. MDX pages import it; code blocks can't, so they write the number out. `npm test` in the root checks
  the copy, and every `127.0.0.1:` / `localhost:` port in the pages.
- `src/styles/custom.css`: Excalidraw's blue as the accent, Assistant (Excalidraw's UI font) for text, and Excalifont,
  the font decks are drawn in, for headings.
- `scripts/copy-from-repo.mjs`: see below.
- `scripts/check-links.mjs`: the link checker, with no dependencies. CI runs it.

Link pages site-relative, with the trailing slash: `/matching/`, `/transitions/#appear-styles`.

## What's copied from the repo

`scripts/copy-from-repo.mjs` runs before every `dev` and `build`. It copies, into gitignored paths:

| From the repo | To | For |
| --- | --- | --- |
| `player/`, `src/scene.js`, `src/metrics.js` | `public/player/`, `public/src/` | the live player at `/player/`, embedded on the home page |
| `examples/snapline/snapline.excalidraw` | `public/examples/snapline/` | the deck the player opens by default |
| `media/` (not the MP4) | `public/media/` | the GIFs and screenshots in the pages |
| `brand/favicon.*`, `apple-touch-icon.png`, `og-image.png` | `public/` | icons and the social card |
| `brand/mark.svg` | `src/assets/mark.svg` | the header logo |

So the repo is the only source: change the player or the brand kit there, and the next deploy has it. The layout
under `public/` mirrors the repo's because the player finds its files by relative path. This works on Cloudflare
because it checks out the whole repo and only runs the build from `website/` (Paddock's site relies on the same).

## Deploy

Built and served by **Cloudflare Pages** from the GitHub repo (its git integration, no GitHub Actions). Create the
project in the Cloudflare dashboard (Workers & Pages → Create → Pages → Connect to Git) with:

| Setting | Value |
| --- | --- |
| Repository | `edspencer/excalideck` |
| Framework preset | Astro (or None) |
| Production branch | `main` |
| Root directory | `website` |
| Build command | `npm install && npm run build` |
| Build output directory | `dist` |
| Node version | 22, read from `website/.node-version` (no setting needed) |
| Environment variables | none |
| Custom domain | `excalideck.edspencer.net` (Custom domains → Set up a domain; Cloudflare adds the CNAME if `edspencer.net` is on Cloudflare DNS) |

Every PR then gets a preview deployment too. CI's "Docs site build" job builds the site and checks its links on any
PR that touches it, or anything it copies, so a broken build is caught before it merges.

There are no analytics, no Pages Functions and no secrets.
