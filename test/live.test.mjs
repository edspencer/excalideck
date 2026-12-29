// A deck that's playing follows its files, whoever changes them: in the player at ?deck=, in the editor's Present, and
// with `serve`. The browser parts need Playwright, and Present needs a built editor (`npm run build:editor`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, listen } from "../cli/server.mjs";
import { playwright } from "../cli/media.mjs";
import { Deck } from "../lib/excalideck.mjs";
import { parseDeck } from "../src/deck/deck.js";
import { toExcalidrawScene } from "../src/deck/compile.js";
import { followSlides, loadScene, placeAfter } from "../src/scene.js";
import { ServerStore } from "../src/store/server.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const pw = await playwright({ error() {}, warn() {}, info() {} });
const skip = !pw && "needs Playwright";
const HEAD = "excalideck 1\nsize 1600x900\nbackground #ffffff\n\n";
const slide = (title, ...labels) => `slide "${title}"\n${labels.map((l, i) => `rect b${i} "${l}" ${100 + i * 500},100 400x200\n`).join("")}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Where someone on slide `i` of one version ends up in the next. */
const lands = (a, b, i) => { const A = loadScene(a).slides, B = loadScene(b).slides; return B[placeAfter(A, B, followSlides(A, B), i)].title; };

test("the slide you're on is followed by what it is, not its number", () => {
  const deck = (order, titles = {}) => toExcalidrawScene(parseDeck({ "deck.exd": `${HEAD}${order.join("\n")}\n`,
    ...Object.fromEntries([...new Set(order.map((o) => o.split(":")[0]))].map((n) => [`slides/${n}.exd`, `${slide(titles[n] ?? n, n)}step "${titles[n] ?? n} 2"\nrect z "more" 100,500 300x200\n`])) }));
  const was = deck(["a", "b", "b:2", "c", "d"]);
  assert.equal(lands(was, deck(["new", "a", "b", "b:2", "c", "d"]), 3), "c", "one added before it");
  assert.equal(lands(was, deck(["b", "b:2", "c", "d"]), 3), "c", "one removed before it");
  assert.equal(lands(was, deck(["c", "a", "b", "b:2", "d"]), 3), "c", "moved");
  assert.equal(lands(was, deck(["new", "a", "b", "b:2", "c", "d"], { c: "Renamed" }), 3), "Renamed", "a new title, and one added before it");
  assert.equal(lands(was, deck(["a", "b", "b:2", "d"]), 3), "d", "deleted: the one that took its place");
  assert.equal(lands(was, deck(["a", "b", "c", "d"]), 2), "b", "a deleted step: the step before it");
  assert.equal(lands(was, deck(["a", "b", "b:2", "c"]), 4), "c", "the last one deleted");
  assert.equal(lands(was, deck(["x", "y"]), 4), "y", "nothing left of it: as near as there is");

  const script = (titles) => { const d = new Deck(); for (const t of titles) d.frame(t).box(t, { x: 100, y: 100, w: 300, h: 100 }); return d.toJSON(); };
  assert.equal(lands(script(["a", "b", "c"]), script(["a", "new", "b", "c"]), 1), "b", "a script's ids shift: the title decides");
  assert.equal(lands(script(["a", "b", "c"]), script(["a", "B!", "c"]), 1), "B!");
  const frames = (list) => ({ elements: list.map(([id, name], i) => ({ id, name, type: "frame", x: i * 2000, y: 0, width: 1600, height: 900 })) });
  assert.equal(lands(frames([["p", "Same"], ["q", "Same"], ["r", "Last"]]), frames([["q", "Same"], ["r", "Last"]]), 1), "Same", "a drawing's frames have ids");
});

/** A library with a deck folder of three slides, "one" "two" "three", and a browser on it. */
async function app(fn) {
  const dir = mkdtempSync(join(tmpdir(), "exd-live-")), deck = join(dir, "talk.deck");
  const put = (rel, body) => { const f = join(deck, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, body); };
  put("deck.exd", `${HEAD}one\ntwo\nthree\n`);
  for (const n of ["one", "two", "three"]) put(`slides/${n}.exd`, slide(n, `${n} before`));
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0), browser = await pw.chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 700 } });
    await context.addInitScript(() => { // the text drawn since it was last looked at, and every message shown
      window.__drawn = new Set(); window.__toasts = [];
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t) { window.__drawn.add(t); return fillText.apply(this, arguments); };
      addEventListener("DOMContentLoaded", () => { const t = document.querySelector("#toast"); if (t) new MutationObserver(() => window.__toasts.push(t.textContent)).observe(t, { childList: true }); });
    });
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message));
    await fn({ dir, page, put, base: l.base });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.closeAllConnections(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
}
const drawn = (p, text) => p.waitForFunction((t) => window.__drawn.has(t), text);
const still = (p) => p.waitForFunction(() => window.__deck?.count && !window.__deck.busy);
const state = (p) => p.evaluate(() => ({ idx: window.__deck.idx, count: window.__deck.count, hash: location.hash, toasts: window.__toasts }));

test("a plain ?deck= link shows changes as they're made, on the slide you were on, and says nothing", { skip }, () => app(async ({ page, put, base }) => {
  await page.goto(`${base}/player/?deck=talks%2Ftalk.deck#2`);
  await still(page); await drawn(page, "two before");
  put("slides/two.exd", slide("two", "two after"));
  await drawn(page, "two after");

  // a slide added before it, in two writes: the deck doesn't read in between, and the last good one stays up
  put("deck.exd", `${HEAD}one\nnew\ntwo\nthree\n`);
  await pause(600);
  assert.equal((await state(page)).count, 3);
  put("slides/new.exd", slide("new", "new"));
  await page.waitForFunction(() => window.__deck.count === 4);
  assert.deepEqual(await state(page), { idx: 2, count: 4, hash: "#3", toasts: [] });

  // the slide on screen is deleted
  put("deck.exd", `${HEAD}one\nnew\nthree\n`);
  await drawn(page, "three before");
  assert.equal((await state(page)).idx, 2);
}));

