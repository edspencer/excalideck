// The deck folder as the editor sees it: its text files with a hash each, safe writes, and word when they change.
//
// The server knows nothing about what the files mean. The editor (in the browser) does all the deck logic with
// src/deck/, and sends back whole files. This only makes sure that:
//   - a write is a compare-and-swap: each file names the hash it was based on, and if any file has changed on disk
//     since (an agent, an editor, git), nothing is written and the caller gets the current text to merge with;
//   - a save of several files lands whole or not at all, even if the process dies half-way: the new text goes to
//     temp files, a journal lists the renames, then they're renamed and the journal removed. On the next start a
//     journal left behind is finished; temp files without one are thrown away;
//   - every change to the folder, from anyone, is reported (fs.watch, and a slow poll in case it misses one).
import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeSync, mkdirSync } from "node:fs";
import { dirname, extname, join } from "node:path";

const TEXT = /^(deck|styles|seeds)\.exd$|^slides\/[^/\\]+\.exd$/;
const IMAGE = /^[^/\\]+\.(png|jpe?g|gif|webp|svg)$/i;
const JOURNAL = ".excalideck-saving.json";
const TMP = ".excalideck-tmp";
export const hashOf = (text) => createHash("sha1").update(text).digest("hex").slice(0, 16);
/** Is `path` one of a deck's text files (and nothing else: no `..`, no other folder)? */
export const isDeckText = (path) => TEXT.test(path) && !path.split("/").some((p) => p.startsWith("."));

