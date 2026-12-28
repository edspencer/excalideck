// What every store must do (src/store/index.js), as tests to run against each one. `make()` resolves to
// { store, id, other, close }: a store holding two decks, each with FILES in it.
import { test } from "node:test";
import assert from "node:assert/strict";

export const FILES = {
  "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\none\ntwo\n",
  "slides/one.exd": 'slide "One"\ntext t "Hello" 64,44\n',
  "slides/two.exd": 'slide "Two"\nrect b "Box" 100,100 200x100\n',
};
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const png = (...more) => new Blob([PNG, Uint8Array.from(more)], { type: "image/png" });
const ONE = "slides/one.exd", TWO = "slides/two.exd";
const one = (label) => `slide "One"\ntext t "${label}" 64,44\n`;

export function storeChecks(name, make) {
  const check = (what, fn) => test(`${name}: ${what}`, async () => {
    const awake = setInterval(() => {}, 1000); // the server never keeps a process going, so while we wait on it something must
    try { const s = await make(); try { await fn(s); } finally { await s.close(); } } finally { clearInterval(awake); }
  });

  check("lists its decks, and reads one", async ({ store, id, other }) => {
    const ids = (await store.list()).groups.flatMap((g) => g.decks.map((d) => d.id));
    assert.ok(ids.includes(id) && ids.includes(other));
    const deck = await store.read(id);
    assert.deepEqual(Object.fromEntries(Object.entries(deck.files).map(([p, f]) => [p, f.text])), FILES);
    assert.deepEqual(deck.images, {});
    assert.ok(deck.name && deck.key);
    assert.notEqual(deck.key, (await store.read(other)).key);
    await assert.rejects(store.read("nope"));
    await assert.rejects(store.scene("nope"));
  });

  check("a write lands whole, or not at all if anything it's based on has moved", async ({ store, id, other }) => {
    const { files } = await store.read(id);
    const w = await store.write(id, { [ONE]: { base: files[ONE].hash, text: one("Mine") }, "slides/new.exd": { base: null, text: 'slide "New"\n' }, [TWO]: { base: files[TWO].hash, text: null } });
    assert.equal(w.ok, true);
    let now = await store.read(id);
    assert.deepEqual(Object.keys(now.files).sort(), ["deck.exd", "slides/new.exd", ONE]);
    assert.equal(now.files[ONE].hash, w.files[ONE], "the hash it gave back is the file's");
    const late = await store.write(id, { "deck.exd": { base: files["deck.exd"].hash, text: "excalideck 1\n" }, [ONE]: { base: files[ONE].hash, text: one("Late") } });
    assert.deepEqual([late.ok, late.stale], [false, [ONE]]);
    now = await store.read(id);
    assert.equal(now.files["deck.exd"].text, FILES["deck.exd"], "the file that hadn't moved wasn't written either");
    assert.equal(now.files[ONE].text, one("Mine"));
    assert.deepEqual((await store.write(id, { "slides/new.exd": { base: null, text: "x" } })).stale, ["slides/new.exd"], "new, but it's there");
    assert.deepEqual((await store.write(id, { [TWO]: { base: files[TWO].hash, text: "x" } })).stale, [TWO], "changed, but it's gone");
    assert.equal((await store.read(other)).files[ONE].text, FILES[ONE], "the other deck is untouched");
  });

  check("of two writes at once on the same text, one lands", async ({ store, id }) => {
    const base = (await store.read(id)).files[ONE].hash;
    const both = await Promise.all(["A", "B"].map((x) => store.write(id, { [ONE]: { base, text: one(x) } })));
    assert.deepEqual(both.map((r) => r.ok).sort(), [false, true]);
    assert.equal((await store.read(id)).files[ONE].text, one(both[0].ok ? "A" : "B"));
  });

  check("only a deck's own files can be written, and only in a deck that's there", async ({ store, id }) => {
    for (const path of ["../x.exd", "notes.txt", "slides/.x.exd", "images/a.png"]) {
      const r = await store.write(id, { [path]: { base: null, text: "x" } });
      assert.ok(!r.ok && r.error && !r.stale, path);
    }
    const r = await store.write("nope", { [ONE]: { base: null, text: "x" } });
    assert.ok(!r.ok && r.error);
  });

  check("images: added, read back, never over a different one", async ({ store, id, other }) => {
    await store.addImage(id, "card.png", png());
    const sig = (await store.read(id)).images;
    assert.deepEqual(Object.keys(sig), ["card.png"]);
    const back = await store.image(id, "card.png");
    assert.equal(back.type, "image/png");
    assert.deepEqual(new Uint8Array(await back.arrayBuffer()), PNG);
    await store.addImage(id, "card.png", png()); // the same again is fine
    assert.deepEqual((await store.read(id)).images, sig);
    await assert.rejects(store.addImage(id, "card.png", png(9)), /already there/);
    await assert.rejects(store.addImage(id, "../card.png", png()), /an image name/);
    await assert.rejects(store.addImage(id, "card.gif", png()), /isn't a GIF/);
    await assert.rejects(store.image(id, "nope.png"));
    await assert.rejects(store.image(other, "card.png"));
  });

  check("the scene is the deck as it's saved, images and all", async ({ store, id }) => {
    const { files } = await store.read(id);
    await store.addImage(id, "card.png", png());
    await store.write(id, { [ONE]: { base: files[ONE].hash, text: `${one("Saved")}image i 10,10 50x50 file=card.png\n` } });
    const scene = JSON.parse(await store.scene(id));
    assert.ok(scene.elements.some((e) => e.text === "Saved"));
    assert.equal(scene.elements.filter((e) => e.type === "frame").length, 2);
    assert.match(Object.values(scene.files)[0].dataURL, /^data:image\/png;base64,/);
  });

  check("watching: the state at once, then every change, until it's stopped", async (s) => {
    if (!s.store.watch) return;
    const { store, id, other } = s, seen = [];
    const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(ok()); };
    const stop = store.watch(id, { changed: (sig) => seen.push(sig) });
    await until(() => seen.length);
    const { files } = await store.read(id);
    assert.deepEqual(seen[0], { files: Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.hash])), images: {} });
    const w = await store.write(id, { [ONE]: { base: files[ONE].hash, text: one("Changed") } });
    await until(() => seen.at(-1).files[ONE] === w.files[ONE]);
    await store.addImage(id, "card.png", png());
    await until(() => "card.png" in seen.at(-1).images);
    const n = seen.length;
    await store.write(other, { [ONE]: { base: files[ONE].hash, text: one("Elsewhere") } });
    stop();
    await store.write(id, { [ONE]: { base: w.files[ONE], text: one("After") } });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(seen.length, n);
  });
}
