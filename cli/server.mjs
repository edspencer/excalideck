// The local server behind `excalideck serve`, and behind `render` and `record`. It serves the player from this
// package, the deck being presented at /deck.excalidraw, and the two endpoints the CLI contract asks for
// (SPEC §8): /api/health and /api/busy. Loopback only — see AGENTS.md.
import http from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";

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
 */
export function createServer(o) {
  const deckDir = o.deckFile ? dirname(resolve(o.deckFile)) : undefined;
  let inflight = 0;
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

    if (p === "/") { res.writeHead(302, { location: `/player/?file=/deck.excalidraw${o.watch ? "&watch" : ""}` }); return res.end(); }

    let fsPath;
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
