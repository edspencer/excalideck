// The local server behind `excalideck serve`, and behind `render` and `record`. It serves the player from this
// package, the deck being presented at /deck.excalidraw, and the two endpoints the CLI contract asks for
// (SPEC §8): /api/health and /api/busy. Loopback only, unless a library is told otherwise (--host; see AGENTS.md).
//
// `excalideck library` and `excalideck edit` are the same server with a library: the library page, the slide editor
// and the player are three pages of one app at one address, and each names its deck in the URL as ?deck=<id>.
import http from "node:http";
import { isIP } from "node:net";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isDeckDir, readDeckText } from "./deck-source.mjs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { addEntry, idOf, listLibrary, readConfig, resolveDeckId, resolveFolder, writeConfig } from "./library.mjs";
import { createEditors, EDITOR_DIST } from "./edit.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".excalidraw": "application/json",
  ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".webm": "video/webm", ".mp4": "video/mp4",
};

export const HOST = "127.0.0.1";
const EVERYWHERE = ["0.0.0.0", "::"];
/** Is a listening address this machine's alone? */
export const isLoopback = (host) => host === "localhost" || host === "::1" || /^127\./.test(host);
const nameOf = (header) => String(header ?? "").toLowerCase().replace(/:\d+$/, "");

/**
 * Is a Host header one of this machine's own names? `localhost`, a loopback address, or a name under `.localhost` (a
 * local proxy's), which browsers never look up elsewhere. Anything else could be a site on the internet that has
 * pointed its own name at 127.0.0.1 to read the decks (DNS rebinding).
 */
export function isLocalHost(header) {
  const host = nameOf(header);
  return ["127.0.0.1", "localhost", "[::1]"].includes(host) || /^([a-z0-9-]+\.)+localhost$/.test(host);
}

/**
 * Does a library answer to this Host header? To this machine's own names, to the names it was given (`--allow-host`),
 * and, if it listens on the network, to any IP address: a site that points its name here still sends its own name.
 */
export function answersTo(header, { names = [], network = false } = {}) {
  const host = nameOf(header);
  return isLocalHost(header) || names.includes(host) || (network && isIP(host.replace(/^\[(.*)\]$/, "$1")) > 0);
}

/**
 * @param {object} o
 * @param {string} o.root      this package's root, holding player/ and src/
 * @param {string} o.version   printed by /api/health and /api/busy
 * @param {string} [o.deckFile] the deck to serve at /deck.excalidraw
 * @param {string} [o.outDir]  a folder to expose at /out/ (the render contact sheet)
 * @param {object} [o.library] library mode instead of one deck: { configFile } or { config } (a fixed one, for
 *   folders named on the command line). / is the library page, /api/decks the list, /deck/<id> each deck, and /editor/ the
 *   slide editor (its routes are in edit.mjs).
 * @param {string} [o.editing] in library mode, the id of the deck / opens in the editor (`excalideck edit`)
 * @param {{ names?: string[], network?: boolean }} [o.allow] in library mode, the names it answers to besides this
 *   machine's own (answersTo)
 * @param {(line: string) => void} [o.log] told when the editor converts a deck or finishes a cut-off save
 */