test("a change while a slide is moving waits for it to stop", { skip }, () => app(async ({ page, put, base }) => {
  await page.goto(`${base}/player/?deck=talks%2Ftalk.deck#1`);
  await still(page);
  await page.evaluate(() => { window.__deck.over.speed = 3; window.__deck.go(1); });
  put("slides/two.exd", slide("two", "two after"));
  await pause(1500);
  assert.deepEqual(await page.evaluate(() => [window.__deck.busy, window.__drawn.has("two after")]), [true, false]);
  await drawn(page, "two after");
  assert.deepEqual(await page.evaluate(() => [window.__deck.busy, window.__deck.idx]), [false, 1]);
}));

test("a deck that didn't read when it was opened appears once it does; a picture of a deck doesn't change", { skip }, () => app(async ({ page, put, base }) => {
  put("slides/one.exd", "nonsense\n");
  await page.goto(`${base}/player/?deck=talks%2Ftalk.deck`);
  await page.waitForFunction(() => !document.querySelector("#drop").hidden);
  put("slides/one.exd", slide("one", "one mended"));
  await drawn(page, "one mended");
  assert.equal(await page.isVisible("#drop"), false);

  await page.goto(`${base}/player/?static&deck=talks%2Ftalk.deck`);
  await drawn(page, "one mended");
  put("slides/one.exd", slide("one", "one again"));
  await pause(2000);
  assert.equal(await page.evaluate(() => window.__drawn.has("one again")), false);
}));

test("an .excalidraw file in the library is followed too, also when it's saved by renaming; another file dropped on stays", { skip }, () => app(async ({ dir, page, base }) => {
  const save = (label) => { const d = new Deck(); d.frame("Only").box(label, { x: 600, y: 400, w: 400, h: 100 }); d.save(join(dir, "new.tmp.excalidraw")); renameSync(join(dir, "new.tmp.excalidraw"), join(dir, "single.excalidraw")); };
  save("first");
  await page.goto(`${base}/player/?deck=talks%2Fsingle.excalidraw`);
  await drawn(page, "first");
  for (const label of ["second", "third"]) { save(label); await drawn(page, label); }

  const other = new Deck(); other.frame("Other").box("from a file", { x: 600, y: 400, w: 400, h: 100 });
  await page.setInputFiles("#file", { name: "other.excalidraw", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(other.toJSON())) });
  await drawn(page, "from a file");
  save("fourth"); await pause(2000);
  assert.equal(await page.evaluate(() => window.__drawn.has("fourth")), false);
}));

test("Present in the editor shows changes as they're made, and Esc goes back to the slide that was on screen",
  { skip: skip || (!existsSync(join(ROOT, "editor/dist/index.html")) && "needs `npm run build:editor`") }, () => app(async ({ page, put, base }) => {
    await page.goto(`${base}/editor/?deck=talks%2Ftalk.deck`);
    await page.waitForFunction(() => window.__exd?.ed.current?.opened);
    await page.click(".top .btn.primary");
    const player = await (await page.waitForSelector(".present iframe")).contentFrame();
    await still(player);
    await page.keyboard.press("ArrowRight"); await player.waitForFunction(() => window.__deck.idx === 1); await still(player);
    put("slides/new.exd", slide("new", "new")); put("deck.exd", `${HEAD}new\none\ntwo\nthree\n`); put("slides/two.exd", slide("two", "two after"));
    await drawn(player, "two after");
    assert.equal((await state(player)).idx, 2);
    await page.waitForFunction(() => window.__exd.session.texts["slides/new.exd"]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".present") && window.__exd.api.getSceneElements().some((e) => e.text === "two after"));
  }));

test("server store: listening again after an error that the browser gives up on", async () => {
  const made = [];
  class Stream { constructor() { made.push(this); this.readyState = 0; } addEventListener() {} close() { this.readyState = 2; } }
  const stop = new ServerStore({ EventSource: Stream }).watch("x", { changed() {} });
  made[0].onerror(); // the browser is reconnecting by itself
  made[0].readyState = 2; made[0].onerror(); // a proxy answered with an error page
  for (let i = 0; i < 100 && made.length < 2; i++) await pause(50);
  assert.equal(made.length, 2);
  made[1].readyState = 2; made[1].onerror(); stop();
  await pause(3300);
  assert.equal(made.length, 2, "stopped");
});
