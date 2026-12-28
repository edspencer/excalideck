// Each store against the same checks (store-checks.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, listen } from "../cli/server.mjs";
import "fake-indexeddb/auto";
import { BrowserStore } from "../src/store/browser.js";
import { ServerStore } from "../src/store/server.js";
import { FILES, storeChecks } from "./store-checks.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The little of EventSource that ServerStore uses, which Node hasn't got. */
class EventSource {
  constructor(url) { this.stop = new AbortController(); this.on = {}; this.run(url).catch(() => {}); }
  addEventListener(type, fn) { this.on[type] = fn; }
  close() { this.stop.abort(); }
  async run(url) {
    const r = await fetch(url, { signal: this.stop.signal }); let buf = "";
    this.onopen?.();
    for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      const events = (buf + chunk).split("\n\n"); buf = events.pop();
      for (const e of events) { const m = /^event: (.*)\ndata: (.*)$/.exec(e); if (m) this.on[m[1]]?.({ data: m[2] }); }
    }
  }
}

storeChecks("server store", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-stores-"));
  for (const deck of ["a b.deck", "sub/c.deck"]) for (const [p, text] of Object.entries(FILES)) {
    mkdirSync(join(dir, deck, p, ".."), { recursive: true });
    writeFileSync(join(dir, deck, p), text);
  }
  const { server } = createServer({ root: ROOT, version: "test", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0);
  return { store: new ServerStore({ base: l.base, EventSource }), id: "talks/a b.deck", other: "talks/sub/c.deck",
    close: async () => { await l.close(); rmSync(dir, { recursive: true, force: true }); } };
});

let n = 0;
const inBrowser = async () => {
  const name = `test-${++n}`, store = new BrowserStore({ name });
  return { name, store, id: await store.create({ name: "a b", files: FILES }), other: await store.create({ name: "c", files: FILES }), close: () => store.close() };
};
storeChecks("browser store", inBrowser);

test("browser store: two tabs on one deck: a save in one is news in the other, and only one of two at once lands", async () => {
  const { name, store: one, id, close } = await inBrowser(), two = new BrowserStore({ name });
  try {
    const seen = [], base = (await two.read(id)).files["slides/one.exd"].hash;
    two.watch(id, { changed: (sig) => seen.push(sig) });
    const both = await Promise.all([one, two].map((s, i) => s.write(id, { "slides/one.exd": { base, text: `slide "${i}"\n` } })));
    assert.deepEqual(both.map((r) => r.ok).sort(), [false, true]);
    const { hash } = (await one.read(id)).files["slides/one.exd"];
    const w = await one.write(id, { "slides/one.exd": { base: hash, text: 'slide "From one"\n' } });
    for (let i = 0; i < 100 && seen.at(-1)?.files["slides/one.exd"] !== w.files["slides/one.exd"]; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(seen.at(-1).files["slides/one.exd"], w.files["slides/one.exd"]);
  } finally { await two.close(); await close(); }
});

test("browser store: create, rename, delete; a file put back as it was still counts as changed", async () => {
  const { store, id, other, close } = await inBrowser();
  try {
    const fresh = await store.create({ name: "  " });
    assert.equal((await store.read(fresh)).name, "Untitled");
    assert.equal(JSON.parse(await store.scene(fresh)).elements.filter((e) => e.type === "frame").length, 1, "a new deck has a slide");
    await store.rename(id, " Renamed ");
    assert.equal((await store.read(id)).name, "Renamed");
    await assert.rejects(store.rename(id, " "), /needs a name/);
    await assert.rejects(store.create({ name: "x", files: { "slides/one.exd": "slide" } }), /needs a deck\.exd/);
    await assert.rejects(store.create({ name: "x", files: { ...FILES, "../up.exd": "" } }), /not a deck file/);

    const p = "slides/one.exd", first = (await store.read(id)).files[p];
    const w = await store.write(id, { [p]: { base: first.hash, text: "x" } });
    await store.write(id, { [p]: { base: w.files[p], text: first.text } });
    assert.deepEqual((await store.write(id, { [p]: { base: first.hash, text: "y" } })).stale, [p]);

    await store.remove(id);
    await assert.rejects(store.read(id), /isn't in this browser/);
    assert.deepEqual((await store.list()).groups[0].decks.map((d) => d.id).sort(), [other, fresh].sort());
    assert.equal(Object.keys((await store.read(other)).files).length, 3, "only that deck's files went");
  } finally { await close(); }
});
