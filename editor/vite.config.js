// Builds the slide editor into editor/dist, served by `excalideck library` and `excalideck edit` at /editor/. Run by `npm run build:editor`,
// and by `prepack`, so the published package carries it and needs no install step or runtime dependency.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));
// Excalidraw's fonts, but not Xiaolai (its Chinese, Japanese and Korean fallback: 12 MB). The player never drew it,
// and CJK text falls back to a system font while editing. Nor Liberation Sans, which Excalidraw uses only in server-side
// exports, and ships in a version with unclear licence terms. The rest are listed in licences/fonts.txt.
const SKIP_FONTS = new Set(["Xiaolai", "Liberation"]);
const fonts = () => ({
  name: "excalidraw-fonts",
  closeBundle() {
    const from = join(here, "../node_modules/@excalidraw/excalidraw/dist/prod/fonts"), to = join(here, "dist/fonts");
    rmSync(to, { recursive: true, force: true });
    for (const f of readdirSync(from)) if (!SKIP_FONTS.has(f)) cpSync(join(from, f), join(to, f), { recursive: true });
  },
});

// Excalidraw asks esm.sh, a public server, for any font file it can't find where it's served from. The editor asks nobody:
// a character none of its own fonts have is drawn in a system font. The build stops if Excalidraw moves the address.
const FALLBACK = /`https:\/\/esm\.sh\/[^]*?\/dist\/prod\/`/;
const ownFontsOnly = () => {
  let found = false;
  return {
    name: "excalidraw-own-fonts-only", apply: "build",
    transform(code, id) { if (id.includes("@excalidraw/excalidraw") && FALLBACK.test(code)) { found = true; return { code: code.replace(FALLBACK, 'new URL("/editor/", window.location.href).href'), map: null }; } },
    buildEnd(err) { if (!err && !found) this.error("Excalidraw's font fallback address isn't where it was: see ownFontsOnly in vite.config.js"); },
  };
};

// Excalidraw's translations load only when its language is switched, which the editor doesn't offer: English stays.
const englishOnly = () => ({
  name: "excalidraw-english-only",
  enforce: "pre",
  resolveId(id, from) {
    if (from?.includes("@excalidraw/excalidraw") && /^\.\/locales\/(?!en-)[a-z]{2,3}-[A-Z]{2}-[A-Z0-9]{8}\.js$/.test(id)) return "\0no-locale";
  },
  load(id) { if (id === "\0no-locale") return "export default {};"; },
});

// The licences of every package that ends up in the bundle, as dist/THIRD_PARTY.txt: they ask to travel with the code.
// Some packages leave the text out of what they publish; theirs is copied from their repository into licences/. A new
// package with no text stops the build, so it can't ship without one.
const licence = (name) => readFileSync(join(here, "licences", name), "utf8").trim();
const REPO_LICENCE = [[/^@radix-ui\//, "radix-ui.txt"], [/^@excalidraw\/excalidraw$/, "excalidraw.txt"]];
const licences = () => ({
  name: "third-party-licences",
  generateBundle(_, bundle) {
    const dirs = new Set();
    for (const c of Object.values(bundle)) for (const id of Object.keys(c.modules ?? {})) {
      const m = /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/?]+)\//.exec(id); if (m) dirs.add(m[1]);
    }
    const parts = [...dirs].sort().map((d) => {
      const pkg = JSON.parse(readFileSync(join(d, "package.json"), "utf8")), f = readdirSync(d).find((x) => /^(licen[sc]e|copying)/i.test(x));
      const own = REPO_LICENCE.find(([re]) => re.test(pkg.name))?.[1];
      if (!f && !own) this.error(`${pkg.name} has no licence file: add its text to editor/licences/ and name it in REPO_LICENCE`);
      return `${pkg.name} ${pkg.version} (${typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "see below"})\n\n${f ? readFileSync(join(d, f), "utf8").trim() : licence(own)}`;
    });
    this.emitFile({ type: "asset", fileName: "THIRD_PARTY.txt", source: `The slide editor's bundle includes these packages and fonts.\n\n${[...parts, licence("fonts.txt")].join(`\n\n${"-".repeat(80)}\n\n`)}\n` });
  },
});

export default defineConfig({
  root: here,
  base: "/editor/",
  plugins: [ownFontsOnly(), englishOnly(), react(), fonts(), licences()],
  resolve: { alias: { "@excalidraw/mermaid-to-excalidraw": join(here, "src/no-mermaid.js") } },
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 4000, sourcemap: false },
  server: { port: 5331, proxy: { "/api": "http://127.0.0.1:5330", "/player": "http://127.0.0.1:5330", "/src": "http://127.0.0.1:5330", "/library": "http://127.0.0.1:5330", "/deck": "http://127.0.0.1:5330" } },
});
