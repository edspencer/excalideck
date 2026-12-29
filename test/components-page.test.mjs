// The deck's components in a real browser: the section under the slide list, their page, what's marked in the list,
// suggestions made and dismissed, and what the editor asks when one copy is changed. Needs Playwright and a built
// editor (`npm run build:editor`).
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
const built = existsSync(join(ROOT, "editor/dist/index.html")) ? false : "needs `npm run build:editor`";

const slide = (n, more = "") => `slide "Slide ${n}"\nrect db "Database" 700,300 300x140\nrect api "API" 100,300 260x140\narrow go 366,370 pts=328,0 from=api to=db\n${more}`;
const DECK = {
  "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\ns1\ns2\ns3\nend\n",
  "slides/s1.exd": slide(1, 'oval who "Customer" 100,600 240x120\n'), "slides/s2.exd": slide(2, 'oval who "Customer" 100,600 240x120\n'), "slides/s3.exd": slide(3, 'oval who "Customer" 100,600 240x120\n'),
  "slides/end.exd": 'slide "End"\ntext t "Thanks" 100,100\n',
};

for (const engine of ["chromium", "webkit"]) {
  const skip = built || (!pw ? "needs Playwright" : !existsSync(pw[engine].executablePath()) ? `needs Playwright's ${engine}` : false);
  test(`components page (${engine}): suggestions, marks in the list, editing, and changing one copy`, { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "exd-comps-")), file = (f) => join(dir, "talk.deck", f), read = (f) => readFileSync(file(f), "utf8");
    for (const [f, text] of Object.entries(DECK)) { mkdirSync(join(file(f), ".."), { recursive: true }); writeFileSync(file(f), text); }
    const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
    const l = await listen(server, 0), browser = await pw[engine].launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1400, height: 860 } }), errors = [];
      page.on("pageerror", (e) => { if (e.message !== "Can't find variable: document") errors.push(e.message); }); // Excalidraw's font worker, in WebKit: it carries on without it
      page.setDefaultTimeout(8000);
      await page.goto(`http://127.0.0.1:${l.port}/editor/?deck=${encodeURIComponent("talks/talk.deck")}`);
      await page.waitForFunction(() => window.__exd?.ed.current?.opened);
      const marked = () => page.locator("[data-row].pink").count(), has = (sel, text) => page.locator(sel, { hasText: text }).first().waitFor();
      const until = async (fn, what) => { for (let t = 0; t < 80; t++) { if (fn()) return; await page.waitForTimeout(100); } assert.fail(what); };

      // no components yet: two lines, and what could be one
      await has(".shelf", "none yet"); await has(".shelf .sub", "3");
      await page.click(".shelf .sub");
      assert.equal(await page.locator(".dc-card.cand").count(), 3);
      await page.hover('.dc-card.cand:has-text("Database")');
      assert.equal(await marked(), 3, "its slides are marked in the list");

      // dismissed: said in the deck, and undone
      await page.click('.dc-card.cand:has-text("Customer")'); await page.click(".dc-acts >> text=Dismiss");
      await until(() => /^dismissed "label\|oval\|customer"$/m.test(read("deck.exd")), "the deck says it's dismissed");
      await has(".shelf .sub", "2");
      await page.click(".dc-more >> text=Bring back 1");
      await until(() => !read("deck.exd").includes("dismissed"), "and doesn't once it's back");

      // made: each slide draws a copy
      await page.click('.dc-card.cand:has-text("Database")'); await page.click(".dc-acts .primary");
      await page.waitForSelector('.dc-card:not(.cand):has-text("3 copies on 3 slides")');
      assert.match(read("slides/s2.exd"), /^use database db 700,300$/m);
      assert.match(read("slides/s2.exd"), /to=db\.body/);

      // edited by itself, wider: every slide's arrow still stops short of it
      await page.click(".dc-acts .primary"); await has(".orig-banner", "3 copies on 3 slides");
      assert.equal(await marked(), 3, "and they stay marked while you edit it");
      await page.waitForFunction(() => window.__exd.ed.current?.ref === "@component:database");
      await page.evaluate(() => { const a = window.__exd.api; a.updateScene({ elements: a.getSceneElements().map((e) => (e.type === "rectangle" && e.id !== "__page" ? { ...e, x: e.x - 60, width: e.width + 60, version: e.version + 1 } : e)) }); });
      await until(() => /pts=268,0/.test(read("slides/s3.exd")), "the arrow follows the edge it points at");
      await page.click(".orig-banner >> text=Done"); await page.waitForSelector(".dc-page");

      // a copy dragged bigger: it has its own size, the editor says so, and the component can have it
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      await page.waitForSelector(".dc-page", { state: "detached" });
      await page.click('.row:has-text("Slide 1")'); await page.click(".insp-tabs >> text=Components");
      await page.waitForFunction(() => window.__exd.ed.current?.ref === "s1");
      const drag = async () => {
        await page.waitForTimeout(300);
        const b = await page.evaluate(() => { const a = window.__exd.api, s = a.getAppState(), z = s.zoom.value, e = a.getSceneElements().find((x) => x.type === "rectangle" && x.customData?.excalideck?.use?.c === "database"), r = document.querySelector(".canvas").getBoundingClientRect(); return { x: r.left + (e.x + s.scrollX) * z, y: r.top + (e.y + s.scrollY) * z, w: e.width * z, h: e.height * z }; });
        await page.mouse.click(b.x + b.w / 2, b.y + b.h - 6); await page.waitForTimeout(200);
        await page.mouse.move(b.x + b.w + 6, b.y + b.h + 6); await page.mouse.down();
        for (let k = 1; k <= 5; k++) { await page.waitForTimeout(40); await page.mouse.move(b.x + b.w + 6 + k * 8, b.y + b.h + 6 + k * 4); } // as slowly as a hand: Excalidraw drops the selection if it's all in one frame
        await page.waitForTimeout(80); await page.mouse.up();
        await has(".copy-chip", "has its own size now");
      };
      assert.equal(await page.locator(".copy-chip").count(), 0);
      await drag();
      assert.match(read("slides/s1.exd"), /^use database db \S+ [\d.]+x[\d.]+$/m); await has(".selcard", "This copy has its own size");
      await page.click(".overs .lnk"); // Reset
      await until(() => /^use database db \S+$/m.test(read("slides/s1.exd")), "its own size goes");
      await drag(); await page.click(".copy-chip >> text=Change all 3 copies");
      await until(() => /^use database db \S+$/m.test(read("slides/s1.exd")) && !/component database 300x140/.test(read("styles.exd")), "the component has the size now");
      await has(".toast", "2 other copies changed too");
      assert.equal(await page.locator(".copy-chip").count(), 0);

      // four components: the section shows pictures; pointing at one marks its slides
      for (const name of ["One", "Two", "Three"]) {
        await page.click(".shelf .sh-row"); await page.click(".dc-new > button"); await page.fill(".dc-pop input", name); await page.click(".dc-pop .primary");
        await has(".orig-banner", "isn't used"); await page.click(".orig-banner >> text=Done"); await page.waitForSelector(".dc-page");
      }
      assert.equal(await page.locator(".sh-tile").count(), 4);
      await page.hover('.sh-tile[title="database"]'); assert.equal(await marked(), 3);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); }
  });
}
