# Hosted Excalideck

The library, slide editor and player as a static website. Decks are kept in each visitor's own browser (IndexedDB).
There are no accounts, no server and no analytics, and a deck never leaves the browser unless its owner exports it.

```sh
npm ci
npm run build:editor
npm run build:hosted          # into hosted/dist
```

Put `hosted/dist` on any static host, at the top of a domain or subdomain (not in a sub-folder). Set
`EXCALIDECK_URL=https://your.address` when building to name it as the pages' canonical address. Nothing else depends on
the address.

**Choose the address once.** A browser keeps data per address, so moving the site leaves everyone's decks behind at the
old one. Give it an address of its own too: another site at the same address could read the decks.

## Headers

`hosted/dist/_headers` holds the security headers, in the form Cloudflare Pages and Netlify read. On another host, set
the same ones yourself. The `Content-Security-Policy` matters most: people import decks made by others, and it stops
anything in one from running a script or sending data out.

## Cloudflare Pages

| Setting | Value |
|---|---|
| Root directory | (the repo's root) |
| Build command | `npm ci && npm run build:editor && npm run build:hosted` |
| Build output directory | `hosted/dist` |
| Environment variables | `EXCALIDECK_URL`, the address |

Preview deployments have addresses of their own, so decks made in one stay there.
