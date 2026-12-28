// The library, the slide editor and Present as one app in a real browser: Edit stays in the tab and on the address the
// library is on, and what the browser keeps about a deck is that deck's. Needs Playwright and a built editor
// (`npm run build:editor`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, listen } from "../cli/server.mjs";
import { playwright } from "../cli/media.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const pw = await playwright({ error() {}, warn() {}, info() {} });
const skip = !pw ? "needs Playwright" : !existsSync(join(ROOT, "editor/dist/index.html")) ? "needs `npm run build:editor`" : false;

test("Edit opens in the same tab and address, saves, and goes back; decks and tabs keep out of each other's way", { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-app-"));
  const put = (rel, body) => { mkdirSync(join(dir, rel, ".."), { recursive: true }); writeFileSync(join(dir, rel), body); };
  for (const where of ["red team", "blue"]) { // the same folder name twice
    put(`${where}/talk.deck/deck.exd`, "excalideck 1\nsize 1600x900\nbackground #ffffff\n\none\ntwo\n");
    put(`${where}/talk.deck/slides/one.exd`, `slide "One"\nrect b "${where}" 100,100 400x200\n`);
    put(`${where}/talk.deck/slides/two.exd`, 'slide "Two"\nrect b "Box" 100,100 400x200\n');
  }
  const slide = (where) => readFileSync(join(dir, where, "talk.deck/slides/one.exd"), "utf8");
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0);
  const base = `http://excalideck.localhost:${l.port}`; // as a local proxy would have it
  const browser = await pw.chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
    await context.addInitScript(() => { // how many event streams this page holds
      window.__listening = 0;
      window.EventSource = class extends EventSource { constructor(u) { super(u); window.__listening++; } close() { window.__listening--; super.close(); } };
    });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const opened = (p) => p.waitForFunction(() => window.__exd?.ed.current?.opened);
    /** Move the slide's box, as a drag would leave it, without waiting for the save. */
    const move = (p, x) => p.evaluate((to) => { const a = window.__exd.api; a.updateScene({ elements: a.getSceneElements().map((e) => (e.id.startsWith("b") ? { ...e, x: e.x + to, version: e.version + 1 } : e)) }); }, x);

    await page.goto(`${base}/library/?deck=${encodeURIComponent("talks/red team/talk.deck")}`);
    await page.click("#edit");
    await opened(page);
    assert.equal(page.url(), `${base}/editor/?deck=${encodeURIComponent("talks/red team/talk.deck")}`);
    assert.equal(context.pages().length, 1, "no new tab");

    // a change made just before leaving is saved on the way out
    await move(page, 50);
    await page.click(".deckcell a");
    await page.waitForURL(/\/library\//);
    assert.match(slide("red team"), /150,100/);
    assert.match(slide("blue"), /100,100/);
    await page.waitForFunction(() => document.querySelectorAll("#tree .row").length === 2);

    // Present, from the editor, plays this deck
    await page.click("#edit"); await opened(page);
    await page.click(".top .btn.primary");
    const player = await (await page.waitForSelector(".present iframe")).contentFrame();
    await player.waitForFunction(() => window.__deck?.count === 2);
    await page.keyboard.press("Escape");

    // unsaved work is offered back on its own deck only
    await page.route("**/api/files/**", (r) => r.abort());
    await move(page, 70);
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("excalideck.unsaved.")));
    const other = await context.newPage();
    await other.goto(`${base}/editor/?deck=${encodeURIComponent("talks/blue/talk.deck")}`); await opened(other);
    assert.equal(await other.locator(".banner.warn").count(), 0);
    const again = await context.newPage();
    await again.goto(page.url()); await opened(again);
    assert.equal(await again.locator(".banner.warn").count(), 1);

    // a hidden tab lets its connection go, and catches up when it's shown
    const show = (hidden) => other.evaluate((h) => { Object.defineProperty(document, "hidden", { value: h, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
    assert.equal(await other.evaluate(() => window.__listening), 1);
    await show(true);
    assert.equal(await other.evaluate(() => window.__listening), 0);
    writeFileSync(join(dir, "blue/talk.deck/slides/one.exd"), 'slide "One"\nrect b "From an agent" 100,100 400x200\n');
    await show(false);
    await other.waitForFunction(() => window.__exd.session.texts["slides/one.exd"].includes("From an agent"));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("an .excalidraw deck: Edit offers the conversion, then edits the new folder under its own id", { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-app-"));
  writeFileSync(join(dir, "demo.excalidraw"), readFileSync(join(ROOT, "examples/snapline/snapline.excalidraw")));
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0);
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${l.base}/library/?deck=talks%2Fdemo.excalidraw`);
    await page.click("#edit");
    await page.click(".convert .btn.primary");
    await page.waitForURL(`${l.base}/editor/?deck=${encodeURIComponent("talks/demo.deck")}`);
    await page.waitForFunction(() => window.__exd?.ed.current?.opened);
    await page.goto(`${l.base}/editor/?deck=nope`);
    await page.waitForSelector("text=that deck isn't in the library");
  } finally { await browser.close(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
});
