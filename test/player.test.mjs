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
  d.frame("Box").box("Logs bucket", { x: 600, y: 400, w: 520, h: 120, size: 32 });
  d.frame("Region").region("Logs bucket", { x: 300, y: 250, w: 410, h: 230 });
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
        if (t === "Logs bucket") { const m = this.getTransform(); window.__at.push([m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]); }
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
