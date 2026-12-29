// The slide editor's side of the library server (`excalideck library`, and `excalideck edit`, a library of one deck).
// Every route names its deck by the id the library lists it under, and reads it through the library, so a deck the
// library doesn't have can't be reached. All the deck logic runs in the browser, with the same src/deck/ code the CLI
// uses; this side only reads, writes safely and watches (deck-store.mjs).
//
//   GET  /api/deck/<id>                the folder's text files with hashes, and its images; for an .excalidraw file, an
//                                      offer to convert it
//   PUT  /api/files/<id>               { writes: { path: { base, text } } } → 200 { files } or 409 { stale, current }
//   GET  /api/events/<id>              Server-Sent Events: `changed` with every file's hash, on connecting and
//                                      whenever the folder, or the .excalidraw file, changes
//   GET  /api/images/<id>?name=<name>  an image from the deck's images/
//   PUT  /api/images/<id>?name=<name>  add one (an agenda card's picture): the body is the image's bytes
//   POST /api/convert/<id>             convert the .excalidraw file into a new folder beside it → { id }, the new deck's
//   POST /api/new/<folder>             { name } → { id }: a new deck in a folder the library lists, by the folder's name
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createDeck, hashOf, readAll, readImage, recover, signature, watchDeck, writeFiles, writeImage } from "./deck-store.mjs";
import { isDeckDir, writeDeck } from "../src/deck/node.js";
import { convert } from "../src/deck/convert.js";
import { setPrecision } from "../src/deck/format.js";
import { fileName, MAX_IMAGE } from "../src/store/rules.js";

export const EDITOR_DIST = (root) => join(root, "editor", "dist");
const ROUTE = /^\/api\/(deck|files|events|images|convert|new)\/(.+)$/s;

/** Where a converted copy of `file` goes: beside it, named like it, never over anything that's there. */
export function convertTarget(file) {
  const base = file.replace(/\.excalidraw$/i, "");
  let dir = `${base}.deck`, n = 2;
  while (existsSync(dir) && !isDeckDir(dir)) dir = `${base}-${n++}.deck`;
  return dir;
}

function readBody(req, limit) {
  return new Promise((ok, fail) => {
    const parts = []; let n = 0;
    req.on("data", (b) => { n += b.length; if (n <= limit) parts.push(b); }); // read it all, so the answer gets through
    req.on("end", () => (n > limit ? fail(Object.assign(new Error("too big"), { status: 413 })) : ok(Buffer.concat(parts))));
    req.on("error", fail);
  });
}

/**
 * `find(id)` is the path of the deck an id names, or undefined; `folder(name)`, of a folder the library lists. `converted(dir)` is told where a converted deck went,
 * and returns that folder's id. Returns { handle(req, res, path, query), close() }: handle answers the editor's
 * routes and returns false for anything else.
 */
