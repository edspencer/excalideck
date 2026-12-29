// The deck library behind `excalideck library`: the decks listed in ~/.excalideck/config.json, the way Localidraw
// lists canvases from ~/.localidraw/config.json. An entry is a folder (every deck under it: each .excalidraw file, and
// each deck folder, one with a deck.exd) or one deck, so a library can gather decks from several repos.
//
//   { "folders": [{ "path": "/Users/you/code/diagrams", "name": "diagrams" }],
//     "decks":   [{ "path": "/Users/you/talks/intro.excalidraw", "name": "intro" }] }
//
// Every deck gets an id: `<folder name>/<path inside it>` for a folder's decks, `<name>` for a deck listed on its
// own. The id is what the pages' URLs carry (`/editor/?deck=<id>`, `/player/?deck=<id>`), and the server only serves a deck that some id names.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { home } from "./paths.mjs";
import { isDeckDir } from "../src/deck/node.js";

export const configFile = () => join(home(), "config.json");

const SKIP = new Set(["node_modules"]);
const MAX_DEPTH = 8;
const NAME_RE = /^[A-Za-z0-9_-]+$/;

/** Reads the config. A missing file is an empty library; a broken one throws, saying where. */
export function readConfig(file = configFile()) {
  if (!existsSync(file)) return { folders: [], decks: [] };
  let doc;
  try { doc = JSON.parse(readFileSync(file, "utf8")); } catch (err) { throw new Error(`${file} isn't valid JSON (${err.message})`); }
  const list = (key) => {
    const v = doc?.[key] ?? [];
    if (!Array.isArray(v)) throw new Error(`${file}: "${key}" should be a list`);
    return v.map((e, i) => {
      const entry = typeof e === "string" ? { path: e } : e;
      if (typeof entry?.path !== "string" || !entry.path) throw new Error(`${file}: ${key}[${i}] has no "path"`);
      return { path: entry.path, ...(entry.name ? { name: String(entry.name) } : {}) };
    });
  };
  return { ...doc, folders: list("folders"), decks: list("decks") };
}

