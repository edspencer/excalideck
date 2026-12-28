// The editor's server side: safe writes to a deck folder, recovering from a save cut off half-way, and reporting
// changes (cli/deck-store.mjs, cli/edit.mjs). Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashOf, readAll, recover, watchDeck, writeFiles, isDeckText, writeImage } from "../cli/deck-store.mjs";
import { createEditor, convertTarget } from "../cli/edit.mjs";
import { createServer, listen } from "../cli/server.mjs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
function deckDir() {
  const dir = mkdtempSync(join(tmpdir(), "exd-store-"));
  mkdirSync(join(dir, "slides"));
  writeFileSync(join(dir, "deck.exd"), "excalideck 1\nsize 1600x900\nbackground #ffffff\n\none\ntwo\n");
  writeFileSync(join(dir, "slides/one.exd"), 'slide "One"\ntext t "Hello" 64,44\n');
  writeFileSync(join(dir, "slides/two.exd"), 'slide "Two"\nrect b "Box" 100,100 200x100\n');
  return dir;
}

test("a write lands only if every file is still what it was based on", () => {
  const dir = deckDir();
  try {
    const { files } = readAll(dir);
    assert.deepEqual(Object.keys(files), ["deck.exd", "slides/one.exd", "slides/two.exd"]);
    const ok = writeFiles(dir, { "slides/one.exd": { base: files["slides/one.exd"].hash, text: 'slide "One"\ntext t "Hi" 64,44\n' } });
    assert.ok(ok.ok);
    assert.equal(readFileSync(join(dir, "slides/one.exd"), "utf8"), 'slide "One"\ntext t "Hi" 64,44\n');
    // someone else wrote two.exd since: neither file is written, and the caller gets what's there now
    writeFileSync(join(dir, "slides/two.exd"), 'slide "Two"\nrect b "Changed" 100,100 200x100\n');
    const stale = writeFiles(dir, {
      "slides/one.exd": { base: ok.files["slides/one.exd"], text: "x" },
      "slides/two.exd": { base: files["slides/two.exd"].hash, text: "y" },
    });
    assert.equal(stale.ok, false);
    assert.deepEqual(stale.stale, ["slides/two.exd"]);
    assert.match(stale.current["slides/two.exd"].text, /Changed/);
    assert.equal(readFileSync(join(dir, "slides/one.exd"), "utf8"), 'slide "One"\ntext t "Hi" 64,44\n');
    // a new file has no base; deleting one is text: null
    assert.ok(writeFiles(dir, { "slides/three.exd": { base: null, text: 'slide "3"\n' }, "slides/one.exd": { base: ok.files["slides/one.exd"], text: null } }).ok);
    assert.deepEqual(readdirSync(join(dir, "slides")).sort(), ["three.exd", "two.exd"]);
    assert.equal(writeFiles(dir, { "slides/three.exd": { base: null, text: "again" } }).ok, false, "a file that's appeared isn't overwritten");
    // nothing outside the deck's own files
    for (const p of ["../x.exd", "slides/../../x.exd", "notes.txt", ".hidden.exd", "slides/.x.exd", "images/a.png"]) assert.equal(isDeckText(p), false, p);
    assert.throws(() => writeFiles(dir, { "../evil.exd": { base: null, text: "x" } }), /not a deck file/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a save cut off half-way is finished on the next start; one cut off before its journal never happened", () => {
  const dir = deckDir();
  try {
    const { files } = readAll(dir);
    const writes = {
      "slides/one.exd": { base: files["slides/one.exd"].hash, text: "slide \"One\"\ntext t \"A\" 64,44\n" },
      "deck.exd": { base: files["deck.exd"].hash, text: files["deck.exd"].text.replace("two\n", "") },
      "slides/two.exd": { base: files["slides/two.exd"].hash, text: null },
    };
    // the process dies after the journal, before any rename
    assert.throws(() => writeFiles(dir, writes, { afterJournal: () => { throw new Error("killed"); } }), /killed/);
    assert.equal(readFileSync(join(dir, "slides/one.exd"), "utf8"), files["slides/one.exd"].text, "nothing renamed yet");
    assert.match(recover(dir), /finished a save that was interrupted \(3 files\)/);
    assert.equal(readFileSync(join(dir, "slides/one.exd"), "utf8"), writes["slides/one.exd"].text);
    assert.equal(existsSync(join(dir, "slides/two.exd")), false);
    assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith(".")), [], "no journal or temp files left");
    // temp files with no journal: the save hadn't started. They're removed and the files are as they were
    writeFileSync(join(dir, "slides/.one.exd.excalideck-tmp"), "half");
    assert.equal(recover(dir), null);
    assert.deepEqual(readdirSync(join(dir, "slides")).filter((f) => f.startsWith(".")), []);
    assert.equal(readFileSync(join(dir, "slides/one.exd"), "utf8"), writes["slides/one.exd"].text);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("every change to the folder is reported, with each file's hash", async () => {
  const dir = deckDir();
  try {
    const seen = [];
    const stop = watchDeck(dir, (sig) => seen.push(sig), { poll: 100 });
    await new Promise((r) => setTimeout(r, 150));
    writeFileSync(join(dir, "slides/two.exd"), 'slide "Two"\nrect b "Agent" 100,100 200x100\n');
    for (let i = 0; i < 40 && !seen.length; i++) await new Promise((r) => setTimeout(r, 50));
    stop();
    assert.ok(seen.length >= 1);
    assert.equal(seen.at(-1).files["slides/two.exd"], hashOf('slide "Two"\nrect b "Agent" 100,100 200x100\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the edit server: files over HTTP, compare-and-swap, only for this machine's pages", async () => {
  const dir = deckDir();
  const editor = createEditor({ start: dir, version: "test" });
  const { server } = createServer({ root: ROOT, version: "test", editor });
  const l = await listen(server, 0);
  try {
    const deck = await (await fetch(`${l.base}/api/deck`)).json();
    assert.equal(deck.files["slides/one.exd"].text, 'slide "One"\ntext t "Hello" 64,44\n');
    const put = (writes, headers = { "x-excalideck": "1" }) => fetch(`${l.base}/api/files`, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ writes }) });
    assert.equal((await put({ "slides/one.exd": { base: deck.files["slides/one.exd"].hash, text: "x" } }, {})).status, 403, "a page elsewhere can't write");
    const r = await put({ "slides/one.exd": { base: deck.files["slides/one.exd"].hash, text: 'slide "One"\ntext t "Yo" 64,44\n' } });
    assert.equal(r.status, 200);
    assert.equal((await put({ "slides/one.exd": { base: deck.files["slides/one.exd"].hash, text: "x" } })).status, 409, "based on old text");
    const scene = await (await fetch(`${l.base}/deck.excalidraw`)).json();
    assert.ok(scene.elements.some((e) => e.text === "Yo"), "the player gets the deck as saved");
  } finally { editor.close(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("an .excalidraw file is converted into a new folder beside it, and never written", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-conv-"));
  try {
    const file = join(dir, "talk.excalidraw"), src = readFileSync(join(ROOT, "examples/snapline/snapline.excalidraw"), "utf8");
    writeFileSync(file, src);
    mkdirSync(join(dir, "talk.deck")); // something that isn't a deck folder is in the way
    assert.equal(convertTarget(file), join(dir, "talk-2.deck"));
    const editor = createEditor({ start: file, version: "test" });
    const { server } = createServer({ root: ROOT, version: "test", editor });
    const l = await listen(server, 0);
    try {
      const offer = await (await fetch(`${l.base}/api/deck`)).json();
      assert.deepEqual(offer.convert, { file: "talk.excalidraw", target: "talk-2.deck", exists: false });
      const done = await (await fetch(`${l.base}/api/convert`, { method: "POST", headers: { "x-excalideck": "1" } })).json();
      assert.equal(done.dir, "talk-2.deck");
      const deck = await (await fetch(`${l.base}/api/deck`)).json();
      assert.ok(deck.files["deck.exd"]);
      assert.equal(readFileSync(file, "utf8"), src, "the .excalidraw file is unchanged");
    } finally { editor.close(); await l.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an uploaded card picture: only real images, never over another file, never outside images/", () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-img-"));
  try {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("rest")]);
    assert.deepEqual(writeImage(dir, "card.png", png), { ok: true, name: "card.png" });
    assert.ok(readFileSync(join(dir, "images", "card.png")).equals(png));
    assert.equal(writeImage(dir, "card.png", png).ok, true, "the same bytes again are fine");
    assert.equal(writeImage(dir, "card.png", Buffer.concat([png, png])).status, 409, "a different picture of that name is refused");
    assert.equal(writeImage(dir, "fake.png", Buffer.from("not a png")).status, 400);
    assert.equal(writeImage(dir, "pic.svg", Buffer.from("<svg/>")).status, 400);
    assert.equal(writeImage(dir, "../evil.png", png).status, 400);
    assert.equal(writeImage(dir, ".hidden.png", png).status, 400);
    assert.deepEqual(readdirSync(join(dir, "images")), ["card.png"], "no temporary file left behind");
    assert.ok(readAll(dir).images["card.png"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
