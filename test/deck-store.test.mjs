// The editor's server side: safe writes to a deck folder, recovering from a save cut off half-way, and reporting
// changes (cli/deck-store.mjs, cli/edit.mjs). Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashOf, readAll, recover, watchDeck, writeFiles, writeImage } from "../cli/deck-store.mjs";
import { isDeckText } from "../src/store/rules.js";
import { request } from "node:http";
import { convertTarget } from "../cli/edit.mjs";
import { answersTo, createServer, isLocalHost, listen } from "../cli/server.mjs";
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

/** A library server on `library`, and a fetch for its paths. */
async function serve(library, more = {}) {
  const { server } = createServer({ root: ROOT, version: "test", library, ...more });
  const l = await listen(server, 0);
  return { ...l, get: (p, init) => fetch(`${l.base}${p}`, { redirect: "manual", ...init }) };
}
const OURS = { "x-excalideck": "1" };
/** Any Host header: fetch won't send one of its own. */
const asHost = (l, path, host, method = "GET", headers = {}) => new Promise((ok, fail) => {
  const r = request({ host: "127.0.0.1", port: l.port, path, method, headers: { host, ...headers } }, (res) => { res.resume(); ok(res.statusCode); });
  r.on("error", fail); r.end();
});

test("the editor's routes: each names its deck, compare-and-swap, only for this machine's pages", async () => {
  const dir = deckDir(), other = deckDir();
  const l = await serve({ config: { folders: [], decks: [{ path: dir, name: "a" }, { path: other, name: "b" }] } });
  try {
    const deck = await (await l.get("/api/deck/a")).json();
    assert.equal(deck.files["slides/one.exd"].text, 'slide "One"\ntext t "Hello" 64,44\n');
    assert.notEqual(deck.key, (await (await l.get("/api/deck/b")).json()).key, "unsaved work is filed by folder, not by name");
    const put = (id, writes, headers = OURS) => l.get(`/api/files/${id}`, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ writes }) });
    const base = deck.files["slides/one.exd"].hash, yo = 'slide "One"\ntext t "Yo" 64,44\n';
    assert.equal((await put("a", { "slides/one.exd": { base, text: "x" } }, {})).status, 403, "a page elsewhere can't write");
    assert.equal((await put("a", { "slides/one.exd": { base, text: yo } })).status, 200);
    assert.equal((await put("a", { "slides/one.exd": { base, text: "x" } })).status, 409, "based on old text");
    assert.equal((await put("a", { "../x.exd": { base: null, text: "x" } })).status, 400);
    assert.equal((await put("nope", {})).status, 404);
    assert.equal((await l.get("/api/convert/a")).status, 405);
    const scene = await (await l.get("/deck/a")).json();
    assert.ok(scene.elements.some((e) => e.text === "Yo"), "the player gets the deck as saved");
    assert.ok((await (await l.get("/deck/b")).json()).elements.some((e) => e.text === "Hello"), "the other deck is untouched");
    const png = Buffer.from("89504e470d0a1a0a00", "hex");
    assert.equal((await l.get("/api/images/a?name=card.png", { method: "PUT", headers: OURS, body: png })).status, 200);
    assert.equal((await l.get("/api/images/a?name=card.png")).headers.get("content-type"), "image/png");
    assert.equal((await l.get("/api/images/b?name=card.png")).status, 404);
    assert.equal((await l.get("/api/images/a?name=../deck.exd")).status, 404);
  } finally { await l.close(); for (const d of [dir, other]) rmSync(d, { recursive: true, force: true }); }
});

