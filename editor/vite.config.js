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

export default defineConfig({
  root: here,
  base: "/editor/",
  plugins: [react(), fonts()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 4000, sourcemap: false },
  server: { port: 5331, proxy: { "/api": "http://127.0.0.1:5330", "/player": "http://127.0.0.1:5330", "/src": "http://127.0.0.1:5330", "/deck.excalidraw": "http://127.0.0.1:5330" } },
});
