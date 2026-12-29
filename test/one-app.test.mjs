// The library, the slide editor and Present as one app in a real browser: Edit stays in the tab and on the address the
// library is on, and what the browser keeps about a deck is that deck's. Needs Playwright and a built editor
// (`npm run build:editor`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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

    await page.goto(`${base}/library/`);
    const red = '.card[data-id="talks/red team/talk.deck"]';
    await page.click(`${red} .go`);
    await opened(page);
    assert.equal(page.url(), `${base}/editor/?deck=${encodeURIComponent("talks/red team/talk.deck")}`);
    assert.equal(context.pages().length, 1, "no new tab");

    // a change made just before leaving is saved on the way out
    await move(page, 50);
    await page.click(".deckcell a");
    await page.waitForURL(/\/library\//);
    assert.match(slide("red team"), /150,100/);
    assert.match(slide("blue"), /100,100/);

    // Present, from the editor, plays this deck
    await page.click(`${red} .go`); await opened(page);
    // the menu on its name goes to the other deck, saving first, and says which is which
    await move(page, 30);
    await page.click(".deckname");
    await page.click('.deckmenu [role=menuitem]:has-text("talks/blue")');
    await page.waitForURL(/talks%2Fblue/); await opened(page);
    assert.match(slide("red team"), /180,100/);
    await page.goBack(); await opened(page);
    const [zip] = await Promise.all([page.waitForEvent("download"), page.click(".deckname").then(() => page.click('.deckmenu [role=menuitem]:has-text(".zip")'))]);
    assert.equal(zip.suggestedFilename(), "talk.deck.zip");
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

test("the agenda page sets the background and the footer, one change each, and puts them back", { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-app-")), deck = join(dir, "talk.deck");
  mkdirSync(join(deck, "slides"), { recursive: true });
  const plain = 'excalideck 1\nsize 1600x900\nbackground #ffffff\n\nagenda camera\n  section a "First part"\n\nsection a\n  one\n';
  writeFileSync(join(deck, "deck.exd"), plain); writeFileSync(join(deck, "slides/one.exd"), 'slide "One"\nrect b "Box" 100,100 400x200\n');
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0), browser = await pw.chromium.launch();
  const file = async (want) => { let f; for (let t = 0; t < 100 && (f = readFileSync(join(deck, "deck.exd"), "utf8")) !== want; t++) await new Promise((r) => setTimeout(r, 50)); assert.equal(f, want); };
  const withLines = (...x) => plain.replace("agenda camera\n", `agenda camera\n${x.map((t) => `  ${t}\n`).join("")}`);
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 800 } }); page.setDefaultTimeout(8000);
    await page.goto(`http://127.0.0.1:${l.port}/editor/?deck=${encodeURIComponent("talks/talk.deck")}`);
    await page.click(".row.k-agenda");
    assert.equal(await page.inputValue(".agenda input[type=color]"), "#22303c", "the style's own, to start with");
    await page.fill(".agenda input[type=color]", "#1d3a5f"); await page.dispatchEvent(".agenda input[type=color]", "change");
    await file(withLines("background #1d3a5f"));
    await page.fill(".ag-footer", "  Questions   any time "); await page.keyboard.press("Enter");
    await file(withLines("background #1d3a5f", 'footer "Questions any time"'));
    await page.click(".agenda button:has-text('Reset')");
    await file(withLines('footer "Questions any time"'));
    await page.waitForFunction(() => document.querySelector(".agenda input[type=color]").value === "#22303c");
    await page.fill(".ag-footer", ""); await page.keyboard.press("Enter");
    await file(plain);
  } finally { await browser.close(); l.close?.(); server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); }
});