export function createEditors({ find, folder: folderAt, converted, version, log = () => {} }) {
  const open = new Map(); // deck folder → { clients, stop }: its open editors, and the watch kept while there are any
  const recovered = new Set();
  const send = (res, code, doc) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(doc)); };
  const event = (sig) => `event: changed\ndata: ${JSON.stringify(sig)}\n\n`;

  /** Before a folder is first read or written: finish a save that an earlier run left half-done. */
  function ready(dir) {
    if (recovered.has(dir)) return;
    recovered.add(dir);
    const did = recover(dir);
    if (did) log(`${basename(dir)}: ${did}`);
  }
  function listen(dir, req, res) {
    let o = open.get(dir);
    if (!o) {
      const clients = new Set();
      o = { clients, stop: watchDeck(dir, (sig) => { for (const c of clients) c.write(event(sig)); }) };
      open.set(dir, o);
    }
    o.clients.add(res);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    res.write(event(signature(dir))); // what's there now: an editor that was away finds out what it missed
    res.on("close", () => {
      o.clients.delete(res);
      if (!o.clients.size) { o.stop(); if (open.get(dir) === o) open.delete(dir); }
    });
  }
  const beat = setInterval(() => { for (const o of open.values()) for (const c of o.clients) c.write(": still here\n\n"); }, 20000);
  beat.unref?.();

  async function answer(req, res, what, id, query) {
    const at = find(id);
    if (!at) return send(res, 404, { error: "that deck isn't in the library" });
    const path = resolve(at), folder = isDeckDir(path), method = req.method === "HEAD" ? "GET" : req.method;
    const wants = { deck: ["GET"], files: ["PUT"], events: ["GET"], images: ["GET", "PUT"], convert: ["POST"] }[what];
    if (!wants.includes(method)) return send(res, 405, { error: "method not allowed" });
    if (folder) ready(path);

    if (what === "deck") {
      if (!folder) {
        const target = convertTarget(path);
        return send(res, 200, { convert: { file: basename(path), target: basename(target), exists: isDeckDir(target) } });
      }
      // `key` is this folder's own, whatever id it's listed under: the editor files its unsaved work by it
      return send(res, 200, { name: basename(path), key: hashOf(path), version, ...readAll(path) });
    }
    if (what === "convert") {
      if (folder) return send(res, 409, { error: "it's a deck folder already" });
      const dir = convertTarget(path);
      if (!isDeckDir(dir)) {
        setPrecision(15); // keep every number exactly, so the converted deck looks the same
        try { const { deck } = convert(JSON.parse(readFileSync(path, "utf8"))); writeDeck(dir, deck); } finally { setPrecision(2); }
        log(`converted ${basename(path)} into ${basename(dir)}/ (the .excalidraw file is unchanged)`);
      }
      return send(res, 200, { id: converted(dir) });
    }
    if (what === "events") return listen(path, req, res);
    if (!folder) return send(res, 409, { error: "no deck folder yet" });
    if (what === "files") {
      const doc = JSON.parse((await readBody(req, 50e6)).toString("utf8") || "{}");
      const r = writeFiles(path, doc.writes || {});
      return send(res, r.ok ? 200 : 409, r);
    }
    const name = query.get("name") ?? "";
    if (method === "PUT") {
      const r = writeImage(path, name, await readBody(req, MAX_IMAGE).catch((e) => { throw e.status === 413 ? Object.assign(new Error("an image up to 20 MB"), { status: 413 }) : e; }));
      return send(res, r.ok ? 200 : r.status, r);
    }
    const im = readImage(path, name);
    if (!im) return send(res, 404, { error: "no such image" });
    res.writeHead(200, { "content-type": im.type, "cache-control": "no-store" });
    res.end(im.body);
  }

  async function make(req, res, name) {
    if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
    const dir = folderAt(name);
    if (!dir) return send(res, 404, { error: "that folder isn't in the library" });
    let wanted;
    try { wanted = JSON.parse((await readBody(req, 10000)).toString("utf8"))?.name; } catch { /* said below */ }
    if (typeof wanted !== "string" || !wanted.trim()) return send(res, 400, { error: "a deck needs a name" });
    const deck = `${fileName(wanted)}.deck`, r = createDeck(join(dir, deck));
    return r.ok ? send(res, 200, { id: `${name}/${deck}` }) : send(res, r.status, { error: r.error });
  }

  function handle(req, res, p, query) {
    const m = ROUTE.exec(p);
    if (!m) return false;
    // a page on another site can't set this header without asking first (CORS), and is never told yes
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-excalideck"] !== "1") { send(res, 403, { error: "forbidden" }); return true; }
    (m[1] === "new" ? make(req, res, m[2]) : answer(req, res, m[1], m[2], query)).catch((e) => {
      if (!res.headersSent) send(res, e.status ?? (m[1] === "files" ? 400 : 500), { error: e.message });
      else res.end();
    });
    return true;
  }
  return { handle, close() { clearInterval(beat); for (const o of [...open.values()]) for (const c of [...o.clients]) c.end(); } };
}
