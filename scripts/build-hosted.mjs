// Builds the hosted version into hosted/dist: the library, the editor and the player as static files, with decks kept in
// the visitor's own browser (src/store/browser.js). There's no server behind it, so any static host will do.
//
//   npm run build:hosted                              # works at whatever address it's put
//   EXCALIDECK_URL=https://example.com npm run build:hosted   # also names that address as the pages' canonical one
//
// The pages are the ones the local library serves. All this adds is a <meta> that says which store to use, and the
// headers in _headers (Cloudflare Pages and Netlify read that file; hosted/README.md has them for others).
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = process.argv[2] ?? join(root, "hosted", "dist");
const url = process.env.EXCALIDECK_URL?.trim().replace(/\/+$/, "");
if (url && !/^https:\/\/[^/\s"<>]+$/.test(url)) { console.error(`EXCALIDECK_URL should be an address like https://example.com (got ${url})`); process.exit(1); }
if (!existsSync(join(root, "editor/dist/index.html"))) { console.error("the editor isn't built: run `npm run build:editor` first"); process.exit(1); }

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const copy = (from, to = from) => cpSync(join(root, from), join(out, to), { recursive: true });
copy("library"); copy("player"); copy("editor/dist", "editor");
for (const f of ["src/scene.js", "src/metrics.js", "src/store", "examples/snapline/snapline.excalidraw", "LICENSE"]) copy(f);
for (const f of readdirSync(join(root, "src/deck"))) if (f !== "node.js") copy(`src/deck/${f}`); // node.js reads the disk
copy("brand/favicon.svg", "favicon.svg");

const scripts = new Set(); // the hashes of the pages' inline scripts: the only ones the policy lets run
for (const page of ["library", "editor", "player"]) {
  const file = join(out, page, "index.html");
  let html = readFileSync(file, "utf8");
  if (!html.includes("<head>")) throw new Error(`${page}/index.html has no <head>`);
  html = html.replace("<head>", `<head>\n  <meta name="excalideck-store" content="browser">${url ? `\n  <link rel="canonical" href="${url}/${page}/">` : ""}`);
  html = /<link rel="icon"/.test(html) ? html.replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="/favicon.svg">') : html.replace("</title>", '</title>\n  <link rel="icon" href="/favicon.svg">');
  for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) scripts.add(`'sha256-${createHash("sha256").update(js).digest("base64")}'`);
  writeFileSync(file, html);
}
writeFileSync(join(out, "index.html"), `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Excalideck</title>\n<meta http-equiv="refresh" content="0; url=/library/">\n</head>\n<body><a href="/library/">Open Excalideck</a></body>\n</html>\n`);
writeFileSync(join(out, "_redirects"), "/ /library/ 302\n");

// An imported deck can come from anyone. The pages escape what's in it; this is the second lock: no script but ours,
// and nothing can be sent anywhere. Excalidraw would like eval and wasm, to cut fonts down when it draws a component's
// preview. Without them it says so in the console and uses the whole font, which looks the same.
const policy = ["default-src 'none'", `script-src 'self' ${[...scripts].join(" ")}`, "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "img-src 'self' data: blob:", "connect-src 'self' data: blob:", "worker-src 'self' blob:", "frame-src 'self'", "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'"].join("; ");
writeFileSync(join(out, "_headers"), `/*\n  Content-Security-Policy: ${policy}\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n\n/editor/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`);
console.log(`built ${out}${url ? ` for ${url}` : ""}`);
