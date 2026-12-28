// `excalideck serve`: present a deck, until Ctrl-C (and `excalideck library`, which presents any deck in the library). It follows the CLI contract (SPEC §3, §4, §8): the first
// stdout line is `excalideck <version>: <url>`, ~/.excalideck/runtime.json says where it is, and it stops cleanly
// on SIGTERM.
import { execFile } from "node:child_process";
import { relative } from "node:path";
import { EXIT } from "../src/contract/exit-codes.js";
import { removeRuntimeFile, writeRuntimeFile } from "../src/contract/runtime-file.js";
import { waitForReady } from "../src/contract/health.js";
import { createServer, HOST, isLoopback, listen } from "./server.mjs";
import { home, NAME, ROOT, VERSION } from "./paths.mjs";

export function openBrowser(url) {
  const c = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  execFile(c, [url], () => {});
}

/**
 * Starts the server and keeps running. Resolves with an exit code if it ends there (a port in use), or undefined
 * once it's serving.
 * @param {object} o  deckFile, or library (and editing, the id of the deck to open in the editor), port, host and allow (a library's: where to listen, and the names it answers to), open, quiet, out, note (an extra stderr line, e.g. from `dev`)
 */
export async function serveDeck(o) {
  const host = o.host ?? HOST, network = !isLoopback(host);
  const { server } = createServer({ root: ROOT, version: VERSION, deckFile: o.deckFile, library: o.library, editing: o.editing, watch: true, allow: { names: o.allow, network },
    log: (m) => process.stderr.write(`${NAME}: ${m}\n`) });
  let listening;
  try {
    listening = await listen(server, o.port, host);
  } catch (err) {
    if (err.code === "EADDRNOTAVAIL") return o.out.error(`${host} isn't an address of this machine (--host 0.0.0.0 is all of them)`);
    if (err.code !== "EADDRINUSE") throw err;
    return o.out.error(`port ${o.port} is in use: is excalideck already running? (try --port)`);
  }
  const { base, port } = listening, url = o.editing ? `${base}/editor/?deck=${encodeURIComponent(o.editing)}` : o.library ? `${base}/library/` : listening.url;

  // SPEC §4: how `excalideck busy` finds this instance. 0600, written once it's listening, removed on a clean stop.
  // Not being able to write it doesn't stop it serving.
  const dataHome = home();
  try {
    writeRuntimeFile(dataHome, { pid: process.pid, port, url: base, version: VERSION });
  } catch (err) {
    o.out.warn(`${NAME}: couldn't write ${dataHome}/runtime.json (${err.message}); presenting anyway.`);
  }
  process.on("exit", () => { try { removeRuntimeFile(dataHome); } catch { /* it's going anyway */ } });

  // The banner is the first line on stdout (SPEC §3). --quiet prints that line alone.
  process.stdout.write(`${NAME} ${VERSION}: ${base}\n`);
  if (!o.quiet) {
    const rel = o.deckFile && relative(process.cwd(), o.deckFile);
    const where = o.label ?? (rel && !rel.startsWith("..") ? rel : o.deckFile);
    process.stdout.write([
      o.editing ? `  editing ${where}` : o.library ? `  library of ${where}` : `  presenting ${where}`,
      `  listening on ${host}:${port} (${network ? "the network: there's no login, so anyone who can reach it can read and change these decks" : "this machine only"})`,
      o.editing ? `  open ${url}` : "  → next · ← back · O overview · R replay · T/A other transitions · F full screen · ? keys",
      "",
    ].join("\n"));
    if (o.note) process.stderr.write(`${o.note}\n`);
  }

  // Ctrl-C and SIGTERM stop it. Nothing is being written, so there's nothing to drain: close and go.
  let stopping = false;
  const stop = () => {
    if (stopping) process.exit(EXIT.OK);
    stopping = true;
    server.close(() => { process.exitCode = EXIT.OK; });
    setTimeout(() => process.exit(EXIT.OK), 2000).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // Windows has no SIGTERM: something stopping it there sends Ctrl-C or Ctrl-Break (SIGBREAK).
  if (process.platform === "win32") process.on("SIGBREAK", stop);

  if (o.open) {
    void waitForReady({ url: base }).then((ready) => {
      if (ready === "ready") openBrowser(url);
      else o.warn?.(`${NAME}: ${base} didn't answer, so it wasn't opened.`);
    });
  }
  return undefined;
}