export function createServer(o) {
  const folder = o.deckFile && isDeckDir(o.deckFile); // a deck folder is compiled to .excalidraw on each request
  const deckDir = o.deckFile ? (folder ? resolve(o.deckFile) : dirname(resolve(o.deckFile))) : undefined;
  let inflight = 0, editing = o.editing;
  // The config is read on every request, so an edit to it shows up on the next refresh. Nothing is cached.
  const readLibrary = () => o.library.config ?? readConfig(o.library.configFile);
  /** The id of a deck the editor has just made. One that no listed folder holds is added to the library. */
  const converted = (dir) => {
    const config = readLibrary();
    let id = idOf(config, dir);
    if (!id) {
      id = addEntry(config, dir).name;
      if (!o.library.config) writeConfig(config, o.library.configFile);
    }
    if (editing) editing = id; // `excalideck edit x.excalidraw`: from now on that's the folder
    return id;
  };
  const editors = o.library && createEditors({ version: o.version, log: o.log, find: (id) => resolveDeckId(readLibrary(), id), folder: (name) => resolveFolder(readLibrary(), name), converted });
  const server = http.createServer((req, res) => {
    inflight++;
    res.on("close", () => inflight--);
    const send = (code, type, body) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    const json = (code, doc) => send(code, "application/json", `${JSON.stringify(doc)}\n`);
    let p, url;
    try { url = new URL(req.url, "http://localhost"); p = decodeURIComponent(url.pathname); } catch { return send(400, "text/plain", "bad request"); }

    // SPEC §8. Both must answer without auth; /api/busy must be cheap and must not walk the disk.
    if (p === "/api/health") return json(200, { ok: true, version: o.version });
    if (p === "/api/busy") return json(200, { busy: false, version: o.version, counts: {} });
    if (o.library && !answersTo(req.headers.host, o.allow)) return send(403, "text/plain; charset=utf-8", "Excalideck doesn't answer to this name. To let it, start it with --allow-host <name>.");
    if (editors?.handle(req, res, p, url.searchParams)) return;

    if (o.library) {
      let config;
      try { config = readLibrary(); }
      catch (err) { if (p === "/api/decks") return json(500, { error: err.message }); config = { folders: [], decks: [] }; }
      const goTo = (location) => { res.writeHead(302, { location }); res.end(); };
      const home = editing ? `/editor/?deck=${encodeURIComponent(editing)}` : "/library/";
      if (p === "/") return goTo(home);
      if (p === "/editor" || p.startsWith("/editor/")) { // the built editor: editor/dist
        if ((p === "/editor" || p === "/editor/") && !url.searchParams.get("deck")) return goTo(home); // which deck?
        if (p === "/editor") return goTo(`/editor/${url.search}`);
        const dist = EDITOR_DIST(o.root), f = join(dist, p.slice("/editor/".length) || "index.html");
        if (!f.startsWith(dist + sep)) return send(403, "text/plain", "forbidden");
        if (!existsSync(join(dist, "index.html"))) return send(404, "text/plain; charset=utf-8", "The editor isn't built in this copy of excalideck: run `npm run build:editor` (it's built for you in the npm package).");
        if (!existsSync(f) || !statSync(f).isFile()) return send(404, "text/plain", "not found");
        res.writeHead(200, { "content-type": MIME[extname(f)] ?? "application/octet-stream", "cache-control": p.includes("/assets/") ? "max-age=31536000, immutable" : "no-store" });
        return res.end(readFileSync(f));
      }
      if (p === "/api/decks") return json(200, { ...listLibrary(config, o.library.configFile ?? null), version: o.version });
      // Each deck as one .excalidraw, for the player. Read-only: the editor writes through its own routes.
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
  const close = server.close.bind(server);
  server.close = (cb) => { editors?.close(); return close(cb); }; // an editor's event stream never ends by itself
  server.on("connection", (s) => s.unref()); // a kept-alive browser connection mustn't hold a stopping process open
  return { server, get inflight() { return inflight; } };
}

/**
 * Listens on loopback, or on `host`. `port` 0 picks a free one; a port in use rejects with EADDRINUSE. `base` is an
 * address that works from this machine, so it's loopback when listening everywhere.
 */
export function listen(server, port, host = HOST) {
  return new Promise((res, rej) => {
    server.once("error", rej);
    server.listen(port, host, () => {
      const actual = server.address().port, at = EVERYWHERE.includes(host) ? HOST : host;
      const base = `http://${at.includes(":") ? `[${at}]` : at}:${actual}`;
      res({ port: actual, base, url: `${base}/player/?file=/deck.excalidraw`,
        close: () => new Promise((done) => server.close(done)) });
    });
  });
}
