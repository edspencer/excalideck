// Generates the brand kit (brand/README.md says what each file is for). Run from the repo root:
//
//   node brand/generate.mjs        (after `npm install` in website/, for sharp; `render` needs Playwright)
//
// The mark is the plugin icon (.claude-plugin/icon.png) redrawn as an SVG by rough.js, the library Excalidraw and the
// player draw with, so it has the same hand-drawn wobble. The social cards are excalideck slides: brand/card.mjs builds
// them and `excalideck render` takes the picture. Everything is seeded, so a re-run gives the same files.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const BRAND = dirname(fileURLToPath(import.meta.url));
const ROOT = join(BRAND, "..");
const out = (name) => join(BRAND, name);
const sharp = createRequire(join(ROOT, "website", "package.json"))("sharp");

// rough.js is vendored for the browser as a global; run it in a context to get at it.
const ctx = {};
vm.createContext(ctx);
vm.runInContext(`${readFileSync(join(ROOT, "player/vendor/rough.js"), "utf8")};this.rough = rough;`, ctx);
const gen = ctx.rough.generator();

// Excalidraw's palette, as the builder uses it (lib/excalideck.mjs PALETTE): [stroke, fill].
const C = {
  green: ["#2f9e44", "#b2f2bb"],
  blue: ["#1971c2", "#a5d8ff"],
  violet: ["#6741d9", "#d0bfff"],
  yellow: ["#f08c00", "#ffec99"],
  region: ["#1971c2", "#e7f5ff"],
  ink: "#1e1e1e",
};

const roundRect = (x, y, w, h, r) =>
  `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}` +
  `H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;

/** SVG elements for one rough.js drawable. */
function svgOf(drawable, dash) {
  return gen
    .toPaths(drawable)
    .map((p) => {
      const isFill = p.fill && p.fill !== "none";
      const dashAttr = dash && !isFill ? ` stroke-dasharray="${dash}"` : "";
      return `<path d="${p.d}" stroke="${p.stroke}" stroke-width="${p.strokeWidth}" fill="${p.fill ?? "none"}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`;
    })
    .join("");
}

const box = (x, y, w, h, [stroke, fill], seed, o = {}) =>
  svgOf(
    gen.path(roundRect(x, y, w, h, Math.min(w, h) * 0.22), {
      seed, stroke, fill, fillStyle: "solid", strokeWidth: o.sw ?? 2, roughness: 0.55, bowing: 0.4, disableMultiStroke: true, preserveVertices: true,
    }),
    o.dash,
  );

/** The mark, on a 64×64 grid: a box with an arrow into a region holding three more, the drill-down in one picture. */
function mark() {
  const parts = [
    box(26, 6, 34, 34, C.region, 3, { dash: "4 3", sw: 2 }),
    box(31, 11, 11, 10, C.blue, 4),
    box(45, 11, 10, 10, C.violet, 5),
    box(31, 25, 24, 9, C.yellow, 6),
    box(4, 36, 20, 20, C.green, 7, { sw: 2.4 }),
    svgOf(gen.curve([[24, 41], [31, 42], [37, 36]], { seed: 8, stroke: C.ink, strokeWidth: 2.2, roughness: 0.4, disableMultiStroke: true })),
    svgOf(gen.linearPath([[32, 33.5], [37.5, 35.5], [36, 41]], { seed: 9, stroke: C.ink, strokeWidth: 2.2, roughness: 0.3, disableMultiStroke: true })),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">\n<title>excalideck</title>\n${parts.join("\n")}\n</svg>\n`;
}

/** ICO holding PNGs (supported everywhere that matters since Vista). */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

const svg = mark();
writeFileSync(out("mark.svg"), svg);
copyFileSync(out("mark.svg"), out("favicon.svg"));

const png = (size, pad = 0, bg = { r: 0, g: 0, b: 0, alpha: 0 }) =>
  sharp(Buffer.from(svg), { density: (72 * (size - 2 * pad)) / 64 })
    .resize(size - 2 * pad, size - 2 * pad)
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: bg })
    .flatten(bg.alpha ? { background: bg } : false)
    .png()
    .toBuffer();

writeFileSync(out("favicon.ico"), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(size) })))));
const white = { r: 255, g: 255, b: 255, alpha: 1 };
writeFileSync(out("apple-touch-icon.png"), await png(180, 18, white));
writeFileSync(out("icon-512.png"), await png(512, 40, white));

// The social cards: excalideck slides, rendered by excalideck.
const tmp = mkdtempSync(join(tmpdir(), "excalideck-brand-"));
try {
  for (const [name, w, h] of [["og-image", 1200, 630], ["social-preview", 1280, 640]]) {
    const deck = join(tmp, `${name}.excalidraw`);
    execFileSync(process.execPath, [join(BRAND, "card.mjs"), deck, String(w), String(h)], { stdio: "inherit" });
    execFileSync(process.execPath, [join(ROOT, "bin/excalideck"), "render", deck, "--out", join(tmp, name), "--scale", "2"], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    const shot = join(tmp, name, "01.png");
    writeFileSync(out(`${name}.png`), await sharp(readFileSync(shot)).resize(w, h).png().toBuffer());
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log("brand/: mark.svg favicon.svg favicon.ico apple-touch-icon.png icon-512.png og-image.png social-preview.png");
