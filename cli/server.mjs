// The local server behind `excalideck serve`, and behind `render` and `record`. It serves the player from this
// package, the deck being presented at /deck.excalidraw, and the two endpoints the CLI contract asks for
// (SPEC §8): /api/health and /api/busy. Loopback only — see AGENTS.md.
import http from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isDeckDir, readDeckText } from "./deck-source.mjs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { listLibrary, readConfig, resolveDeckId } from "./library.mjs";
import { createEditor } from "./edit.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".excalidraw": "application/json",
  ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".webm": "video/webm", ".mp4": "video/mp4",
};

export const HOST = "127.0.0.1";

/**
 * @param {object} o
 * @param {string} o.root      this package's root, holding player/ and src/
 * @param {string} o.version   printed by /api/health and /api/busy
 * @param {string} [o.deckFile] the deck to serve at /deck.excalidraw
 * @param {string} [o.outDir]  a folder to expose at /out/ (the render contact sheet)
 * @param {object} [o.editor]  the slide editor (cli/edit.mjs): its routes first, and the built editor at /editor/
 * @param {object} [o.library] library mode instead of one deck: { configFile } or { config } (a fixed one, for
 *   folders named on the command line). / is the picker, /api/decks the list and /deck/<id> each deck.
 */
export function createServer(o) {
  const folder = o.deckFile && isDeckDir(o.deckFile); // a deck folder is compiled to .excalidraw on each request
  const deckDir = o.deckFile ? (folder ? resolve(o.deckFile) : dirname(resolve(o.deckFile))) : undefined;
  let inflight = 0;
  const editors = new Map(), closers = []; // library mode: deck path → its editor's URL (a promise)
  const editorFor = (file) => {
    if (!editors.has(file)) {
      const editor = createEditor({ start: file, version: o.version });
      const { server: s } = createServer({ root: o.root, version: o.version, editor });
      s.unref(); // the library keeps the process going, not its editors
      editors.set(file, listen(s, 0).then((l) => { closers.push(() => { editor.close(); s.close(); }); return `${l.base}/editor/`; }, (err) => { editors.delete(file); throw err; }));
    }
    return editors.get(file);
  };
  const server = http.createServer((req, res) => {
    inflight++;
    res.on("close", () => inflight--);
    const send = (code, type, body) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    const json = (code, doc) => send(code, "application/json", `${JSON.stringify(doc)}\n`);
    let p;
    try { p = decodeURIComponent(new URL(req.url, "http://localhost").pathname); } catch { return send(400, "text/plain", "bad request"); }

    // SPEC §8. Both must answer without auth; /api/busy must be cheap and must not walk the disk.
    if (p === "/api/health") return json(200, { ok: true, version: o.version });
    if (p === "/api/busy") return json(200, { busy: false, version: o.version, counts: {} });
    if (o.editor && o.editor.handle(req, res, p)) return;
    if (o.editor && p.startsWith("/editor/")) { // the built editor: editor/dist
      const f = join(o.root, "editor", "dist", p.slice("/editor/".length) || "index.html");
      if (!f.startsWith(join(o.root, "editor", "dist"))) return send(403, "text/plain", "forbidden");
      if (!existsSync(f) || !statSync(f).isFile()) return send(404, "text/plain", "not found");
      res.writeHead(200, { "content-type": MIME[extname(f)] ?? "application/octet-stream", "cache-control": p.includes("/assets/") ? "max-age=31536000, immutable" : "no-store" });
      return res.end(readFileSync(f));
    }

    if (o.library) {
      // The config is read on every request, so an edit to it shows up on the next refresh. Nothing is cached.
      let config;
      try { config = o.library.config ?? readConfig(o.library.configFile); }
      catch (err) { if (p === "/api/decks") return json(500, { error: err.message }); config = { folders: [], decks: [] }; }
      if (p === "/") { res.writeHead(302, { location: "/library/" }); return res.end(); }
      if (p === "/api/decks") return json(200, { ...listLibrary(config, o.library.configFile ?? null), version: o.version });
      // Read-only for now. Editing in the library later is a PUT here, on the same id.
      if (p.startsWith("/deck/")) {
        if (req.method !== "GET" && req.method !== "HEAD") return send(405, "text/plain", "method not allowed");
        const file = resolveDeckId(config, p.slice("/deck/".length));
        if (!file) return send(404, "text/plain", "not in the library");
        if (isDeckDir(file)) {
          try { return send(200, MIME[".excalidraw"], readDeckText(file)); }
          catch (err) { return send(500, "text/plain", `can't read the deck: ${err.message}`); }
        }
        return send(200, MIME[".excalidraw"], readFileSync(file));
      }
      // Edit a deck: the slide editor on it, on a port of its own (one per deck, kept while the library runs)
      if (p.startsWith("/api/edit/")) {
        const host = String(req.headers.host || "").replace(/:\d+$/, "");
        if (req.method !== "POST" || req.headers["x-excalideck"] !== "1" || !["127.0.0.1", "localhost", "[::1]"].includes(host)) return json(403, { error: "forbidden" });
        const file = resolveDeckId(config, p.slice("/api/edit/".length));
        if (!file) return json(404, { error: "not in the library" });
        editorFor(file).then((url) => json(200, { url }), (err) => json(500, { error: err.message }));
        return;
      }
    }

    if (p === "/") { res.writeHead(302, { location: `/player/?file=/deck.excalidraw${o.watch ? "&watch" : ""}` }); return res.end(); }

    let fsPath;
    if (p === "/deck.excalidraw" && folder) {
      try { return send(200, MIME[".excalidraw"], readDeckText(o.deckFile)); }
      catch (err) { return send(500, "text/plain", `can't read the deck: ${err.message}`); }
    }
    if (p === "/deck.excalidraw" && o.deckFile) fsPath = resolve(o.deckFile);
    else if (o.outDir && p.startsWith("/out/")) fsPath = join(o.outDir, basename(p));
    else if (deckDir && p.startsWith("/media/")) fsPath = join(deckDir, p.slice("/media/".length)); // images beside the deck
    else fsPath = join(o.root, p);

    const allowed = [o.root, o.outDir, deckDir].filter(Boolean);
    const inside = allowed.some((dir) => fsPath === resolve(dir) || fsPath.startsWith(resolve(dir) + "/"));
    if (!inside && fsPath !== (o.deckFile && resolve(o.deckFile))) return send(403, "text/plain", "forbidden");
    if (existsSync(fsPath) && statSync(fsPath).isDirectory()) fsPath = join(fsPath, "index.html");
    if (!existsSync(fsPath) || !statSync(fsPath).isFile()) return send(404, "text/plain", "not found");
    send(200, MIME[extname(fsPath)] ?? "application/octet-stream", readFileSync(fsPath));
  });
  server.on("close", () => { for (const c of closers.splice(0)) c(); });
  server.on("connection", (s) => s.unref()); // a kept-alive browser connection mustn't hold a stopping process open
  return { server, get inflight() { return inflight; } };
}

/** Listens on loopback. `port` 0 picks a free one; a port in use rejects with EADDRINUSE. */
export function listen(server, port) {
  return new Promise((res, rej) => {
    server.once("error", rej);
    server.listen(port, HOST, () => {
      const actual = server.address().port;
      res({ port: actual, base: `http://${HOST}:${actual}`, url: `http://${HOST}:${actual}/player/?file=/deck.excalidraw`,
        close: () => new Promise((done) => server.close(done)) });
    });
  });
}