test("a library answers to this machine's names, a local proxy's among them, and to no others", async () => {
  const dir = deckDir();
  const l = await serve({ config: { folders: [], decks: [{ path: dir, name: "a" }] } });
  try {
    for (const host of ["127.0.0.1:1", "localhost", "[::1]:80", "excalideck.localhost", "a.b.localhost:8080"]) assert.equal(isLocalHost(host), true, host);
    for (const host of ["evil.example", "localhost.evil.example", "evillocalhost", "127.0.0.1.evil.example", ".localhost", "", undefined]) assert.equal(isLocalHost(host), false, String(host));
    for (const path of ["/api/decks", "/api/deck/a", "/deck/a", "/api/events/a", "/library/"]) assert.equal(await asHost(l, path, "evil.example"), 403, path);
    assert.equal(await asHost(l, "/api/deck/a", "excalideck.localhost"), 200);
    assert.equal(await asHost(l, "/api/health", "evil.example"), 200, "health answers anyone (SPEC §8)");
  } finally { await l.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a library given names answers to those too, and on the network to any IP address", async () => {
  const names = ["decks.example"];
  assert.equal(answersTo("Decks.Example:8080", { names }), true);
  for (const host of ["evil.example", "x.decks.example", "decks.example.evil.example", "192.0.2.7", "", undefined]) assert.equal(answersTo(host, { names }), false, String(host));
  for (const host of ["192.0.2.7:5190", "[2001:db8::1]:5190", "[2001:db8::1]", "localhost"]) assert.equal(answersTo(host, { network: true }), true, host);
  for (const host of ["evil.example", "192.0.2.7.evil.example", "decks.example", "", undefined]) assert.equal(answersTo(host, { network: true }), false, String(host));
  const dir = deckDir(), { server } = createServer({ root: ROOT, version: "0", library: { config: { folders: [], decks: [{ path: dir, name: "a" }] } }, allow: { names } });
  const l = await listen(server, 0);
  try {
    assert.equal(await asHost(l, "/api/deck/a", "decks.example"), 200);
    assert.equal(await asHost(l, "/api/deck/a", "evil.example"), 403);
    assert.equal(await asHost(l, "/api/files/a", "decks.example", "PUT"), 403, "a page elsewhere still can't write");
  } finally { await l.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("events: the state on connecting, then each change; closing the server ends them", async () => {
  const dir = deckDir();
  const l = await serve({ config: { folders: [], decks: [{ path: dir, name: "a" }] } });
  try {
    const reader = (await l.get("/api/events/a")).body.getReader(), dec = new TextDecoder();
    let buf = "";
    const next = async () => {
      for (;;) {
        const m = /event: changed\ndata: (.*)\n\n/.exec(buf);
        if (m) { buf = buf.slice(m.index + m[0].length); return JSON.parse(m[1]); }
        const { value, done } = await reader.read();
        if (done) return null;
        buf += dec.decode(value);
      }
    };
    assert.ok((await next()).files["slides/one.exd"]);
    const text = 'slide "One"\ntext t "Agent" 64,44\n';
    writeFileSync(join(dir, "slides/one.exd"), text);
    assert.equal((await next()).files["slides/one.exd"], hashOf(text));
    const closed = l.close(); // would wait for ever on an open stream
    assert.equal(await next(), null);
    await closed;
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an .excalidraw file is converted into a new folder beside it, and never written", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-conv-"));
  try {
    const file = join(dir, "talk.excalidraw"), src = readFileSync(join(ROOT, "examples/snapline/snapline.excalidraw"), "utf8");
    writeFileSync(file, src);
    mkdirSync(join(dir, "talk.deck")); // something that isn't a deck folder is in the way
    assert.equal(convertTarget(file), join(dir, "talk-2.deck"));
    const l = await serve({ config: { folders: [{ path: dir, name: "talks" }], decks: [] } });
    try {
      const offer = await (await l.get("/api/deck/talks/talk.excalidraw")).json();
      assert.deepEqual(offer.convert, { file: "talk.excalidraw", target: "talk-2.deck", exists: false });
      const { id } = await (await l.get("/api/convert/talks/talk.excalidraw", { method: "POST", headers: OURS })).json();
      assert.equal(id, "talks/talk-2.deck");
      assert.ok((await (await l.get(`/api/deck/${id}`)).json()).files["deck.exd"]);
      assert.equal(readFileSync(file, "utf8"), src, "the .excalidraw file is unchanged");
    } finally { await l.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("converting a deck listed on its own adds the folder to the library; `edit` then opens the folder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-conv-")), configFile = join(dir, "config.json"), file = join(dir, "talk.excalidraw");
  writeFileSync(file, readFileSync(join(ROOT, "examples/snapline/snapline.excalidraw")));
  writeFileSync(configFile, JSON.stringify({ theme: "dark", decks: [{ path: file, name: "talk" }] }));
  const convert = async (l) => (await (await l.get("/api/convert/talk", { method: "POST", headers: OURS })).json()).id;
  try {
    let l = await serve({ configFile });
    try {
      assert.equal(await convert(l), "talk-2");
      const saved = JSON.parse(readFileSync(configFile, "utf8"));
      assert.deepEqual(saved.decks.map((d) => d.path), [file, join(dir, "talk.deck")]);
      assert.equal(saved.theme, "dark");
      assert.equal(await convert(l), "talk-2", "again: the same folder, not listed twice");
    } finally { await l.close(); }
    l = await serve({ config: { folders: [], decks: [{ path: file }] } }, { editing: "talk" });
    try {
      assert.equal((await l.get("/")).headers.get("location"), "/editor/?deck=talk");
      const id = await convert(l);
      assert.equal((await l.get("/editor/")).headers.get("location"), `/editor/?deck=${id}`);
      assert.ok((await (await l.get(`/api/deck/${id}`)).json()).files);
    } finally { await l.close(); }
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
