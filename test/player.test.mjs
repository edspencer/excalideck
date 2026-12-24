// The player in a real browser, on a clock the test drives, so a transition can be checked frame by frame.
// Needs Playwright (like `render` and `record`); skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deck } from "../lib/excalideck.mjs";
import { playwright } from "../cli/media.mjs";
import { createServer, listen } from "../cli/server.mjs";
import { ROOT, VERSION } from "../cli/paths.mjs";

const quiet = { error() {}, warn() {}, info() {} };
const pw = await playwright(quiet);

test("a box drilling down into a region moves its label smoothly from the centre to the top left", { skip: !pw && "needs Playwright" }, async () => {
  // a centred label on a box becomes the top-left label of a dashed region with the same text
  const d = new Deck();
  d.frame("Box").box("Storage box", { x: 600, y: 400, w: 520, h: 120, size: 32 });
  d.frame("Region").region("Storage box", { x: 300, y: 250, w: 410, h: 230 });
  const dir = mkdtempSync(join(tmpdir(), "excalideck-player-"));
  const file = d.save(join(dir, "deck.excalidraw"));
  const { server } = createServer({ root: ROOT, version: VERSION, deckFile: file, outDir: dir });
  const { base } = await listen(server, 0);
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await page.addInitScript(() => {
      let now = 0, queue = [];
      performance.now = () => now;
      window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
      window.__tick = (ms) => { now += ms; const q = queue; queue = []; for (const f of q) f(now); };
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      window.__at = [];
      CanvasRenderingContext2D.prototype.fillText = function (t, x, y) {
        if (t === "Storage box") { const m = this.getTransform(); window.__at.push([m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]); }
        return fillText.apply(this, arguments);
      };
    });
    await page.goto(`${base}/player/?file=/deck.excalidraw&nohud#1`);
    await page.evaluate(() => window.__deck.ready);
    await page.evaluate(() => document.fonts.ready);
    const frame = () => page.evaluate(() => { window.__at = []; window.__tick(1000 / 60); return { at: window.__at[0], busy: window.__deck.busy }; });
    let f; do f = await frame(); while (f.busy); // let the first slide build in
    const start = f.at;
    await page.evaluate(() => window.__deck.go(1));
    const path = [start];
    do { f = await frame(); path.push(f.at); } while (f.busy);
    const end = path.at(-1);
    const total = Math.hypot(end[0] - start[0], end[1] - start[1]);
    assert.ok(total > 50, "the label moves");
    for (let i = 1; i < path.length; i++) {
      const step = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
      assert.ok(step < total / 4, `frame ${i}: the label jumps ${step.toFixed(0)}px (of ${total.toFixed(0)}px in all)`);
    }
  } finally {
    await browser.close(); server.close(); rmSync(dir, { recursive: true, force: true });
  }
});

// Serve a deck and open it in the player on a clock the test drives. `fn(page)` does the checking.
async function inPlayer(deck, initScript, fn) {
  const dir = mkdtempSync(join(tmpdir(), "excalideck-player-"));
  const file = deck.save(join(dir, "deck.excalidraw"));
  const { server } = createServer({ root: ROOT, version: VERSION, deckFile: file, outDir: dir });
  const { base } = await listen(server, 0);
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await page.addInitScript(() => {
      let now = 0, queue = [];
      performance.now = () => now;
      window.__now = () => now;
      window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
      window.__tick = (ms) => { now += ms; const q = queue; queue = []; for (const f of q) f(now); };
    });
    if (initScript) await page.addInitScript(initScript);
    await page.goto(`${base}/player/?file=/deck.excalidraw&nohud#1`);
    await page.evaluate(() => window.__deck.ready);
    await page.evaluate(() => document.fonts.ready);
    return await fn(page);
  } finally {
    await browser.close(); server.close(); rmSync(dir, { recursive: true, force: true });
  }
}

test("solid fills follow rough.js's fill rule: ellipses fill, a closed line that crosses itself keeps its hole", { skip: !pw && "needs Playwright" }, async () => {
  const d = new Deck();
  const f = d.frame("Fills");
  const fill = { fill: "#ff0000", stroke: "#000000" };
  f.box("", { ...fill, key: "solid ellipse", shape: "ellipse", x: 50, y: 50, w: 400, h: 260 });
  f.box("", { ...fill, key: "dashed ellipse", shape: "ellipse", dashed: true, x: 550, y: 50, w: 400, h: 260 });
  f.box("", { ...fill, key: "rounded", x: 1050, y: 50, w: 400, h: 260 });
  f.box("", { ...fill, key: "diamond", shape: "diamond", x: 50, y: 450, w: 400, h: 300 });
  // a five-pointed star drawn in one closed stroke: in Excalidraw its middle is a hole
  const star = Array.from({ length: 6 }, (_, k) => { const a = (-90 + k * 144) * Math.PI / 180; return [200 + 190 * Math.cos(a), 200 + 190 * Math.sin(a)]; });
  star[5] = [...star[0]];
  const [sx, sy] = star[0];
  d.elements.push(d.base("line", f.id, f.x + 600 + sx, f.y + 420 + sy, 400, 400, { backgroundColor: "#ff0000", points: star.map(([x, y]) => [x - sx, y - sy]) }));
  const a = f.box("", { key: "a", x: 1100, y: 450, w: 100, h: 60, fill: "#ffffff" }), b = f.box("", { key: "b", x: 1100, y: 750, w: 100, h: 60, fill: "#ffffff" });
  const arrow = f.arrow(a, b); arrow.el.endArrowhead = "dot";
  const px = await inPlayer(d, null, async (page) => {
    while (await page.evaluate(() => { window.__tick(1000 / 60); return window.__deck.busy; }));
    return page.evaluate(([W, pts]) => {
      const c = document.getElementById("c"), k = c.width / W, ctx = c.getContext("2d");
      return Object.fromEntries(Object.entries(pts).map(([name, [x, y]]) => [name, [...ctx.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data.slice(0, 3)]]));
    }, [d.w, { "solid ellipse": [250, 180], "dashed ellipse": [750, 180], rounded: [1250, 180], diamond: [250, 600],
      "star middle": [800, 625], "star point": [800, 450], dot: [1150, 737], background: [1500, 600] }]);
  });
  const red = (p) => p[0] > 200 && p[1] < 80 && p[2] < 80, white = (p) => p.every((v) => v > 240);
  for (const name of ["solid ellipse", "dashed ellipse", "rounded", "diamond", "star point"]) assert.ok(red(px[name]), `${name} is filled: ${px[name]}`);
  assert.ok(white(px["star middle"]), `the star's middle is a hole: ${px["star middle"]}`);
  assert.ok(!white(px.dot), `a dot arrowhead is filled: ${px.dot}`);
  assert.ok(white(px.background), `background: ${px.background}`);
});