/** Writes the config atomically, keeping any keys it doesn't know about. */
export function writeConfig(config, file = configFile()) {
  mkdirSync(resolve(file, ".."), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`);
  renameSync(tmp, file);
}

const expand = (p) => resolve(p.replace(/^~(?=$|\/)/, process.env.HOME ?? "~"));
const slug = (s) => s.replace(/\.(excalidraw|deck)$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "deck";

/** Gives every entry a usable, unique name: its own if it has one, else its file or folder name. */
function named(config) {
  const taken = new Set();
  const give = (e) => {
    const base = e.name && NAME_RE.test(e.name) ? e.name : slug(basename(e.path));
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
    taken.add(name);
    return { ...e, name, abs: expand(e.path) };
  };
  return { folders: config.folders.map(give), decks: config.decks.map(give) };
}

/**
 * Every deck under `dir`, as paths relative to it: .excalidraw files, and deck folders (a folder with a deck.exd is
 * one deck: what's inside it isn't looked through). Skips dot-folders, dotfiles and node_modules.
 */
export function scan(dir, depth = 0, prefix = "") {
  let entries;
  try { entries = readdirSync(join(dir, prefix), { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) { if (isDeckDir(join(dir, rel))) out.push(rel); else if (!SKIP.has(e.name) && depth < MAX_DEPTH) out.push(...scan(dir, depth + 1, rel)); }
    else if (e.isFile() && e.name.endsWith(".excalidraw")) out.push(rel);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

/** When a deck last changed, in ms: its newest file, or folder (a file taken away changes that). 0 if it isn't there. */
function changedAt(p) {
  let t = 0;
  const see = (f) => { try { t = Math.max(t, statSync(f).mtimeMs); } catch { /* it has just gone */ } };
  if (!isDeckDir(p)) { see(p); return Math.round(t); }
  for (const sub of ["", "slides", "images"]) {
    let names;
    try { names = readdirSync(join(p, sub)); } catch { continue; }
    see(join(p, sub));
    for (const f of names) if (!f.startsWith(".")) see(join(p, sub, f));
  }
  return Math.round(t);
}

const deckName = (rel) => basename(rel).replace(/\.(excalidraw|deck)$/, "");
const isDeck = (p) => isFile(p) || isDeckDir(p);

/**
 * The library as its page shows it: one group for the decks listed on their own, then one per folder. Each
 * folder's decks are split by the sub-folder they sit in.
 * @returns {{ config: string, groups: Array<{ name, path, kind, missing, decks: Array<{ id, name, dir, path, folder, changed }> }> }}
 */
export function listLibrary(config, file = configFile()) {
  const { folders, decks } = named(config);
  const groups = [];
  if (decks.length) {
    groups.push({ name: "decks", path: null, kind: "decks", missing: false,
      decks: decks.map((d) => ({ id: d.name, name: deckName(d.abs), dir: "", path: d.abs, folder: isDeckDir(d.abs), missing: !isDeck(d.abs), changed: changedAt(d.abs) })) });
  }
  for (const f of folders) {
    const missing = !isDir(f.abs);
    groups.push({ name: f.name, path: f.abs, kind: "folder", missing,
      decks: missing ? [] : scan(f.abs).map((rel) => {
        const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
        return { id: `${f.name}/${rel}`, name: deckName(rel), dir, path: join(f.abs, rel), folder: !rel.endsWith(".excalidraw"), changed: changedAt(join(f.abs, rel)) };
      }).sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : !a.dir ? -1 : !b.dir ? 1 : a.dir.localeCompare(b.dir))) });
  }
  return { config: file, groups };
}

/** The deck a deck id names, or undefined. Only ever a listed deck, or an .excalidraw file or deck folder inside a listed folder. */
export function resolveDeckId(config, id) {
  if (typeof id !== "string" || !id || id.includes("\0")) return undefined;
  const { folders, decks } = named(config);
  const single = decks.find((d) => d.name === id);
  if (single) return isDeck(single.abs) ? single.abs : undefined;
  const cut = id.indexOf("/");
  if (cut < 0) return undefined;
  const folder = folders.find((f) => f.name === id.slice(0, cut));
  if (!folder) return undefined;
  const rel = id.slice(cut + 1);
  if (rel.split("/").some((part) => !part || part.startsWith("."))) return undefined; // no .., no dot-folders
  const file = resolve(folder.abs, rel);
  if (!file.startsWith(folder.abs + sep) || relative(folder.abs, file).startsWith("..")) return undefined;
  return (file.endsWith(".excalidraw") && isFile(file)) || isDeckDir(file) ? file : undefined;
}

/** Where the listed folder called `name` is, or undefined. */
export const resolveFolder = (config, name) => named(config).folders.find((f) => f.name === name && isDir(f.abs))?.abs;

/** The id the library lists the deck at `abs` under, or undefined if it isn't in there. */
export function idOf(config, abs) {
  const { folders, decks } = named(config);
  const single = decks.find((d) => d.abs === abs);
  if (single) return single.name;
  for (const f of folders) {
    if (!abs.startsWith(f.abs + sep)) continue;
    const id = `${f.name}/${relative(f.abs, abs).split(sep).join("/")}`;
    if (resolveDeckId(config, id) === abs) return id;
  }
  return undefined;
}

/** `excalideck add <path>`: a folder or a deck. Returns the entry added. Throws if it's already there. */
export function addEntry(config, path, name) {
  const abs = resolve(path);
  if (!existsSync(abs)) throw new Error(`no such file or folder: ${path}`);
  const kind = statSync(abs).isDirectory() && !isDeckDir(abs) ? "folders" : "decks"; // a deck folder is one deck
  if (kind === "decks" && !abs.endsWith(".excalidraw") && !isDeckDir(abs)) throw new Error(`${path} isn't an .excalidraw file, a deck folder or a folder`);
  if (name !== undefined && !NAME_RE.test(name)) throw new Error(`a name is letters, digits, - and _ (got ${name})`);
  const all = [...config.folders, ...config.decks];
  if (all.some((e) => expand(e.path) === abs)) throw new Error(`${path} is already in the library`);
  const current = named(config);
  const names = new Set([...current.folders, ...current.decks].map((e) => e.name));
  if (name !== undefined && names.has(name)) throw new Error(`the name ${name} is taken`);
  let chosen = name ?? slug(basename(abs));
  for (let n = 2; names.has(chosen); n++) chosen = `${slug(basename(abs))}-${n}`;
  const entry = { path: abs, name: chosen };
  config[kind] = [...config[kind], entry];
  return { kind: kind === "folders" ? "folder" : "deck", ...entry };
}

/** `excalideck remove <name|path>`. Returns the entry removed, or undefined. */
export function removeEntry(config, what) {
  const { folders, decks } = named(config);
  const abs = resolve(what);
  for (const [kind, list] of [["folders", folders], ["decks", decks]]) {
    const i = list.findIndex((e) => e.name === what || e.abs === abs);
    if (i >= 0) {
      const [gone] = config[kind].splice(i, 1);
      return { kind: kind === "folders" ? "folder" : "deck", path: gone.path, name: list[i].name };
    }
  }
  return undefined;
}

function isFile(p) { try { return statSync(p).isFile(); } catch { return false; } }
function isDir(p) { try { return statSync(p).isDirectory(); } catch { return false; } }
