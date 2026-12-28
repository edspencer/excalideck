// Builds the slide editor into editor/dist, served by `excalideck edit` at /editor/. Run by `npm run build:editor`,
// and by `prepack`, so the published package carries it and needs no install step or runtime dependency.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));
// Excalidraw's fonts, but not Xiaolai (its Chinese, Japanese and Korean fallback: 12 MB). The player never drew it,
// and CJK text falls back to a system font while editing.
const fonts = () => ({
  name: "excalidraw-fonts",
  closeBundle() {
    const from = join(here, "../node_modules/@excalidraw/excalidraw/dist/prod/fonts"), to = join(here, "dist/fonts");
    rmSync(to, { recursive: true, force: true });
    for (const f of readdirSync(from)) if (f !== "Xiaolai") cpSync(join(from, f), join(to, f), { recursive: true });
  },
});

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
const licences = () => ({
  name: "third-party-licences",
  generateBundle(_, bundle) {
    const dirs = new Set();
    for (const c of Object.values(bundle)) for (const id of Object.keys(c.modules ?? {})) {
      const m = /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/?]+)\//.exec(id); if (m) dirs.add(m[1]);
    }
    const parts = [...dirs].sort().map((d) => {
      const pkg = JSON.parse(readFileSync(join(d, "package.json"), "utf8")), f = readdirSync(d).find((x) => /^(licen[sc]e|copying)/i.test(x));
      return `${pkg.name} ${pkg.version} (${typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "see below"})\n\n${f ? readFileSync(join(d, f), "utf8").trim() : `No licence file in the package. ${pkg.homepage ?? ""}`}`;
    });
    this.emitFile({ type: "asset", fileName: "THIRD_PARTY.txt", source: `The slide editor's bundle includes these packages. Its fonts come from Excalidraw's package.\n\n${parts.join(`\n\n${"-".repeat(80)}\n\n`)}\n` });
  },
});

export default defineConfig({
  root: here,
  base: "/editor/",
  plugins: [englishOnly(), react(), fonts(), licences()],
  resolve: { alias: { "@excalidraw/mermaid-to-excalidraw": join(here, "src/no-mermaid.js") } },
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 4000, sourcemap: false },
  server: { port: 5331, proxy: { "/api": "http://127.0.0.1:5330", "/player": "http://127.0.0.1:5330", "/src": "http://127.0.0.1:5330", "/deck.excalidraw": "http://127.0.0.1:5330" } },
});
