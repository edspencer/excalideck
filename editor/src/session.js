// The editor's link to the deck folder. It holds the files' text as they are on disk and the deck parsed from them,
// and nothing else: there's no second model. Every change goes to disk as whole files, through the server's
// compare-and-swap, and comes back as the new text. Undo and redo are writes too.
import { parseDeck, printDeck } from "../../src/deck/deck.js";

const enc = (id) => id.split("/").map(encodeURIComponent).join("/");
const H = { "content-type": "application/json", "x-excalideck": "1" };
const toDataURL = (blob) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob); });

export class Session {
  texts = {}; hashes = {}; deck = null; error = null; name = ""; images = new Map(); imageSig = {};
  undoStack = []; redoStack = []; listeners = new Set(); writing = null; queued = null;

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) fn(ev); }

  /** `id` is the deck's, as the library lists it. `key` is its folder's own, for what this browser keeps about it. */
  constructor(id) { this.id = id; this.key = id; }
  api(what) { return `/api/${what}/${enc(this.id)}`; }
  imageApi(name) { return `${this.api("images")}?name=${encodeURIComponent(name)}`; }
  async read() {
    const r = await fetch(this.api("deck"), { cache: "no-store" }), doc = await r.json();
    if (!r.ok) throw new Error(doc.error || r.statusText);
    return doc;
  }

  /** Read the deck. Resolves to { convert } when it's an .excalidraw file. */
  async load() {
    const doc = await this.read();
    if (doc.convert) return { convert: doc.convert };
    this.name = doc.name; this.key = doc.key;
    this.take(doc.files);
    await this.loadImages(doc.images);
    this.parse();
    return {};
  }
  take(files) {
    this.texts = Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.text]));
    this.hashes = Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.hash]));
  }
  async loadImages(sigs = {}) {
    for (const [name, sig] of Object.entries(sigs)) {
      if (this.imageSig[name] === sig) continue;
      const blob = await (await fetch(this.imageApi(name), { cache: "no-store" })).blob();
      this.images.set(name, { mimeType: blob.type, dataURL: await toDataURL(blob) });
      this.imageSig[name] = sig;
    }
    for (const name of [...this.images.keys()]) if (!(name in sigs)) { this.images.delete(name); delete this.imageSig[name]; }
  }
  /** Parse the files. A deck that doesn't parse (someone half-way through writing it) keeps the last good one. */
  parse() {
    try { const d = parseDeck(this.texts); d.images = this.images; this.deck = d; this.error = null; }
    catch (e) { this.error = e.message; }
  }
  /** The files this deck prints as: what a change is compared against. */
  printed(deck = this.deck) { return printDeck(deck); }

  /** Convert the .excalidraw file into a deck folder. Resolves to the folder's id. */
  async convert() {
    const r = await fetch(this.api("convert"), { method: "POST", headers: H }), doc = await r.json();
    if (!r.ok) throw new Error(doc.error || r.statusText);
    return doc.id;
  }
  /** Add an image to the deck's images/. */
  async addImage(name, file) {
    const r = await fetch(this.imageApi(name), { method: "PUT", headers: { ...H, "content-type": file.type }, body: file });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.status);
    await this.sync();
  }

  /**
   * Hear about changes on disk. `changed` events carry every file's hash; ones that match ours are our own writes.
   * Only while the tab is showing: a browser allows about six connections to one address, and every tab listening
   * would use them up. The server sends the hashes on connecting, so a tab that comes back finds out what it missed.
   */
  listen() {
    const look = () => { if (document.hidden) { this.es?.close(); this.es = null; } else if (!this.es) this.connect(); };
    document.addEventListener("visibilitychange", look);
    look();
  }
  connect() {
    const es = new EventSource(this.api("events"));
    es.addEventListener("changed", (e) => this.sync(JSON.parse(e.data)).catch(() => {})); // it went away again: the next event, or save, catches up
    es.onerror = () => this.emit({ type: "offline" });
    es.onopen = () => this.emit({ type: "online" });
    this.es = es;
  }
  async sync(sig) {
    if (this.writing) { this.queued = sig; return; } // after our write lands we'll know which hashes are ours
    const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
    if (sig && same(sig.files, this.hashes) && same(sig.images || {}, this.imageSig)) return;
    const doc = await this.read();
    if (doc.convert) return;
    const before = this.texts, beforeDeck = this.deck;
    this.take(doc.files);
    await this.loadImages(doc.images);
    const paths = [...new Set([...Object.keys(before), ...Object.keys(this.texts)])].filter((p) => before[p] !== this.texts[p]);
    if (!paths.length && sig && same(sig.images || {}, this.imageSig)) return;
    this.parse();
    this.emit({ type: "external", paths, before, beforeDeck });
  }

  /**
   * Write files: { path: text | null }. Based on the text we have; if any file changed on disk since, nothing is
   * written and it resolves { ok: false, stale } (the new text arrives as an "external" event). On success it
   * records an undo step unless `meta.undo === false`.
   */
  async write(changes, meta = {}) {
    const paths = Object.keys(changes).filter((p) => (changes[p] ?? null) !== (this.texts[p] ?? null));
    if (!paths.length) return { ok: true, nothing: true };
    const writes = Object.fromEntries(paths.map((p) => [p, { base: this.hashes[p] ?? null, text: changes[p] ?? null }]));
    const before = Object.fromEntries(paths.map((p) => [p, this.texts[p] ?? null]));
    let res;
    this.writing = true;
    try {
      const r = await fetch(this.api("files"), { method: "PUT", headers: H, body: JSON.stringify({ writes }) });
      res = await r.json();
      if (r.status === 200) {
        for (const p of paths) {
          if (changes[p] == null) { delete this.texts[p]; delete this.hashes[p]; }
          else { this.texts[p] = changes[p]; this.hashes[p] = res.files[p]; }
        }
        this.parse();
        if (meta.undo !== false) {
          this.undoStack.push({ label: meta.label || "edit", ref: meta.ref, files: Object.fromEntries(paths.map((p) => [p, { before: before[p], after: changes[p] ?? null }])) });
          if (this.undoStack.length > 200) this.undoStack.shift();
          if (!meta.keepRedo) this.redoStack = [];
        }
        res = { ok: true, paths };
      } else res = { ok: false, stale: res.stale || [], error: res.error };
    } catch (e) { res = { ok: false, error: `the editor's server didn't answer (${e.message})`, offline: true }; }
    finally {
      this.writing = null;
      const q = this.queued; this.queued = null;
      if (q || res.stale?.length) setTimeout(() => this.sync(q).catch(() => {}), 0);
    }
    return res;
  }

  /** Undo or redo the last write. Refused, with the reason, if someone else has changed those files since. */
  async step(dir) {
    const from = dir === "undo" ? this.undoStack : this.redoStack, to = dir === "undo" ? this.redoStack : this.undoStack;
    const e = from.at(-1);
    if (!e) return { ok: false, nothing: true };
    const want = dir === "undo" ? "after" : "before", put = dir === "undo" ? "before" : "after";
    const moved = Object.keys(e.files).filter((p) => (this.texts[p] ?? null) !== e.files[p][want]);
    if (moved.length) return { ok: false, why: `${moved.join(", ")} changed since, outside the editor`, entry: e };
    const res = await this.write(Object.fromEntries(Object.entries(e.files).map(([p, f]) => [p, f[put]])), { undo: false });
    if (!res.ok) return { ...res, entry: e };
    from.pop(); to.push(e);
    return { ok: true, entry: e };
  }
}
