// `excalideck guide` is what an agent with only a deck folder reads, so what it says is checked against the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDeck } from "../cli/deck-store.mjs";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { compileDeck, toExcalidrawScene } from "../src/deck/compile.js";
import { convert } from "../src/deck/convert.js";
import { GUIDE_LINE } from "../src/store/rules.js";
import { check } from "../src/check.js";
import { playwright } from "../cli/media.mjs";
import { guidePages } from "../website/scripts/guide-pages.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const cli = (...args) => spawnSync(process.execPath, [join(root, "bin/excalideck"), ...args], { encoding: "utf8" });
const guide = readFileSync(join(root, "skills/excalideck/deck-folders.md"), "utf8");
const manifest = (order) => `excalideck 1\nsize 1600x900\nbackground #ffffff\n\n${order.join("\n")}\n`;

test("guide prints the skill's pages, and names the ones there are", () => {
  assert.equal(cli("guide").stdout, guide);
  assert.match(cli("guide", "good-decks").stdout, /^# What makes a good deck\n/);
  const no = cli("guide", "nope");
  assert.equal(no.status, 2);
  assert.match(no.stderr, /there's no guide "nope".*good-decks/);
});

test("the docs pages made from the guides are up to date (node website/scripts/guide-pages.mjs)", () => {
  for (const { file, text } of guidePages()) assert.equal(readFileSync(file, "utf8"), text, file);
});

test("a new deck and a converted one point to the guide, and the editor's rewriting keeps the line, or its absence", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "xd-guide-")), "new.deck");
  assert.ok(createDeck(dir).ok);
  const fresh = readFileSync(join(dir, "deck.exd"), "utf8");
  assert.ok(fresh.startsWith(`${GUIDE_LINE}\nexcalideck 1\n`));
  const files = { "deck.exd": fresh, "slides/first-slide.exd": 'slide "First slide"\n' };
  assert.equal(printDeck(parseDeck(files))["deck.exd"], fresh);
  const bare = fresh.replace(`${GUIDE_LINE}\n`, "");
  assert.equal(printDeck(parseDeck({ ...files, "deck.exd": bare }))["deck.exd"], bare);
  const talk = JSON.parse(readFileSync(join(root, "examples/snapline/snapline.excalidraw"), "utf8"));
  assert.ok(printDeck(convert(talk).deck)["deck.exd"].startsWith(`${GUIDE_LINE}\nexcalideck 1\n`));
});

test("the guide's example slide is a deck with nothing wrong in it", () => {
  const lines = guide.slice(guide.indexOf('    slide "Flow"')).split("\n");
  const slide = lines.slice(0, lines.findIndex((l) => l && !l.startsWith("    "))).map((l) => l.slice(4)).join("\n");
  const r = check(toExcalidrawScene(parseDeck({ "deck.exd": manifest(["flow", "flow:2"]), "styles.exd": 'style service rect stroke="#1971c2"\n', "slides/flow.exd": slide })));
  assert.deepEqual([r.slides.length, r.errors, r.warnings], [2, 0, 0]);
  assert.deepEqual([r.transitions[0].morph.length, r.transitions[0].enter.length], [2, 2]);
});

test("what the guide says about components, from= and measured text is so", () => {
  const deck = parseDeck({
    "deck.exd": manifest(["one", "one:2", "two"]),
    "styles.exd": 'component card 200x100\n  rect body "Card" 0,0 200x100\n',
    "slides/one.exd": 'slide "One"\ntext t "Some words" 64,44\nuse card c1 100,300\nuse card c2 600,600 body.text="Other"\n\nstep "Moved"\n~ c2 700,600\n~ c1.body "New"\n',
    "slides/two.exd": 'slide "Two" from=one:2\n- c1\n',
  });
  const [a, b, c] = compileDeck(deck).map((s) => Object.fromEntries(s.elements.map((e) => [e.id, e])));
  assert.equal(a["c2.body"].text, "Other");
  assert.deepEqual([b["c2.body"].x, b["c1.body"].text], [700, "New"]);
  assert.deepEqual(Object.keys(c).sort(), ["c2.body", "t"]);
  assert.ok(toExcalidrawScene(deck).elements.find((e) => e.type === "text").width > 50, "text without a size is measured");
});

// the player builds the timeline, so this needs a browser
const pw = await playwright({ error() {}, warn() {}, info() {} });
let browser = null; try { browser = await pw?.chromium.launch(); } catch { /* no browser here */ }
test("delay=500 is when the moves end, at any speed, and delay=0 in a zoom", { skip: !browser && "needs Playwright" }, async () => {
  const { createServer, listen } = await import("../cli/server.mjs");
  const { ROOT, VERSION } = await import("../cli/paths.mjs");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const dir = join(mkdtempSync(join(tmpdir(), "xd-guide-")), "t.deck"); mkdirSync(join(dir, "slides"), { recursive: true });
  const step = (tag) => `step "S" [${tag}]\n~ a 100,600\n+ rect n "New" 900,400 200x100 delay=500\n`;
  writeFileSync(join(dir, "deck.exd"), manifest(["n", "n:2", "s", "s:2", "z", "in"]));
  for (const [f, tag] of [["n", "normal"], ["s", "slow"]]) writeFileSync(join(dir, `slides/${f}.exd`), `slide "N"\nrect a "A" 100,100 200x100\n\n${step(tag)}`);
  writeFileSync(join(dir, "slides/z.exd"), 'slide "Z"\nrect a "A" 100,100 200x100\n');
  writeFileSync(join(dir, "slides/in.exd"), 'slide "In" [zoom]\nrect a "A" 100,100 1400x700 valign=top\nrect n "New" 900,400 200x100 delay=0\n');
  const srv = await listen(createServer({ root: ROOT, version: VERSION, deckFile: dir }).server, 0);
  try {
    const page = await browser.newPage();
    await page.goto(`${srv.base}/player/?file=/deck.excalidraw&static&frame=1`);
    await page.evaluate(() => window.__deck.ready);
    for (const [from, to] of [[0, 1], [2, 3], [4, 5]]) {
      const t = await page.evaluate(([a, b]) => window.__deck.timeline(a, b), [from, to]);
      const move = t.pairs.find((p) => p.kind === "morph"), enter = t.pairs.find((p) => p.kind === "enter");
      assert.ok(Math.abs(enter.t0 - (move.t0 + move.dur)) < 0.01, `slide ${to + 1}: ${enter.t0} after ${move.t0 + move.dur}`);
    }
  } finally { await browser.close(); await srv.close(); }
});