function writeDurably(file, text) {
  const fd = openSync(file, "w");
  try { writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
}
const tmpOf = (dir, path) => join(dir, dirname(path), `.${path.split("/").pop()}${TMP}`);

/** Finish (or throw away) a save that was cut off. Returns what it did, for a message. */
export function recover(dir) {
  const j = join(dir, JOURNAL);
  let did = null;
  if (existsSync(j)) {
    let plan = null;
    try { plan = JSON.parse(readFileSync(j, "utf8")); } catch { /* written half-way: the save never started */ }
    if (plan) {
      for (const path of plan.write) { const t = tmpOf(dir, path); if (existsSync(t)) renameSync(t, join(dir, path)); }
      for (const path of plan.remove) rmSync(join(dir, path), { force: true });
      did = `finished a save that was interrupted (${plan.write.length + plan.remove.length} files)`;
    }
    rmSync(j, { force: true });
  }
  for (const sub of [".", "slides"]) {
    const d = join(dir, sub);
    if (existsSync(d)) for (const f of readdirSync(d)) if (f.startsWith(".") && f.endsWith(TMP)) rmSync(join(d, f), { force: true });
  }
  return did;
}

/** Every text file in the deck folder: { path: { text, hash } }, and its images: { name: hash }. */
export function readAll(dir) {
  const files = {}, images = {};
  const add = (path) => { const text = readFileSync(join(dir, path), "utf8"); files[path] = { text, hash: hashOf(text) }; };
  for (const f of ["deck.exd", "styles.exd", "seeds.exd"]) if (existsSync(join(dir, f))) add(f);
  if (existsSync(join(dir, "slides"))) for (const f of readdirSync(join(dir, "slides")).sort()) if (isDeckText(`slides/${f}`)) add(`slides/${f}`);
  if (existsSync(join(dir, "images"))) for (const f of readdirSync(join(dir, "images")).sort()) if (IMAGE.test(f)) {
    const st = statSync(join(dir, "images", f)); images[f] = `${st.size}-${Math.round(st.mtimeMs)}`;
  }
  return { files, images };
}

/**
 * Write files if, and only if, each is still what the caller based its change on.
 * `writes`: { path: { base: hash | null (a new file), text: string | null (delete it) } }.
 * Returns { ok: true, files: { path: hash } } or { ok: false, stale: [paths], current: readAll(dir).files }.
 * `hooks.afterJournal` is for tests: it runs once the journal is down, before any rename.
 */
export function writeFiles(dir, writes, hooks = {}) {
  const paths = Object.keys(writes);
  for (const p of paths) if (!isDeckText(p)) throw new Error(`not a deck file: ${p}`);
  const stale = paths.filter((p) => {
    const f = join(dir, p), now = existsSync(f) ? hashOf(readFileSync(f, "utf8")) : null;
    return now !== (writes[p].base ?? null);
  });
  if (stale.length) return { ok: false, stale, current: readAll(dir).files };
  const write = paths.filter((p) => writes[p].text != null), remove = paths.filter((p) => writes[p].text == null);
  mkdirSync(join(dir, "slides"), { recursive: true });
  for (const p of write) writeDurably(tmpOf(dir, p), writes[p].text);
  writeDurably(join(dir, JOURNAL), JSON.stringify({ write, remove }));
  hooks.afterJournal?.();
  for (const p of write) renameSync(tmpOf(dir, p), join(dir, p));
  for (const p of remove) rmSync(join(dir, p), { force: true });
  rmSync(join(dir, JOURNAL), { force: true });
  return { ok: true, files: Object.fromEntries(write.map((p) => [p, hashOf(writes[p].text)])) };
}

/** An image file's bytes and type, or null. */
export function readImage(dir, name) {
  if (!IMAGE.test(name)) return null;
  const f = join(dir, "images", name);
  if (!existsSync(f)) return null;
  const type = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" }[extname(name).toLowerCase()];
  return { body: readFileSync(f), type };
}

/**
 * Add an image to the deck's images/ (an agenda card's picture). Only PNG, JPEG, GIF and WebP whose bytes say so,
 * up to 20 MB, never over a different image of the same name. Returns { ok } or { ok: false, error, status }.
 */
const UPLOAD = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}\.(png|jpe?g|gif|webp)$/i;
const MAGIC = { png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: (b) => b.subarray(0, 4).toString("latin1") === "GIF8", webp: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" };
export function writeImage(dir, name, buf) {
  if (!UPLOAD.test(name)) return { ok: false, status: 400, error: "an image name like card.png (PNG, JPEG, GIF or WebP)" };
  const ext = extname(name).slice(1).toLowerCase().replace("jpeg", "jpg");
  if (!buf.length || buf.length > 20 * 1024 * 1024) return { ok: false, status: 413, error: "an image up to 20 MB" };
  if (!MAGIC[ext](buf)) return { ok: false, status: 400, error: `that isn't a ${ext.toUpperCase()} image` };
  const f = join(dir, "images", name);
  if (existsSync(f)) return readFileSync(f).equals(buf) ? { ok: true, name } : { ok: false, status: 409, error: `images/${name} is already there` };
  mkdirSync(join(dir, "images"), { recursive: true });
  const tmp = join(dir, "images", `.${name}${TMP}`);
  writeDurably(tmp, buf); renameSync(tmp, f);
  return { ok: true, name };
}

/** The deck's files' and images' hashes, without the text: enough to tell what changed. */
export function signature(dir) {
  const { files, images } = readAll(dir);
  return { files: Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.hash])), images };
}

/**
 * Call `onChange(signature)` whenever the deck's files change, from anyone, so a caller can tell what changed (and
 * ignore its own writes). Returns a function that stops watching.
 */
export function watchDeck(dir, onChange, { poll = 1500 } = {}) {
  const sig = () => signature(dir);
  let last = JSON.stringify(sig()), timer = null;
  const look = () => {
    timer = null;
    if (existsSync(join(dir, JOURNAL))) { timer = setTimeout(look, 50); return; } // mid-save: wait for it to land
    let now; try { now = sig(); } catch { return; }
    const s = JSON.stringify(now);
    if (s !== last) { last = s; onChange(now); }
  };
  const soon = () => { if (!timer) timer = setTimeout(look, 60); };
  let w = null;
  try { w = watch(dir, { recursive: true }, soon); } catch { /* no recursive watch here: the poll does it */ }
  const iv = setInterval(look, poll);
  iv.unref?.();
  return () => { w?.close(); clearInterval(iv); if (timer) clearTimeout(timer); };
}
