// The deck library: ~/.excalideck/config.json, what it lists, which files the server will hand out, and the
// add / remove / decks commands that edit it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addEntry, listLibrary, readConfig, removeEntry, resolveDeckId, scan } from "../cli/library.mjs";
import { createServer, listen } from "../cli/server.mjs";
import { playwright } from "../cli/media.mjs";
import { Deck } from "../lib/excalideck.mjs";

const pw = await playwright({ error() {}, warn() {}, info() {} });

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BIN = join(ROOT, "bin/excalideck");
const DECK = JSON.stringify({ type: "excalidraw", elements: [] });

/** A folder of decks: two at the top, one in a sub-folder, and ones the scan must skip. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "excalideck-lib-"));
  const put = (rel, body = DECK) => { mkdirSync(join(dir, rel, ".."), { recursive: true }); writeFileSync(join(dir, rel), body); };
  put("talks/b talk.excalidraw"); put("talks/A.excalidraw"); put("talks/apps/Road Map.excalidraw");
  put("talks/.localidraw/trash/old.excalidraw"); put("talks/node_modules/x/y.excalidraw"); put("talks/.hidden.excalidraw");
  put("talks/notes.md", "# not a deck"); put("solo/One.excalidraw"); put("secret.txt", "no");
  return dir;
}

function run(args, env) {
  try {
    return { code: 0, stdout: execFileSync(process.execPath, [BIN, ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (err) { return { code: err.status, stdout: err.stdout ?? "", stderr: err.stderr ?? "" }; }
}

test("a folder brings in every .excalidraw under it, top level first, skipping dot-folders and node_modules", () => {
  const dir = fixture();
  try {
    assert.deepEqual(scan(join(dir, "talks")), ["A.excalidraw", "apps/Road Map.excalidraw", "b talk.excalidraw"]);
    const lib = listLibrary({ folders: [{ path: join(dir, "talks") }], decks: [{ path: join(dir, "solo/One.excalidraw"), name: "one" }] }, "cfg");
    assert.deepEqual(lib.groups.map((g) => [g.name, g.kind]), [["decks", "decks"], ["talks", "folder"]]);
    assert.deepEqual(lib.groups[1].decks.map((d) => d.id), ["talks/A.excalidraw", "talks/b talk.excalidraw", "talks/apps/Road Map.excalidraw"]);
    assert.equal(lib.groups[0].decks[0].id, "one");
    const gone = listLibrary({ folders: [{ path: join(dir, "nope") }], decks: [] });
    assert.equal(gone.groups[0].missing, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a deck id only ever names a listed deck or an .excalidraw file inside a listed folder", () => {
  const dir = fixture();
  const config = { folders: [{ path: join(dir, "talks"), name: "talks" }], decks: [{ path: join(dir, "solo/One.excalidraw"), name: "one" }] };
  try {
    assert.equal(resolveDeckId(config, "talks/apps/Road Map.excalidraw"), join(dir, "talks/apps/Road Map.excalidraw"));
    assert.equal(resolveDeckId(config, "one"), join(dir, "solo/One.excalidraw"));
    for (const bad of ["talks/../secret.txt", "talks/../solo/One.excalidraw", "talks/.localidraw/trash/old.excalidraw",
      "talks/notes.md", "talks//A.excalidraw", "nope/A.excalidraw", "talks", "", "../secret.txt", "talks/missing.excalidraw"]) {
      assert.equal(resolveDeckId(config, bad), undefined, bad);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("add and remove keep names unique and refuse what they can't use", () => {
  const dir = fixture();
  try {
    const config = { folders: [], decks: [] };
    assert.equal(addEntry(config, join(dir, "talks")).name, "talks");
    assert.equal(addEntry(config, join(dir, "solo/One.excalidraw")).kind, "deck");
    assert.equal(addEntry(config, join(dir, "solo"), undefined).name, "solo");
    assert.throws(() => addEntry(config, join(dir, "talks")), /already in the library/);
    assert.throws(() => addEntry(config, join(dir, "secret.txt")), /isn't an .excalidraw file/);
    assert.throws(() => addEntry(config, join(dir, "talks/apps"), "talks"), /taken/);
    assert.throws(() => addEntry(config, join(dir, "talks/apps"), "no spaces"), /letters, digits/);
    assert.equal(removeEntry(config, "solo").kind, "folder");
    assert.equal(removeEntry(config, join(dir, "solo/One.excalidraw")).kind, "deck");
    assert.equal(removeEntry(config, "nothing"), undefined);
    assert.deepEqual(config.folders.map((f) => f.name), ["talks"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a broken config says where it is; unknown keys survive add", () => {
  const home = mkdtempSync(join(tmpdir(), "excalideck-home-"));
  const dir = fixture();
  try {
    writeFileSync(join(home, "config.json"), "{ nope");
    assert.throws(() => readConfig(join(home, "config.json")), /config\.json isn't valid JSON/);
    writeFileSync(join(home, "config.json"), JSON.stringify({ theme: "dark", folders: [] }));
    assert.equal(run(["add", join(dir, "talks")], { EXCALIDECK_HOME: home }).code, 0);
    const saved = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
    assert.equal(saved.theme, "dark");
    assert.equal(saved.folders[0].name, "talks");
    const listed = JSON.parse(run(["decks", "--json"], { EXCALIDECK_HOME: home }).stdout);
    assert.equal(listed.groups[0].decks.length, 3);
    assert.equal(run(["remove", "talks"], { EXCALIDECK_HOME: home }).code, 0);
    assert.equal(run(["remove", "talks"], { EXCALIDECK_HOME: home }).code, 2, "removing what isn't there is a usage error");
    assert.equal(run(["library", "--json"], { EXCALIDECK_HOME: home }).code, 2);
  } finally { rmSync(home, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); }
});

test("the library server lists decks, serves them by id, and nothing else", async () => {
  const dir = fixture();
  const home = mkdtempSync(join(tmpdir(), "excalideck-home-"));
  const configFile = join(home, "config.json");
  writeFileSync(configFile, JSON.stringify({ folders: [{ path: join(dir, "talks") }] }));
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { configFile } });
  const l = await listen(server, 0);
  const get = (p, init) => fetch(`${l.base}${p}`, { redirect: "manual", ...init });
  try {
    assert.equal((await get("/")).headers.get("location"), "/library/");
    assert.equal((await get("/library/")).status, 200);
    const doc = await (await get("/api/decks")).json();
    assert.equal(doc.config, configFile);
    assert.equal(doc.groups[0].decks.length, 3);
    assert.equal((await get("/deck/talks/apps/Road%20Map.excalidraw")).status, 200);
    assert.equal((await get("/deck/talks/%2e%2e/secret.txt")).status, 404);
    assert.equal((await get("/deck/talks/.localidraw/trash/old.excalidraw")).status, 404);
    assert.equal((await get("/deck/talks/A.excalidraw", { method: "PUT", body: "{}" })).status, 405, "read-only, for now");
    // The config is read on every request: a deck added to it is there on the next one.
    writeFileSync(configFile, JSON.stringify({ folders: [{ path: join(dir, "talks") }], decks: [{ path: join(dir, "solo/One.excalidraw"), name: "one" }] }));
    assert.equal((await get("/deck/one")).status, 200);
    writeFileSync(configFile, "{ broken");
    assert.match((await (await get("/api/decks")).json()).error, /isn't valid JSON/);
    assert.equal((await get("/api/health")).status, 200);
  } finally { await l.close(); rmSync(dir, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); }
});


test("a deck folder is one deck: listed, served compiled, opened in the editor; what's inside it isn't scanned", async () => {
  const dir = mkdtempSync(join(tmpdir(), "excalideck-lib-"));
  const home = mkdtempSync(join(tmpdir(), "excalideck-home-"));
  const put = (rel, body) => { mkdirSync(join(dir, rel, ".."), { recursive: true }); writeFileSync(join(dir, rel), body); };
  put("talks/A.excalidraw", DECK);
  put("talks/demo.deck/deck.exd", "excalideck 1\nsize 1600x900\nbackground #ffffff\n\nfirst\n");
  put("talks/demo.deck/slides/first.exd", 'slide "First"\nrect box "Hello" 100,100 200x100\n');
  put("talks/demo.deck/inside.excalidraw", DECK); // part of the deck folder, not a deck of its own
  put("talks/plain/notes.md", "# a folder without a deck.exd is looked through");
  try {
    assert.deepEqual(scan(join(dir, "talks")), ["A.excalidraw", "demo.deck"]);
    const config = { folders: [{ path: join(dir, "talks") }], decks: [] };
    const listed = listLibrary(config).groups[0].decks;
    assert.deepEqual(listed.map((d) => [d.id, d.name, d.folder]), [["talks/A.excalidraw", "A", false], ["talks/demo.deck", "demo", true]]);
    assert.equal(resolveDeckId(config, "talks/demo.deck"), join(dir, "talks/demo.deck"));
    assert.equal(resolveDeckId(config, "talks/plain"), undefined, "a plain folder isn't a deck");
    assert.equal(resolveDeckId(config, "talks/demo.deck/inside.excalidraw"), join(dir, "talks/demo.deck/inside.excalidraw"), "still inside the listed folder");
    // added on its own, a deck folder is one deck
    const c2 = { folders: [], decks: [] };
    assert.equal(addEntry(c2, join(dir, "talks/demo.deck")).kind, "deck");
    assert.equal(resolveDeckId(c2, "demo"), join(dir, "talks/demo.deck"));
    const configFile = join(home, "config.json");
    writeFileSync(configFile, JSON.stringify(config));
    const { server } = createServer({ root: ROOT, version: "0.0.0", library: { configFile } });
    const l = await listen(server, 0);
    try {
      const scene = await (await fetch(`${l.base}/deck/talks/demo.deck`)).json();
      assert.ok(scene.elements.some((e) => e.type === "frame"), "compiled to slides");
      const post = (id, headers = { "x-excalideck": "1" }) => fetch(`${l.base}/api/edit/${id}`, { method: "POST", headers });
      assert.equal((await post("talks/demo.deck", {})).status, 403, "only the library's own page");
      assert.equal((await post("talks/plain")).status, 404);
      const { url } = await (await post("talks/demo.deck")).json();
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/editor\/$/);
      assert.equal((await (await post("talks/demo.deck")).json()).url, url, "one editor per deck");
      const deck = await (await fetch(new URL("/api/deck", url))).json();
      assert.ok(deck.files["slides/first.exd"].text.includes("Hello"));
    } finally { await l.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); }
});

test("the sidebar's overview shows the deck as a tree with thumbnails, and clicking a slide goes there", { skip: !pw && "needs Playwright" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "excalideck-ov-"));
  const d = new Deck();
  d.frame("Agenda").box("Agenda", { x: 600, y: 400, w: 400, h: 100 });
  d.frame("Part one", { depth: 1 }).box("One", { x: 600, y: 400, w: 400, h: 100 });
  for (const n of [1, 2, 3]) d.frame(`Build ${n}`, { depth: 2, series: "build" }).box(`Step ${n}`, { x: 200 + n * 300, y: 400, w: 250, h: 100 });
  d.frame("Wrap up").box("Done", { x: 600, y: 400, w: 400, h: 100 });
  d.save(join(dir, "talk.excalidraw"));
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0);
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
    await page.goto(`${l.base}/library/?deck=${encodeURIComponent("talks/talk.excalidraw")}`);
    await page.waitForFunction(() => document.querySelectorAll("#tree .row").length > 0);
    const rows = () => page.$$eval("#tree .row", (rs) => rs.map((r) => r.querySelector(".t").textContent));
    // On slide 1: the agenda is open, Part one and the series are shut.
    assert.deepEqual(await rows(), ["Agenda", "Part one", "Wrap up"]);
    assert.equal(await page.textContent("#stats"), "6 slides · 2 sections · 1 series");
    await page.click("#tree .row:has-text('Part one') .caret");
    assert.deepEqual(await rows(), ["Agenda", "Part one", "Build 1", "Wrap up"]);
    await page.click("#tree .row:has-text('Build 1') .caret");
    assert.deepEqual(await rows(), ["Agenda", "Part one", "Build 1", "Build 2", "Build 3", "Wrap up"]);
    // Clicking a slide tells the player to go there, and the player's answer moves the highlight.
    await page.click("#tree .row:has-text('Build 3')");
    const player = page.frame({ url: /\/player\// });
    await page.waitForFunction(() => document.querySelector("#tree .row.on .t")?.textContent === "Build 3");
    assert.equal(await player.evaluate(() => window.__deck.idx), 4);
    // The other views draw from thumbnails the player makes; the chooser is a page below the overview.
    await page.click("#views [data-view=map]");
    await page.waitForFunction(() => [...document.querySelectorAll("#tree .cell img")].every((i) => i.src.startsWith("data:image/")) && document.querySelectorAll("#tree .cell").length === 6);
    assert.equal(await page.evaluate(() => localStorage.getItem("excalideck.library.view")), "map");
    assert.deepEqual(await page.$$eval("#tree .sec .h b", (bs) => bs.map((b) => b.textContent)), ["Agenda", "Wrap up"]);
    await page.click("#deck");
    assert.equal(await page.isVisible("#find"), true);
    assert.equal(await page.isVisible("#tree"), false);
    await page.click("#back");
    assert.equal(await page.isVisible("#tree"), true);
  } finally { await browser.close(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
});
