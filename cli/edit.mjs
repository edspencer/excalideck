// `excalideck edit`: the slide editor's server. It serves the editor (editor/dist, built at publish time), the player
// (for Present and thumbnails) and a small API over the deck folder. All the deck logic runs in the browser, with the
// same src/deck/ code the CLI uses; this side only reads, writes safely and watches (deck-store.mjs).
//
//   GET  /api/deck          the folder's text files with hashes, and its images; or, when started on an .excalidraw
//                           file, an offer to convert it
//   PUT  /api/files         { writes: { path: { base, text } } } → 200 { files } or 409 { stale, current }
//   GET  /api/events        Server-Sent Events: `changed` with every file's hash, whenever the folder changes
//   GET  /api/images/<name> an image from the deck's images/
//   PUT  /api/images/<name> add one (an agenda card's picture): the body is the image's bytes
//   POST /api/convert       convert the .excalidraw file into a new folder beside it, then edit that
//   GET  /deck.excalidraw   the deck compiled from disk, for the player
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { readAll, readImage, recover, watchDeck, writeFiles, writeImage } from "./deck-store.mjs";
import { isDeckDir, readDeck, writeDeck } from "../src/deck/node.js";
import { toExcalidrawScene } from "../src/deck/compile.js";
import { convert } from "../src/deck/convert.js";
import { setPrecision } from "../src/deck/format.js";

export const EDITOR_DIST = (root) => join(root, "editor", "dist");

/** Where a converted copy of `file` goes: beside it, named like it, never over anything that's there. */
export function convertTarget(file) {
  const base = file.replace(/\.excalidraw$/i, "");
  let dir = `${base}.deck`, n = 2;
  while (existsSync(dir) && !isDeckDir(dir)) dir = `${base}-${n++}.deck`;
  return dir;
}

/**
 * The editor's side of the server. `start` is a deck folder or an .excalidraw file. Returns { handle(req, res, p),
 * close(), get dir() }: handle answers the editor's routes and returns false for anything else.
 */
export function createEditor({ start, version, log = () => {} }) {
  const state = { dir: isDeckDir(start) ? resolve(start) : null, file: isDeckDir(start) ? null : resolve(start), stop: null, clients: new Set() };
  const send = (res, code, doc) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(doc)); };
  const broadcast = (event, doc) => { for (const c of state.clients) c.write(`event: ${event}\ndata: ${JSON.stringify(doc)}\n\n`); };
  function open(dir) {
    state.stop?.();
    state.dir = dir;
    const did = recover(dir);
    if (did) log(`${basename(dir)}: ${did}`);
    state.stop = watchDeck(dir, (sig) => broadcast("changed", sig));
  }
  if (state.dir) open(state.dir);
  const hb = setInterval(() => { for (const c of state.clients) c.write(": still here\n\n"); }, 20000);
  hb.unref?.();

  function body(req) {
    return new Promise((ok, fail) => {
      const parts = []; let n = 0;
      req.on("data", (b) => { n += b.length; if (n > 50e6) { fail(new Error("too big")); req.destroy(); } else parts.push(b); });
      req.on("end", () => { try { ok(JSON.parse(Buffer.concat(parts).toString("utf8") || "{}")); } catch (e) { fail(e); } });
      req.on("error", fail);
    });
  }

  function handle(req, res, p) {
    if (!p.startsWith("/api/") && p !== "/deck.excalidraw" && p !== "/" && p !== "/editor") return false;
    // Only this machine's pages may use it: a page elsewhere can't set the header without asking first (CORS), and
    // the Host check stops a DNS-rebinding page pretending to be local.
    const host = String(req.headers.host || "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) return send(res, 403, { error: "forbidden" }), true;
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-excalideck"] !== "1") return send(res, 403, { error: "forbidden" }), true;
    if (p === "/" || p === "/editor") { res.writeHead(302, { location: "/editor/" }); res.end(); return true; }
    if (p === "/api/deck") {
      if (!state.dir) {
        const target = convertTarget(state.file);
        return send(res, 200, { convert: { file: basename(state.file), target: basename(target), exists: isDeckDir(target) } }), true;
      }
      const { files, images } = readAll(state.dir);
      send(res, 200, { name: basename(state.dir), version, files, images });
      return true;
    }
    if (p === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(": hello\n\n");
      state.clients.add(res);
      req.on("close", () => state.clients.delete(res));
      return true;
    }
    if (p === "/api/files" && req.method === "PUT") {
      if (!state.dir) return send(res, 409, { error: "no deck folder yet" }), true;
      body(req).then((doc) => {
        const r = writeFiles(state.dir, doc.writes || {});
        send(res, r.ok ? 200 : 409, r);
      }).catch((e) => send(res, 400, { error: e.message }));
      return true;
    }
    if (p.startsWith("/api/images/") && req.method === "PUT") {
      if (!state.dir) return send(res, 409, { error: "no deck folder yet" }), true;
      const chunks = []; let size = 0, over = false;
      req.on("data", (c) => { size += c.length; if (size > 20 * 1024 * 1024 + 1) over = true; else chunks.push(c); });
      req.on("end", () => {
        if (over) return send(res, 413, { error: "an image up to 20 MB" });
        const r = writeImage(state.dir, decodeURIComponent(p.slice("/api/images/".length)), Buffer.concat(chunks));
        send(res, r.ok ? 200 : r.status, r);
      });
      return true;
    }
    if (p.startsWith("/api/images/")) {
      const im = state.dir && readImage(state.dir, p.slice("/api/images/".length));
      if (!im) { res.writeHead(404); res.end(); return true; }
      res.writeHead(200, { "content-type": im.type, "cache-control": "no-store" }); res.end(im.body);
      return true;
    }
    if (p === "/api/convert" && req.method === "POST") {
      if (state.dir) return send(res, 409, { error: "already editing a deck folder" }), true;
      try {
        const dir = convertTarget(state.file);
        if (!isDeckDir(dir)) {
          setPrecision(15); // keep every number exactly, so the converted deck looks the same
          try { const { deck } = convert(JSON.parse(readFileSync(state.file, "utf8"))); writeDeck(dir, deck); } finally { setPrecision(2); }
          log(`converted ${basename(state.file)} into ${basename(dir)}/ (the .excalidraw file is unchanged)`);
        }
        open(dir);
        send(res, 200, { dir: basename(dir) });
      } catch (e) { send(res, 500, { error: e.message }); }
      return true;
    }
    if (p === "/deck.excalidraw") {
      if (!state.dir) { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }); res.end(readFileSync(state.file)); return true; }
      try {
        const text = JSON.stringify(toExcalidrawScene(readDeck(state.dir)));
        res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }); res.end(text);
      } catch (e) { res.writeHead(500, { "content-type": "text/plain" }); res.end(`can't compile the deck: ${e.message}`); }
      return true;
    }
    return false;
  }
  return { handle, close: () => { state.stop?.(); clearInterval(hb); for (const c of state.clients) c.end(); }, get dir() { return state.dir; }, get file() { return state.file; } };
}