test("New makes a deck in the folder that's chosen, and opens it in the editor", { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-app-"));
  mkdirSync(join(dir, "one")); mkdirSync(join(dir, "two"));
  const config = { folders: [{ path: join(dir, "one"), name: "one" }], decks: [] };
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config } });
  const l = await listen(server, 0), browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message));
    const opened = () => page.waitForFunction(() => window.__exd?.ed.current?.opened);
    await page.goto(`${l.base}/library/`);
    await page.click("[data-do=new]"); // nothing in the library yet
    assert.equal(await page.locator("#ask select").isVisible(), false, "one folder: nothing to choose");
    await page.fill("#ask input", "First"); await page.keyboard.press("Enter");
    await page.waitForURL(/\/editor\/\?deck=/); await opened();
    assert.deepEqual(readdirSync(join(dir, "one/First.deck")).sort(), ["deck.exd", "slides"]);

    config.folders.push({ path: join(dir, "two"), name: "two" });
    await page.goto(`${l.base}/library/`);
    assert.equal(await page.locator("#import").isVisible(), false);
    await page.click("#new");
    await page.fill("#ask input", "Second"); await page.selectOption("#ask select", "two"); await page.click("#ask [value=yes]");
    await page.waitForURL(/\/editor\/\?deck=two/); await opened();
    assert.ok(existsSync(join(dir, "two/Second.deck/deck.exd")));

    await page.goto(`${l.base}/library/`);
    await page.click("#new"); await page.fill("#ask input", "First"); await page.click("#ask [value=yes]");
    await page.waitForFunction(() => /already a First\.deck/.test(document.querySelector("#note").textContent));

    config.folders.length = 0; config.decks.push({ path: join(dir, "one/First.deck"), name: "first" });
    await page.goto(`${l.base}/library/`); await page.waitForSelector(".card");
    assert.equal(await page.locator("#new").isVisible(), false, "no folder to put one in");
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
    await page.goto(`${l.base}/library/`);
    await page.click(".card .convert");
    await page.click(".convert .btn.primary");
    await page.waitForURL(`${l.base}/editor/?deck=${encodeURIComponent("talks/demo.deck")}`);
    await page.waitForFunction(() => window.__exd?.ed.current?.opened);
    await page.goto(`${l.base}/editor/?deck=nope`);
    await page.waitForSelector("text=that deck isn't in the library");
  } finally { await browser.close(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a picture put on a slide is stored in the deck, and is there after a reload; an SVG becomes a PNG", { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-app-")), deck = join(dir, "talk.deck");
  mkdirSync(join(deck, "slides"), { recursive: true });
  writeFileSync(join(deck, "deck.exd"), "excalideck 1\nsize 1600x900\nbackground #ffffff\n\none\n");
  writeFileSync(join(deck, "slides/one.exd"), 'slide "One"\nrect b "Box" 100,100 400x200\n');
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0);
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage();
    const open = async () => { await page.goto(`${l.base}/editor/?deck=talks/talk.deck`); await page.waitForFunction(() => window.__exd?.ed.current?.opened); };
    const drop = (svg) => page.evaluate(async (isSvg) => {
      const c = document.createElement("canvas"); c.width = c.height = 60; c.getContext("2d").fillRect(0, 0, 60, 60);
      const file = isSvg ? new File(['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18"/></svg>'], "x.svg", { type: "image/svg+xml" })
        : new File([await new Promise((r) => c.toBlob(r))], "x.png", { type: "image/png" });
      const dt = new DataTransfer(); dt.items.add(file);
      const el = document.querySelector(".excalidraw"), r = el.getBoundingClientRect();
      el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.x + 300, clientY: r.y + 300 }));
    }, svg);
    const saved = (n) => page.waitForFunction((want) => { const { session, ed } = window.__exd; return !ed.current.dirty && (session.texts["slides/one.exd"].match(/file=picture-\w+\.png/g) ?? []).length === want; }, n);
    await open();
    await drop(false); await saved(1);
    await drop(true); await saved(2);
    const files = readdirSync(join(deck, "images"));
    assert.equal(files.length, 2);
    for (const f of files) assert.equal(readFileSync(join(deck, "images", f)).toString("latin1", 1, 4), "PNG");
    assert.doesNotMatch(readFileSync(join(deck, "slides/one.exd"), "utf8"), /pending/);
    await open();
    assert.equal(await page.evaluate(() => { const a = window.__exd.api, f = a.getFiles(); return a.getSceneElements().filter((e) => e.type === "image" && f[e.fileId]).length; }), 2);
  } finally { await browser.close(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("the library exports a deck folder as a zip that a browser store imports, by button and by dropping it", { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-app-"));
  mkdirSync(join(dir, "talk.deck/slides"), { recursive: true });
  writeFileSync(join(dir, "talk.deck/deck.exd"), "excalideck 1\nsize 1600x900\nbackground #ffffff\n\none\n");
  writeFileSync(join(dir, "talk.deck/slides/one.exd"), 'slide "One <b>"\nrect b "Box" 100,100 400x200\n');
  const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0), browser = await pw.chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${l.base}/library/`);
    assert.equal(await page.isVisible("#import"), false, "nothing to import into here");
    const pick = async (p, label) => { await p.click(".card .more"); const [d] = await Promise.all([p.waitForEvent("download"), p.click(`#menu button:has-text("${label}")`)]); return d; };
    const zipped = await pick(page, ".zip");
    assert.equal(zipped.suggestedFilename(), "talk.deck.zip");
    const path = join(dir, "talk.deck.zip"); await zipped.saveAs(path);
    assert.equal((await pick(page, ".excalidraw")).suggestedFilename(), "talk.excalidraw");

    const web = await (await hosted(browser)).newPage();
    await web.goto(`${l.base}/library/`);
    await web.setInputFiles("#file", path);
    await web.waitForSelector(".card .go:text-is('talk')"); await web.waitForSelector(".card img");
    await web.evaluate((b) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], "again.zip"));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, readFileSync(path).toString("base64"));
    await web.waitForFunction(() => document.querySelectorAll(".card").length === 2);
    await web.setInputFiles("#file", { name: "x.zip", mimeType: "application/zip", buffer: Buffer.from("no") });
    await web.waitForFunction(() => /isn't a zip/.test(document.querySelector("#note").textContent));
  } finally { await browser.close(); await l.close(); rmSync(dir, { recursive: true, force: true }); }
});

