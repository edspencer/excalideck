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

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BIN = join(ROOT, "bin/excalideck");
const DECK = JSON.stringify({ type: "excalidraw", elements: [] });

/** A folder of decks: two at the top, one in a sub-folder, and ones the scan must skip. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "excalideck-lib-"));
  const put = (rel, body = DECK) => { mkdirSync(join(dir, rel, ".."), { recursive: true }); writeFileSync(join(dir, rel), body); };
  put("talks/b talk.excalidraw"); put("talks/A.excalidraw"); put("talks/aem/Asset Priming.excalidraw");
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
    assert.deepEqual(scan(join(dir, "talks")), ["A.excalidraw", "aem/Asset Priming.excalidraw", "b talk.excalidraw"]);
    const lib = listLibrary({ folders: [{ path: join(dir, "talks") }], decks: [{ path: join(dir, "solo/One.excalidraw"), name: "one" }] }, "cfg");
    assert.deepEqual(lib.groups.map((g) => [g.name, g.kind]), [["decks", "decks"], ["talks", "folder"]]);
    assert.deepEqual(lib.groups[1].decks.map((d) => d.id), ["talks/A.excalidraw", "talks/b talk.excalidraw", "talks/aem/Asset Priming.excalidraw"]);
    assert.equal(lib.groups[0].decks[0].id, "one");
    const gone = listLibrary({ folders: [{ path: join(dir, "nope") }], decks: [] });
    assert.equal(gone.groups[0].missing, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a deck id only ever names a listed deck or an .excalidraw file inside a listed folder", () => {
  const dir = fixture();
  const config = { folders: [{ path: join(dir, "talks"), name: "talks" }], decks: [{ path: join(dir, "solo/One.excalidraw"), name: "one" }] };
  try {
    assert.equal(resolveDeckId(config, "talks/aem/Asset Priming.excalidraw"), join(dir, "talks/aem/Asset Priming.excalidraw"));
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
    assert.throws(() => addEntry(config, join(dir, "talks/aem"), "talks"), /taken/);
    assert.throws(() => addEntry(config, join(dir, "talks/aem"), "no spaces"), /letters, digits/);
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
    assert.equal((await get("/deck/talks/aem/Asset%20Priming.excalidraw")).status, 200);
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
