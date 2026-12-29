// The decks on this machine, through the local server (cli/server.mjs, cli/edit.mjs). See index.js for what each
// method promises.
const enc = (id) => id.split("/").map(encodeURIComponent).join("/");
const OURS = { "x-excalideck": "1" }; // a page on another site can't send this without being allowed to

export class ServerStore {
  kind = "server";
  can = { convert: true, create: true };

  /** `base` and `EventSource` are for tests: in a page it's the page's own address, and the browser's own. */
  constructor({ base = "", EventSource = globalThis.EventSource } = {}) { this.base = base; this.EventSource = EventSource; }

  async ask(path, init) {
    const r = await fetch(this.base + path, { cache: "no-store", ...init });
    const doc = await r.json().catch(() => ({}));
    return { status: r.status, doc };
  }
  async get(path, init) {
    const { status, doc } = await this.ask(path, init);
    if (status !== 200) throw new Error(doc.error || `the server answered ${status}`);
    return doc;
  }

  list() { return this.get("/api/decks"); }
  read(id) { return this.get(`/api/deck/${enc(id)}`); }
  async scene(id) {
    const r = await fetch(`${this.base}/deck/${enc(id)}`, { cache: "no-store" });
    if (!r.ok) throw new Error((await r.text()) || r.status);
    return r.text();
  }
  async write(id, writes) {
    const { status, doc } = await this.ask(`/api/files/${enc(id)}`, { method: "PUT", headers: { ...OURS, "content-type": "application/json" }, body: JSON.stringify({ writes }) });
    if (status === 200 || (status === 409 && doc.stale)) return doc;
    return { ok: false, error: doc.error || `the server answered ${status}` };
  }

  imagePath(id, name) { return `/api/images/${enc(id)}?name=${encodeURIComponent(name)}`; }
  async image(id, name) {
    const r = await fetch(this.base + this.imagePath(id, name), { cache: "no-store" });
    if (!r.ok) throw new Error(`no image ${name}`);
    return r.blob();
  }
  async addImage(id, name, blob) { await this.get(this.imagePath(id, name), { method: "PUT", headers: { ...OURS, "content-type": blob.type }, body: blob }); }

  async convert(id) { return (await this.get(`/api/convert/${enc(id)}`, { method: "POST", headers: OURS })).id; }

  async create({ name, folder }) {
    return (await this.get(`/api/new/${enc(folder)}`, { method: "POST", headers: { ...OURS, "content-type": "application/json" }, body: JSON.stringify({ name }) })).id;
  }

  /**
   * Only while the tab is showing: a browser allows about six connections to one address, and every tab listening
   * would use them up. The server sends the state on connecting, so a tab that comes back finds out what it missed.
   * A browser reconnects by itself when the server goes away, but gives up if anything answers with an error, as a
   * proxy does while the server restarts. Then we try again.
   */
  watch(id, { changed, online, offline }) {
    const doc = globalThis.document;
    let es = null, retry = null;
    const look = () => {
      clearTimeout(retry);
      if (doc?.hidden) { es?.close(); es = null; return; }
      if (es) return;
      es = new this.EventSource(`${this.base}/api/events/${enc(id)}`);
      es.addEventListener("changed", (e) => changed(JSON.parse(e.data)));
      es.onerror = () => {
        offline?.();
        if (es?.readyState === 2) { es.close(); es = null; clearTimeout(retry); retry = setTimeout(look, 3000); } // 2: closed for good
      };
      es.onopen = () => online?.();
    };
    doc?.addEventListener("visibilitychange", look);
    look();
    return () => { doc?.removeEventListener("visibilitychange", look); clearTimeout(retry); es?.close(); es = null; };
  }
}
