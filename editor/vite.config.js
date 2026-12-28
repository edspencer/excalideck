// Builds the slide editor into editor/dist, served by `excalideck edit` at /editor/. Run by `npm run build:editor`,
// and by `prepack`, so the published package carries it and needs no install step or runtime dependency.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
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

export default defineConfig({
  root: here,
  base: "/editor/",
  plugins: [englishOnly(), react(), fonts()],
  resolve: { alias: { "@excalidraw/mermaid-to-excalidraw": join(here, "src/no-mermaid.js") } },
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 4000, sourcemap: false },
  server: { port: 5331, proxy: { "/api": "http://127.0.0.1:5330", "/player": "http://127.0.0.1:5330", "/src": "http://127.0.0.1:5330", "/deck.excalidraw": "http://127.0.0.1:5330" } },
});
