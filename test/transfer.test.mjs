// Decks in and out as files (src/store/transfer.js, zip.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import "fake-indexeddb/auto";
import { BrowserStore } from "../src/store/browser.js";
import { exportExcalidraw, exportZip, importFile } from "../src/store/transfer.js";
import { fileName } from "../src/store/rules.js";
import { unzip, zip } from "../src/store/zip.js";
import { readDeckData } from "../cli/deck-source.mjs";
import { FILES } from "./store-checks.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 8, 9]);
let n = 0;
async function withStore(fn) { const s = new BrowserStore({ name: `transfer-${++n}` }); try { await fn(s); } finally { await s.close(); } }
const all = async (store, id) => { const d = await store.read(id); return { files: Object.fromEntries(Object.entries(d.files).map(([p, f]) => [p, f.text])), images: Object.keys(d.images) }; };
const has = (cmd) => { try { execFileSync("which", [cmd]); return true; } catch { return false; } };

test("a deck exported and imported again is the same, file for file", () => withStore(async (store) => {
  const id = await store.create({ name: "Q3: plan / draft", files: FILES, images: { "card.png": new Blob([PNG]) } });
  const out = await exportZip(store, [{ id, name: "Q3: plan / draft" }]);
  assert.equal(out.name, "Q3- plan - draft.deck.zip");
  const [back] = await importFile(store, new File([out.blob], out.name));
  assert.deepEqual(await all(store, back), await all(store, id));
  assert.deepEqual(new Uint8Array(await (await store.image(back, "card.png")).arrayBuffer()), PNG);
  assert.equal((await store.read(back)).name, "Q3- plan - draft");
}));

test("exporting is remembered, up to the change that was exported", () => withStore(async (store) => {
  const id = await store.create({ name: "x", files: FILES }), row = async () => (await store.list()).groups[0].decks[0];
  assert.deepEqual([(await row()).exported, (await row()).unexported], [null, 1]);
  const out = await exportZip(store, [{ id, name: "x" }]);
  const { files } = await store.read(id);
  await store.write(id, { "slides/one.exd": { base: files["slides/one.exd"].hash, text: 'slide "Later"\n' } }); // while it was being saved
  await out.done();
  assert.equal((await row()).unexported, 1);
  assert.ok((await row()).exported);
}));

test("several decks go in one zip, a folder each, and all come back; one that doesn't read brings in none", () => withStore(async (store) => {
  const decks = [];
  for (const name of ["Same", "same", "Other"]) decks.push({ id: await store.create({ name, files: FILES }), name });
  const { name, blob } = await exportZip(store, decks);
  assert.match(name, /^excalideck-\d{4}-\d\d-\d\d\.zip$/);
  const ids = await importFile(store, new File([blob], name));
  assert.deepEqual((await Promise.all(ids.map((i) => store.read(i)))).map((d) => d.name), ["Same", "same-2", "Other"]);
  const before = (await store.list()).groups[0].decks.length;
  const bad = await zip([...Object.entries(FILES).map(([p, t]) => ({ path: `ok.deck/${p}`, bytes: t })), { path: "bad.deck/deck.exd", bytes: "what is this" }]);
  await assert.rejects(importFile(store, new File([bad], "two.zip")), /Couldn't import two\.zip: deck\.exd:1/);
  assert.equal((await store.list()).groups[0].decks.length, before);
}));

test("an exported zip opens with unzip and is a deck the CLI reads; a zipped deck folder imports", { skip: !(has("zip") && has("unzip")) && "needs zip and unzip" }, () => withStore(async (store) => {
  const dir = mkdtempSync(join(tmpdir(), "exd-zip-"));
  try {
    const id = await store.create({ name: "Talk é", files: FILES, images: { "card.png": new Blob([PNG]) } });
    const out = await exportZip(store, [{ id, name: "Talk" }]);
    writeFileSync(join(dir, "a.zip"), new Uint8Array(await out.blob.arrayBuffer()));
    execFileSync("unzip", ["-q", "a.zip"], { cwd: dir });
    assert.deepEqual(readDeckData(join(dir, "Talk.deck")), JSON.parse(await store.scene(id)));
    mkdirSync(join(dir, "Talk.deck/.git")); writeFileSync(join(dir, "Talk.deck/.git/deck.exd"), "no"); writeFileSync(join(dir, "Talk.deck/notes.md"), "mine");
    execFileSync("zip", ["-qr", "b.zip", "Talk.deck"], { cwd: dir });
    const [back] = await importFile(store, new File([readFileSync(join(dir, "b.zip"))], "b.zip"));
    assert.deepEqual(await all(store, back), await all(store, id));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));

test("an .excalidraw deck imports, exports, and imports again with the same slides", () => withStore(async (store) => {
  const src = readFileSync(join(ROOT, "examples/snapline/snapline.excalidraw"));
  const [id] = await importFile(store, new File([src], "Snapline.excalidraw"));
  const names = (t) => JSON.parse(t).elements.filter((e) => e.type === "frame").map((e) => e.name);
  assert.deepEqual(names(await store.scene(id)), names(src));
  const out = await exportExcalidraw(store, { id, name: "Snapline" });
  assert.equal(out.name, "Snapline.excalidraw");
  const [again] = await importFile(store, new File([out.blob], out.name));
  assert.deepEqual(names(await store.scene(again)), names(src));
}));

test("what isn't a deck is refused with the reason, and adds nothing", () => withStore(async (store) => {
  const refuse = (body, name, why) => assert.rejects(importFile(store, new File([body], name)), why);
  await refuse("hello", "x.txt", /import a \.zip/);
  await refuse("hello", "x.zip", /isn't a zip/);
  await refuse("hello", "x.excalidraw", /isn't an \.excalidraw/);
  await refuse('{"elements":[]}', "x.excalidraw", /no frames/);
  await refuse(await zip([{ path: "a.txt", bytes: "x" }]), "x.zip", /no deck in it/);
  const good = new Uint8Array(await (await zip([{ path: "deck.exd", bytes: FILES["deck.exd"].repeat(20) }])).arrayBuffer());
  const broken = good.slice(); broken[50] ^= 0xff;
  await refuse(broken, "x.zip", /damaged/);
  const lying = good.slice(), at = lying.findLastIndex((b, i) => b === 0x50 && lying[i + 1] === 0x4b && lying[i + 2] === 1); // says it unpacks to 9 bytes
  new DataView(lying.buffer).setUint32(at + 24, 9, true);
  await refuse(lying, "x.zip", /damaged/);
  const lost = good.slice(); new DataView(lost.buffer).setUint32(lost.length - 6, 0xfffffff0, true);
  await refuse(lost, "x.zip", /damaged/);
  await assert.rejects(unzip(new Blob([good]), { limit: 10 }), /too big/);
  const remote = JSON.stringify({ elements: [{ id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100, name: "A" }], files: { p: { id: "p", mimeType: "image/png", dataURL: "https://example.com/a.png" } } });
  await refuse(remote, "x.excalidraw", /isn't in the file/);
  assert.deepEqual((await store.list()).groups, []);
}));

test("file names are safe on any system", () => {
  assert.deepEqual(["a/b", "..", "", "talk.deck", "  x. ", 'a<b>:"c"'].map(fileName), ["a-b", "deck", "deck", "talk", "x", "a-b-c"]);
});
