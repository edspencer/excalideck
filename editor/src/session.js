// The editor's link to the deck, in whatever store keeps it (src/store/). It holds the files' text as the store has it
// and the deck parsed from them, and nothing else: there's no second model. Every change is written as whole files,
// through the store's compare-and-swap, and comes back as the new text. Undo and redo are writes too.
import { parseDeck, printDeck } from "../../src/deck/deck.js";

const toDataURL = (blob) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob); });

export class Session {
  texts = {}; hashes = {}; deck = null; error = null; name = ""; images = new Map(); imageSig = {};
  undoStack = []; redoStack = []; listeners = new Set(); writing = null; queued = null;

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) fn(ev); }

  /** `id` is the deck's in `store`. `key` is the deck's own, for what this browser keeps about it. */
  constructor(store, id) { this.store = store; this.id = id; this.key = id; }

  /** Read the deck. Resolves to { convert } when it's an .excalidraw file. */
  async load() {
    const doc = await this.store.read(this.id);
    if (doc.convert) return { convert: doc.convert };
    this.name = doc.name; this.key = doc.key; this.unexported = doc.unexported ?? 0;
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
      const blob = await this.store.image(this.id, name);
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

  /** Add an image to the deck's images/. */
  async addImage(name, file) { await this.store.addImage(this.id, name, file); await this.sync(); }

  /**
   * Hear about changes from elsewhere, if the store can tell. The hashes that match ours are our own writes. A store
   * that can't tell says so when a write is based on old text, and that brings the new text in.
   */
  listen() {
    this.store.watch?.(this.id, {
      changed: (sig) => this.sync(sig).catch(() => {}), // it went away again: the next change, or save, catches up
      offline: () => this.emit({ type: "offline" }),
      online: () => this.emit({ type: "online" }),
    });
  }
  async sync(sig) {
    if (this.writing) { this.queued = sig; return; } // after our write lands we'll know which hashes are ours
    const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
    if (sig && same(sig.files, this.hashes) && same(sig.images || {}, this.imageSig)) return;
    const doc = await this.store.read(this.id);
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
      res = await this.store.write(this.id, writes);
      if (res.ok) {
        if (this.store.exported) this.unexported++;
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
