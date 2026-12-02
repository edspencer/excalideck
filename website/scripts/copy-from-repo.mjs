// Copies the live player, and what it needs, from the repo into public/, so the site serves it at /player/. Also the
// brand kit's icons and social card, and the README's GIFs.
//
// The repo stays the only source: these copies are gitignored and remade before every `dev` and `build` (npm runs
// `prebuild` before `build`). Cloudflare Pages builds with website/ as its root directory but checks out the whole
// repo, so ../player is reachable; Paddock's site copies ../openapi-site the same way.
//
// The layout mirrors the repo's because the player finds its files by relative path: player.js imports
// ../src/scene.js, and with no ?file= it opens ../examples/snapline/snapline.excalidraw.
import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(site, '..');

const copies = [
	['player', 'public/player'],
	['src/scene.js', 'public/src/scene.js'],
	['src/metrics.js', 'public/src/metrics.js'],
	['examples/snapline/snapline.excalidraw', 'public/examples/snapline/snapline.excalidraw'],
	['examples/board/board.excalidraw', 'public/examples/board/board.excalidraw'],
	['examples/snapline-board/snapline-board.excalidraw', 'public/examples/snapline-board/snapline-board.excalidraw'],
	['media', 'public/media'],
	// The brand kit (brand/README.md). The header logo goes through astro:assets, so it lives under src/.
	['brand/favicon.svg', 'public/favicon.svg'],
	['brand/favicon.ico', 'public/favicon.ico'],
	['brand/apple-touch-icon.png', 'public/apple-touch-icon.png'],
	['brand/og-image.png', 'public/og-image.png'],
	['brand/mark.svg', 'src/assets/mark.svg'],
];

for (const [from, to] of copies) {
	const src = join(repo, from);
	if (!existsSync(src)) {
		console.error(`copy-from-repo: ${src} not found. Is this a full checkout of the repo?`);
		process.exit(1);
	}
	rmSync(join(site, to), { recursive: true, force: true });
	cpSync(src, join(site, to), { recursive: true, filter: (p) => !p.endsWith('.mp4') });
	console.log(`${from} -> website/${to}`);
}
