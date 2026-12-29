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
import { basename, dirname, join } from "node:path";
import { imageType, isDeckText, refuseImage, STARTER } from "../src/store/rules.js";

const JOURNAL = ".excalideck-saving.json";
const TMP = ".excalideck-tmp";
export const hashOf = (text) => createHash("sha1").update(text).digest("hex").slice(0, 16);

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
  if (existsSync(join(dir, "images"))) for (const f of readdirSync(join(dir, "images")).sort()) if (imageType(f)) {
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

/**
 * Make a new deck folder at `dir`, with one empty slide. Never over anything that's there. deck.exd goes in last: until
 * then the folder isn't a deck. Returns { ok } or { ok: false, error, status }.
 */
export function createDeck(dir) {
  try { mkdirSync(dir); } catch (e) {
    if (e.code === "EEXIST") return { ok: false, status: 409, error: `there's already a ${basename(dir)} in that folder` };
    return { ok: false, status: 500, error: `can't make a deck in ${dirname(dir)} (${e.code})` };
  }
  try {
    mkdirSync(join(dir, "slides"));
    for (const p of Object.keys(STARTER).sort((a, b) => (a === "deck.exd") - (b === "deck.exd"))) writeDurably(join(dir, p), STARTER[p]);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true }); // only what was just made here
    return { ok: false, status: 500, error: `can't make a deck in ${dirname(dir)} (${e.code})` };
  }
  return { ok: true };
}

/** An image file's bytes and type, or null. */
export function readImage(dir, name) {
  const type = imageType(name), f = join(dir, "images", name);
  return type && existsSync(f) ? { body: readFileSync(f), type } : null;
}

/**
 * Add an image to the deck's images/ (an agenda card's picture), if it's one a deck takes (refuseImage), and never over
 * a different image of the same name. Returns { ok } or { ok: false, error, status }.
 */
export function writeImage(dir, name, buf) {
  const no = refuseImage(name, buf);
  if (no) return { ok: false, ...no };
  const f = join(dir, "images", name);
  if (existsSync(f)) return readFileSync(f).equals(buf) ? { ok: true, name } : { ok: false, status: 409, error: `images/${name} is already there` };
  mkdirSync(join(dir, "images"), { recursive: true });
  const tmp = join(dir, "images", `.${name}${TMP}`);
  writeDurably(tmp, buf); renameSync(tmp, f);
  return { ok: true, name };
}

/** The deck's files' and images' hashes, without the text: enough to tell what changed. `dir` may be an .excalidraw file. */
export function signature(dir) {
  if (statSync(dir).isFile()) return { files: { [basename(dir)]: hashOf(readFileSync(dir)) }, images: {} };
  const { files, images } = readAll(dir);
  return { files: Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.hash])), images };
}

/**
 * Call `onChange(signature)` whenever the deck's files change, from anyone, so a caller can tell what changed (and
 * ignore its own writes). `dir` may be an .excalidraw file. Returns a function that stops watching.
 */
export function watchDeck(dir, onChange, { poll = 1500 } = {}) {
  const sig = () => signature(dir);
  const file = statSync(dir).isFile();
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
  // a file is watched from its folder: one that's saved by renaming a new one over it would be lost otherwise
  try { w = file ? watch(dirname(dir), (_, f) => { if (!f || f === basename(dir)) soon(); }) : watch(dir, { recursive: true }, soon); } catch { /* no recursive watch here: the poll does it */ }
  const iv = setInterval(look, poll);
  iv.unref?.();
  return () => { w?.close(); clearInterval(iv); if (timer) clearTimeout(timer); };
}
