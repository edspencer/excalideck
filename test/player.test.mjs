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

// When (ms after going to slide 2) each piece of text is first drawn, and where it is then and at the end
async function arrivals(deck) {
  return inPlayer(deck, () => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    window.__seen = {};
    CanvasRenderingContext2D.prototype.fillText = function (t, x, y) {
      const m = this.getTransform(), at = [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
      if (window.__t0 != null) (window.__seen[t] ??= { t: window.__now() - window.__t0, at }).end = at;
      return fillText.apply(this, arguments);
    };
  }, async (page) => {
    const tick = () => page.evaluate(() => { window.__tick(1000 / 60); return window.__deck.busy; });
    while (await tick());
    await page.evaluate(() => { window.__t0 = window.__now(); window.__deck.go(1); });
    while (await tick());
    return page.evaluate(() => window.__seen);
  });
}

const near = (got, want, what) => assert.ok(Math.abs(got - want) <= 20, `${what}: arrives at ${got.toFixed(0)}ms, not ${want}ms`);

test("a delay sets when a shape arrives, counted from the first entrance and scaled by speed", { skip: !pw && "needs Playwright" }, async () => {
  for (const [tags, sp] of [[{}, 1], [{ speed: "slow" }, 1.6], [{ stagger: false }, 1], [{ transition: "fade" }, 1]]) {
    const d = new Deck();
    d.frame("Before").box("Anchor", { x: 100, y: 400 });
    const f = d.frame("After", tags), anchor = f.box("Anchor", { x: 100, y: 400 });
    f.text("one", { x: 600, y: 100, delay: 0 });
    f.text("two", { x: 600, y: 160, delay: 500 });
    f.text("three", { x: 600, y: 220, delay: 1500 });
    f.text("auto", { x: 900, y: 100 });
    const target = f.box("Target", { x: 400, y: 400, delay: 2000 });
    f.arrow(anchor, target, { label: "link", delay: 0 });
    const s = await arrivals(d), what = JSON.stringify(tags), t0 = s.one.t;
    near(s.two.t - t0, 500 * sp, `${what} two`);
    near(s.three.t - t0, 1500 * sp, `${what} three`);
    near(s.Target.t - t0, 2000 * sp, `${what} Target`);
    assert.ok(s.auto.t < s.two.t, `${what}: a shape without a delay keeps the automatic timing`);
    assert.ok(s.link.t >= s.Target.t, `${what}: an arrow never arrives before the shapes it joins, whatever its delay`);
  }
});

test("in a zoom, a delayed shape waits for the camera to stop and appears in place", { skip: !pw && "needs Playwright" }, async () => {
  const d = new Deck();
  d.frame("Box").box("Storage box", { x: 600, y: 300, w: 200, h: 80 });
  const f = d.frame("Inside", { transition: "zoom" });
  f.region("Storage box", { x: 100, y: 60, w: 1700, h: 900 });
  const rides = f.box("rides", { x: 300, y: 300 }), waits = f.box("waits", { x: 900, y: 300, delay: 0 });
  f.arrow(rides, waits, { label: "joins" });
  const s = await arrivals(d);
  assert.ok(s.rides.t < 1000, "a shape without a delay flies in with the camera");
  near(s.waits.t, 150 + 1000, "the delayed shape");
  assert.deepEqual(s.waits.at, s.waits.end, "it appears where it ends up");
  assert.ok(s.joins.t > s.waits.t, "an arrow to it waits for it");
  assert.deepEqual(s.joins.at, s.joins.end, "and appears in place too");
});

test("leaving or arriving at a drifting slide settles with the arrival, however late the last shape comes, and never jumps", { skip: !pw && "needs Playwright" }, async () => {
  // [transition, speed, when the arrival ends (ms), when a shape with delay 1500 starts]
  for (const [transition, speed, arrived, first] of [["fade", 1, 900, 1880], ["fade", 1.6, 1440, 3008], ["morph", 1, 1150, 2150], ["zoom", 1, 1150, 2650], ["camera", 1, 1900, null]]) {
    for (const [from, to] of [[true, false], [false, true], [true, true]]) {
      const d = new Deck(), what = `${transition} at ${speed}, drift ${from} to ${to}`;
      const a = d.frame("Picture", { drift: from }), b = d.frame("First", { transition, speed, drift: to });
      a.box("Still", { x: 100, y: 100, w: 300, h: 100 }); b.box("Still", { x: 100, y: 100, w: 300, h: 100 });
      a.box("Grows", { x: 1000, y: 500, w: 200, h: 80 }); b.box("Grows", { x: 900, y: 400, w: 500, h: 200 });
      b.text("late", { x: 200, y: 700, delay: 1500 }); b.text("last", { x: 200, y: 800, delay: 6000 });
      const path = await inPlayer(d, () => {
        const fillText = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (t, x, y) {
          const m = this.getTransform();
          (window.__at ??= {})[t] = [m.a * x + m.e, m.d * y + m.f]; // the canvas is never turned
          return fillText.apply(this, arguments);
        };
      }, (page) => page.evaluate(() => {
        let last; // a slide at rest isn't drawn again: it's where it was
        const go = () => { window.__at = {}; window.__tick(1000 / 60); last = window.__at.Still ?? last; return { ...window.__at, Still: last }; };
        while (window.__deck.busy) go();
        const path = [{ t: 0, at: go() }], t0 = window.__now();
        window.__deck.go(1);
        do path.push({ at: go(), t: window.__now() - t0 }); while (window.__deck.busy);
        for (let i = 0; i < 5; i++) path.push({ at: go(), t: window.__now() - t0 }); // and into the slide at rest
        return path;
      }));
      const move = (p, q) => Math.hypot(p.at.Still[0] - q.at.Still[0], p.at.Still[1] - q.at.Still[1]), end = path.at(-1);
      if (transition !== "camera") for (let i = 1; i < path.length; i++) assert.ok(move(path[i], path[i - 1]) < 2.5, `${what}: jumps ${move(path[i], path[i - 1]).toFixed(1)}px at ${path[i].t.toFixed(0)}ms`);
      if (!to) for (const p of path.filter((x) => x.t >= arrived)) assert.ok(move(p, end) < 0.01, `${what}: still moving at ${p.t.toFixed(0)}ms`);
      if (first != null) { const t = path.find((p) => p.at.late).t; assert.ok(Math.abs(t - first) <= 20, `${what}: the first delayed shape starts at ${t.toFixed(0)}ms`); }
      if (first != null && from && !to) assert.ok(move(path.find((p) => p.t > arrived / 2), end) > 0.5, `${what}: it does zoom out before that`);
    }
  }
});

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
