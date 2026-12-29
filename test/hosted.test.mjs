// The hosted version as it's built and served: static files with the headers in _headers, and nothing else behind them.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { playwright } from "../cli/media.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const built = existsSync(join(ROOT, "editor/dist/index.html")) ? false : "needs `npm run build:editor`";
const pw = await playwright({ error() {}, warn() {}, info() {} });
const build = (dir, env = {}) => execFileSync(process.execPath, [join(ROOT, "scripts/build-hosted.mjs"), dir], { env: { ...process.env, EXCALIDECK_URL: "", ...env }, stdio: "pipe" });
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".excalidraw": "application/json" };

let dir, server, base;
before(async () => {
  if (built) return;
  dir = mkdtempSync(join(tmpdir(), "exd-hosted-"));
  build(dir);
  const headers = Object.fromEntries([...readFileSync(join(dir, "_headers"), "utf8").split("\n\n")[0].matchAll(/^ {2}([\w-]+): (.*)$/gm)].map((m) => [m[1], m[2]]));
  server = http.createServer((req, res) => {
    let f = join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
    if (req.method !== "GET" || !existsSync(f)) { res.writeHead(404, headers); return res.end(); }
    res.writeHead(200, { ...headers, "content-type": TYPES[extname(f)] ?? "application/octet-stream" }); res.end(readFileSync(f));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); server?.closeAllConnections(); if (dir) rmSync(dir, { recursive: true, force: true }); });

test("the build: every page uses the browser's store, no page or script needs Node, and the address is a setting", { skip: built }, () => {
  for (const p of ["library", "editor", "player"]) assert.match(readFileSync(join(dir, p, "index.html"), "utf8"), /<meta name="excalideck-store" content="browser">/);
  const files = readdirSync(dir, { recursive: true }).map(String);
  for (const f of files.filter((x) => x.startsWith("src") && x.endsWith(".js"))) assert.doesNotMatch(readFileSync(join(dir, f), "utf8"), /from "node:/, f);
  for (const f of files.filter((x) => x.endsWith(".js"))) assert.ok(!readFileSync(join(dir, f), "utf8").includes("esm.sh"), `${f} asks another server for fonts`);
  for (const f of files.filter((x) => x.endsWith(".html"))) assert.doesNotMatch(readFileSync(join(dir, f), "utf8"), /canonical|https?:\/\/(?!www\.w3\.org)/, `${f} names no address`);
  const other = mkdtempSync(join(tmpdir(), "exd-hosted-"));
  try {
    build(other, { EXCALIDECK_URL: "https://decks.example/" });
    assert.match(readFileSync(join(other, "library/index.html"), "utf8"), /<link rel="canonical" href="https:\/\/decks\.example\/library\/">/);
    assert.throws(() => build(other, { EXCALIDECK_URL: 'https://x"><script>' }));
  } finally { rmSync(other, { recursive: true, force: true }); }
});

for (const engine of ["chromium", "firefox", "webkit"]) {
  const skip = built || (!pw ? "needs Playwright" : !existsSync(pw[engine].executablePath()) ? `needs Playwright's ${engine}` : false);
  test(`the hosted app (${engine}): make a deck, draw, present, rename, export, delete, import`, { skip }, async () => {
    const browser = await pw[engine].launch();
    try {
      const context = await browser.newContext({ viewport: { width: 1300, height: 800 } }), page = await context.newPage(), wrong = [];
      page.setDefaultTimeout(8000);
      // Excalidraw's font cutter, which the policy stops on purpose, and its worker, which can't start: it copes. As each
      // engine words it: Chromium and WebKit, then Firefox.
      const known = /^Skipped glyph subsetting|^Can't find variable: document$|^"ReferenceError: document is not defined"|blocked a JavaScript eval .*subset-shared\.chunk/;
      context.on("weberror", (e) => { if (!known.test(e.error().message)) wrong.push(e.error().message); });
      context.on("console", (m) => { if (/Content.Security.Policy|Refused to/i.test(m.text()) && !known.test(m.text())) wrong.push(m.text()); });
      context.on("request", (r) => { if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) wrong.push(`asked for ${r.url()}`); });
      const opened = () => page.waitForFunction(() => window.__exd?.ed.current?.opened);
      const menu = async (label) => { await page.click(".card .more"); await page.click(`#menu button:has-text("${label}")`); };

      await page.goto(`${base}/library/`);
      await page.click("[data-do=new]");
      await page.fill("#ask input", "First <i>talk</i>");
      await page.click("#ask [value=yes]");
      await page.waitForURL(/\/editor\/\?deck=/);
      await opened();
      await page.evaluate(() => { const a = window.__exd.api, p = a.getSceneElements()[0]; a.updateScene({ elements: [p, { ...p, id: "mine", locked: false, x: 200, y: 200, width: 300, height: 150, backgroundColor: "#a5d8ff", index: "a1", version: 2 }] }); });
      await page.waitForFunction(() => Object.values(window.__exd.session.texts).some((t) => /200,200 300x150/.test(t)));
      await page.click(".top .btn.primary");
      const player = await (await page.waitForSelector(".present iframe")).contentFrame();
      await player.waitForFunction(() => window.__deck?.count === 1);
      await page.click(".present-hint", { force: true }).catch(() => {});
      // a second tab playing the same deck follows what this one saves
      const tab = await context.newPage();
      await tab.goto(`${base}/player/${new URL(page.url()).search}`);
      await tab.waitForFunction(() => window.__deck?.count === 1);
      await page.evaluate(async () => {
        const s = window.__exd.session, p = "slides/second.exd";
        await s.write({ [p]: 'slide "Second"\n', "deck.exd": `${s.texts["deck.exd"].trimEnd()}\nsecond\n` });
      });
      await tab.waitForFunction(() => window.__deck.count === 2);
      await tab.close();
      await page.goto(`${base}/library/`);
      await page.waitForSelector(".card img");
      assert.equal(await page.textContent(".card .go"), "First <i>talk</i>");
      assert.match(await page.textContent(".card .about"), /^2 slides · /);
      assert.match(await page.textContent(".card .backup"), /Not exported yet/);

      await menu("Rename");
      await page.fill("#ask input", "Second"); await page.keyboard.press("Enter");
      await page.waitForSelector('.card .go:text-is("Second")');
      await page.click(".card .more");
      const [d] = await Promise.all([page.waitForEvent("download"), page.click('#menu button:has-text(".zip")')]);
      assert.equal(d.suggestedFilename(), "Second.deck.zip");
      const zip = readFileSync(await d.path());
      await page.waitForFunction(() => /Exported just now$/.test(document.querySelector(".card .backup").textContent));

      await menu("Delete");
      assert.match(await page.textContent("#ask p"), /You exported it just now/);
      await page.click("#ask [value=no]");
      assert.equal(await page.locator(".card").count(), 1, "Cancel keeps it");
      await menu("Delete"); await page.click("#ask [value=yes]");
      await page.waitForSelector("[data-do=example]");
      await page.setInputFiles("#file", { name: d.suggestedFilename(), mimeType: "application/zip", buffer: zip });
      await page.waitForSelector('.card .go:text-is("Second")'); await page.waitForSelector(".card img");

      await page.goto(`${base}/library/`);
      await page.evaluate(async () => { const s = await (await import("/src/store/index.js")).openStore(); for (const d of (await s.list()).groups[0].decks) await s.remove(d.id); });
      await page.reload();
      await page.click("[data-do=example]");
      // the editor's reminder, once there's a lot that's only here
      await page.waitForURL(/\/editor\/\?deck=/); await opened();
      assert.equal(await page.locator("text=only in this browser").count(), 0);
      await page.evaluate(() => { window.__exd.session.unexported = 100; });
      await page.click(".top button[aria-pressed]"); // anything that draws the page again
      const [copy] = await Promise.all([page.waitForEvent("download"), page.click("text=Export a copy")]);
      assert.equal(copy.suggestedFilename(), "Example.deck.zip");
      await page.waitForFunction(() => !document.body.innerText.includes("only in this browser"));
      // the preview of a new component is drawn by Excalidraw's exporter, which has to do without eval and wasm
      await page.click(".top button[aria-pressed]");
      await page.click(".insp-tabs >> text=Components"); 
      await page.evaluate(() => { const a = window.__exd.api; a.updateScene({ appState: { selectedElementIds: Object.fromEntries(a.getSceneElements().filter((e) => !e.locked).map((e) => [e.id, true])) } }); });
      await page.click(".makebox .btn");
      await page.waitForFunction(() => [...document.querySelectorAll(".mk-pv img")].some((i) => i.src.startsWith("data:image/svg+xml") && i.naturalWidth > 0));
      assert.deepEqual(wrong, []);
    } finally { await browser.close(); }
  });
}