/** A context whose pages keep their decks in the browser, as the hosted pages do. */
async function hosted(browser) {
  const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
  await context.route(/\/(library|editor|player)\/(index\.html)?(\?|$)/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()).replace("<head>", '<head><meta name="excalideck-store" content="browser">') });
  });
  await context.route("**/api/**", (route) => route.abort()); // there's no server to ask
  return context;
}
const makeDeck = (page, name) => page.evaluate(async (n) => {
  const { openStore } = await import("/src/store/index.js");
  return (await openStore()).create({ name: n, files: { "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\none\ntwo\n", "slides/one.exd": 'slide "One"\nrect left "Left" 100,100 300x200\nrect right "Right" 900,100 300x200\n', "slides/two.exd": 'slide "Two"\nrect b "Box" 100,100 400x200\n' } });
}, name);

for (const engine of ["chromium", "firefox", "webkit"]) {
  const missing = skip || !existsSync(pw[engine].executablePath()) ? skip || `needs Playwright's ${engine}` : false;
  test(`decks kept in the browser (${engine}): library, editor and Present, and two tabs merging`, { skip: missing }, async () => {
    const { server } = createServer({ root: ROOT, version: "0.0.0", library: { config: { folders: [], decks: [] } } });
    const l = await listen(server, 0);
    let browser;
    try {
      browser = await pw[engine].launch();
      const context = await hosted(browser), page = await context.newPage(), errors = [];
      context.on("weberror", (e) => errors.push(e.error().message));
      const opened = (p) => p.waitForFunction(() => window.__exd?.ed.current?.opened);
      const nudge = (p, id, x) => p.evaluate(([i, to]) => { const a = window.__exd.api; a.updateScene({ elements: a.getSceneElements().map((e) => (e.id === i ? { ...e, x: e.x + to, version: e.version + 1 } : e)) }); }, [id, x]);
      const text = (p) => p.evaluate(() => window.__exd.session.texts["slides/one.exd"]);
      await page.goto(`${l.base}/library/`);
      const id = await makeDeck(page, "My talk");
      await page.reload();
      await page.waitForSelector(".card img");
      assert.match(await page.textContent(".card .about"), /^2 slides · edited/);
      await page.click('.card .go:text-is("My talk")'); await opened(page);
      const other = await context.newPage();
      await other.goto(`${l.base}/editor/?deck=${id}`); await opened(other);
      // each tab moves a different shape, one after the other: both end up with both
      await nudge(page, "left", 50);
      await page.waitForFunction(() => /150,100/.test(window.__exd.session.texts["slides/one.exd"]));
      await nudge(other, "right", -100);
      for (const p of [page, other]) await p.waitForFunction(() => /150,100/.test(window.__exd.session.texts["slides/one.exd"]) && /800,100/.test(window.__exd.session.texts["slides/one.exd"]));
      assert.equal(await text(page), await text(other));
      await other.close();
      await page.click(".top .btn.primary");
      const player = await (await page.waitForSelector(".present iframe")).contentFrame();
      await player.waitForFunction(() => window.__deck?.count === 2);
      await page.reload(); await opened(page);
      assert.match(await text(page), /150,100/);
      assert.deepEqual(errors, []);
    } finally { await browser?.close(); await l.close(); }
  });
}
