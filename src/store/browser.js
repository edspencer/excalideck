// Decks kept in this browser, in IndexedDB. See index.js for what each method promises.
//
// Three tables. A deck's record holds a counter that goes up with every change to it, and each file and image carries
// the count it was written at: that's its "hash", so a file put back as it was still counts as changed. A write
// checks and changes everything in one transaction, which IndexedDB runs alone even across tabs, so it lands whole or
// not at all. Tabs tell each other about changes over a BroadcastChannel.
import { parseDeck } from "../deck/deck.js";
import { toExcalidrawScene } from "../deck/compile.js";
import { imageType, isDeckText, refuseImage } from "./rules.js";

const NAME = "excalideck", VERSION = 1;
const all = (id) => IDBKeyRange.bound([id], [id, []]); // every [id, …] key: an array sorts after any string
const got = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });

const STARTER = {
  "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\nfirst-slide\n",
  "slides/first-slide.exd": 'slide "First slide"\n',
};

/** Bytes as a data: URL, which is how a deck model and an .excalidraw file hold images. */
export function toDataURL(bytes, type) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(s)}`;
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** What went wrong, for the person at the screen. */
const said = (e) => (e?.name === "QuotaExceededError" ? new Error("this browser has no room left for it: export some decks and delete them, or free some disk space") : e);

export class BrowserStore {
  kind = "browser";
  can = { create: true, rename: true, remove: true };
  #db = null;
  #watching = new Map(); // deck id → the functions to call
  #scenes = new Map(); // deck id → { count, text }: the player asks every second
  #channel = null;

  /** `name` is the database's, for tests. */
  constructor({ name = NAME } = {}) { this.name = name; }

  #open() {
    return (this.#db ??= new Promise((ok, fail) => {
      const r = indexedDB.open(this.name, VERSION);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("decks", { keyPath: "id" });
        r.result.createObjectStore("files", { keyPath: ["id", "path"] });
        r.result.createObjectStore("images", { keyPath: ["id", "name"] });
      };
      r.onsuccess = () => {
        // a newer version of the page, in another tab, wants to change the tables: let it. The next call reopens.
        r.result.onversionchange = () => { r.result.close(); this.#db = null; };
        r.result.onclose = () => { this.#db = null; };
        ok(r.result);
      };
      r.onerror = () => { this.#db = null; fail(r.error); };
    }));
  }
  /** Run `fn({ decks, files, images })` as one transaction. What it returns counts only once that's safely stored. */
  async #run(mode, fn) {
    const t = (await this.#open()).transaction(["decks", "files", "images"], mode, { durability: "strict" });
    const done = new Promise((ok, fail) => { t.oncomplete = ok; t.onabort = () => fail(said(t.error) ?? new Error("the browser stopped the save")); });
    done.catch(() => {}); // it's awaited below, unless fn throws first
    let out;
    try { out = await fn({ decks: t.objectStore("decks"), files: t.objectStore("files"), images: t.objectStore("images") }); }
    catch (e) { try { t.abort(); } catch { /* it has already stopped */ } throw said(e); }
    await done;
    return out;
  }
  async #deck({ decks }, id) {
    const d = typeof id === "string" && (await got(decks.get(id)));
    if (!d) throw new Error("that deck isn't in this browser");
    return d;
  }
  /** Count a change to a deck: what's written with it is stamped with the number this returns. */
  #touch({ decks }, d) { d.count++; d.changed = Date.now(); decks.put(d); return `v${d.count}`; }

  async list() {
    const decks = await this.#run("readonly", (t) => got(t.decks.getAll()));
    decks.sort((a, b) => a.name.localeCompare(b.name) || a.created - b.created);
    return { config: null, groups: decks.length ? [{ name: "decks", path: null, kind: "browser", missing: false,
      decks: decks.map((d) => ({ id: d.id, name: d.name, dir: "", path: "", folder: true, created: d.created, changed: d.changed,
        exported: d.exported ?? null, unexported: d.count - (d.exportedAt ?? 0) })) }] : [] };
  }

  async read(id) {
    return this.#run("readonly", async (t) => {
      const [d, files, images] = await Promise.all([this.#deck(t, id), got(t.files.getAll(all(id))), got(t.images.getAll(all(id)))]);
      return { name: d.name, key: d.id, at: d.count, unexported: d.count - (d.exportedAt ?? 0), files: Object.fromEntries(files.map((f) => [f.path, { text: f.text, hash: f.hash }])),
        images: Object.fromEntries(images.map((i) => [i.name, i.hash])) };
    });
  }

  async scene(id) {
    const hit = this.#scenes.get(id);
    const found = await this.#run("readonly", async (t) => {
      const d = await this.#deck(t, id);
      if (hit?.count === d.count) return null;
      const [files, images] = await Promise.all([got(t.files.getAll(all(id))), got(t.images.getAll(all(id)))]);
      return { count: d.count, files, images };
    });
    if (!found) return hit.text;
    const deck = parseDeck(Object.fromEntries(found.files.map((f) => [f.path, f.text])));
    for (const i of found.images) deck.images.set(i.name, { mimeType: i.type, dataURL: toDataURL(i.bytes, i.type) });
    const text = JSON.stringify(toExcalidrawScene(deck));
    this.#scenes.set(id, { count: found.count, text });
    return text;
  }

  async write(id, writes) {
    const paths = Object.keys(writes), bad = paths.find((p) => !isDeckText(p));
    if (bad !== undefined) return { ok: false, error: `not a deck file: ${bad}` };
    let res;
    try {
      res = await this.#run("readwrite", async (t) => {
        const d = await this.#deck(t, id), now = await Promise.all(paths.map((p) => got(t.files.get([id, p]))));
        const stale = paths.filter((p, i) => (now[i]?.hash ?? null) !== (writes[p].base ?? null));
        if (stale.length) return { ok: false, stale };
        const hash = this.#touch(t, d), files = {};
        for (const p of paths) {
          if (writes[p].text == null) t.files.delete([id, p]);
          else { t.files.put({ id, path: p, text: writes[p].text, hash }); files[p] = hash; }
        }
        return { ok: true, files };
      });
    } catch (e) { return { ok: false, error: e.message }; }
    if (res.ok) this.#tell(id);
    return res;
  }

  async image(id, name) {
    const im = await this.#run("readonly", (t) => got(t.images.get([id, name])));
    if (!im) throw new Error(`no image ${name}`);
    return new Blob([im.bytes], { type: im.type });
  }
  async addImage(id, name, blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer()), no = refuseImage(name, bytes);
    if (no) throw new Error(no.error);
    const added = await this.#run("readwrite", async (t) => {
      const d = await this.#deck(t, id), there = await got(t.images.get([id, name]));
      if (there && !same(there.bytes, bytes)) throw new Error(`images/${name} is already there`);
      if (!there) t.images.put({ id, name, type: imageType(name), bytes, hash: this.#touch(t, d) });
      return !there;
    });
    if (added) this.#tell(id);
  }

  async create({ name, files = STARTER, images = {} }) {
    const id = newId(), now = Date.now(), hash = "v1";
    const bad = Object.keys(files).find((p) => !isDeckText(p)) ?? Object.keys(images).find((n) => !imageType(n));
    if (bad !== undefined) throw new Error(`not a deck file: ${bad}`);
    parseDeck(files); // throws, saying where, if it isn't a deck
    const pics = await Promise.all(Object.entries(images).map(async ([n, blob]) => ({ id, name: n, type: imageType(n), bytes: new Uint8Array(await blob.arrayBuffer()), hash })));
    await this.#run("readwrite", async (t) => {
      t.decks.add({ id, name: String(name).trim() || "Untitled", created: now, changed: now, count: 1 });
      for (const [path, text] of Object.entries(files)) t.files.add({ id, path, text, hash });
      for (const p of pics) t.images.add(p);
    });
    globalThis.navigator?.storage?.persist?.().catch(() => {}); // ask the browser not to clear it by itself. It may say no
    return id;
  }
  async rename(id, name) {
    if (!String(name).trim()) throw new Error("a deck needs a name");
    await this.#run("readwrite", async (t) => { const d = await this.#deck(t, id); d.name = String(name).trim(); t.decks.put(d); });
  }
  async exported(id, at) {
    await this.#run("readwrite", async (t) => { const d = await this.#deck(t, id); d.exported = Date.now(); d.exportedAt = Math.max(d.exportedAt ?? 0, at); t.decks.put(d); });
  }
  async remove(id) {
    await this.#run("readwrite", async (t) => { await this.#deck(t, id); t.decks.delete(id); t.files.delete(all(id)); t.images.delete(all(id)); });
    this.#scenes.delete(id);
    this.#tell(id);
  }

  /** Something in deck `id` changed here: tell this page's watchers, and the other tabs. */
  #tell(id) { this.#joined().postMessage(id); this.#heard(id); }
  #heard(id) { for (const look of this.#watching.get(id) ?? []) look(); }
  #joined() {
    if (!this.#channel) { this.#channel = new BroadcastChannel(`${this.name}.changed`); this.#channel.onmessage = (e) => this.#heard(e.data); }
    return this.#channel;
  }
  watch(id, { changed }) {
    this.#joined();
    let on = true, last = "";
    const look = async () => {
      let doc;
      try { doc = await this.read(id); } catch { return; } // it was deleted, in another tab: the next save says so
      const sig = { files: Object.fromEntries(Object.entries(doc.files).map(([p, f]) => [p, f.hash])), images: doc.images }, s = JSON.stringify(sig);
      if (on && s !== last) { last = s; changed(sig); }
    };
    const set = this.#watching.get(id) ?? new Set();
    this.#watching.set(id, set.add(look));
    look();
    return () => { on = false; set.delete(look); };
  }

  /** Let go of the database and the other tabs (tests: a page just goes away). */
  async close() { this.#channel?.close(); this.#channel = null; this.#watching.clear(); (await this.#db)?.close(); this.#db = null; }
}
