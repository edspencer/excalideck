// excalideck CLI. No dependencies; `render` and `record` use Playwright if it is installed.
import http from "node:http";
import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync, watch, rmSync } from "node:fs";
import { resolve, dirname, basename, extname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn, execFile } from "node:child_process";
import { createRequire } from "node:module";
import { check, formatReport } from "../src/check.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

const HELP = `excalideck ${VERSION} — present Excalidraw files as morphing slide decks

  excalideck new <name>              start a talk: writes <name>.mjs (a builder script) and builds it
  excalideck build <talk.mjs>        run the script (it may \`import { Deck } from "excalideck"\`), then check the result
  excalideck dev <talk.mjs|.excalidraw>   rebuild + check on every save, and serve with live reload
  excalideck check <file.excalidraw> [--json] [--verbose]
                                     layout problems per slide + what each transition will do
  excalideck serve <file.excalidraw> [--port N] [--open]
                                     present it in the browser (reloads when the file changes)
  excalideck render <file.excalidraw> [--out dir] [--frame N] [--scale 1]
                                     PNG of every slide + sheet.png (all slides on one image). Needs Playwright
  excalideck record <file.excalidraw> [--out talk.webm] [--width 1280]
                                     video of the whole deck playing through. Needs Playwright

  Player keys: → next · ← back · O overview · R replay · T/A try other transitions/appear styles · ? help
  Docs: https://github.com/edspencer/excalideck`;

const args = process.argv.slice(2);
const cmd = args.shift();
const flag = (name, def) => { const i = args.indexOf(`--${name}`); if (i < 0) return def; const v = args[i + 1]; args.splice(i, v && !v.startsWith("--") ? 2 : 1); return v && !v.startsWith("--") ? v : true; };


// ── commands ──────────────────────────────────────────────────────────────────

async function cmdCheck() {
  const json = flag("json", false), verbose = flag("verbose", false);
  const file = need(args[0], "check <file.excalidraw>");
  const r = check(JSON.parse(readFileSync(file, "utf8")));
  console.log(json ? JSON.stringify(r, null, 2) : formatReport(r, { verbose }));
  process.exit(r.errors ? 1 : 0);
}

async function cmdServe() {
  const port = +flag("port", 5190), open = flag("open", false);
  const file = need(args[0], "serve <file.excalidraw>");
  const { url } = await startServer(resolve(file), port);
  const full = `${url}&watch`;
  console.log(`presenting ${relative(process.cwd(), resolve(file))}\n  ${full}\n(reloads when the file changes · Ctrl+C to stop)`);
  if (open) openBrowser(full);
}

async function cmdBuild() {
  const script = resolve(need(args[0], "build <talk.mjs>"));
  if (!(await runNode(script))) process.exit(1);
  const deckFile = script.replace(/\.(mjs|js)$/, ".excalidraw");
  if (!existsSync(deckFile)) { console.log(`(no ${basename(deckFile)} written — does the script call deck.save()?)`); return; }
  const r = check(JSON.parse(readFileSync(deckFile, "utf8")));
  console.log(formatReport(r));
  process.exit(r.errors ? 1 : 0);
}

async function cmdNew() {
  const name = need(args[0], "new <name>").replace(/\.(mjs|js|excalidraw)$/, "");
  const script = resolve(`${name}.mjs`);
  if (existsSync(script)) die(`${script} already exists`);
  writeFileSync(script, TEMPLATE.replace(/__NAME__/g, basename(name)));
  await runNode(script);
  console.log(`\nwrote ${relative(process.cwd(), script)} and ${basename(name)}.excalidraw\nedit it, then: excalideck build ${relative(process.cwd(), script)}   (or: excalideck dev ${relative(process.cwd(), script)})`);
}

async function cmdDev() {
  const input = resolve(need(args[0], "dev <talk.mjs|file.excalidraw>"));
  const port = +flag("port", 5190), open = flag("open", false);
  const isScript = /\.(mjs|js)$/.test(input);
  const deckFile = isScript ? input.replace(/\.(mjs|js)$/, ".excalidraw") : input;
  const rebuild = async () => {
    if (isScript) { const ok = await runNode(input); if (!ok) return; }
    if (existsSync(deckFile)) { const r = check(JSON.parse(readFileSync(deckFile, "utf8"))); console.log(formatReport(r)); }
  };
  await rebuild();
  const { url } = await startServer(deckFile, port);
  console.log(`\npresenting ${url}&watch\nwatching ${relative(process.cwd(), input)} — save to rebuild`);
  if (open) openBrowser(`${url}&watch`);
  let t; watch(input, () => { clearTimeout(t); t = setTimeout(() => { console.log(`\n── ${new Date().toLocaleTimeString()} rebuild`); rebuild(); }, 150); });
}

async function cmdRender() {
  const file = resolve(need(args[0], "render <file.excalidraw>"));
  const out = resolve(flag("out", file.replace(/\.excalidraw$/, "") + "-slides"));
  const only = flag("frame", null), scale = +flag("scale", 1);
  const pw = await playwright();
  mkdirSync(out, { recursive: true });
  const srv = await startServer(file, 0, out);
  const browser = await pw.chromium.launch();
  const data = JSON.parse(readFileSync(file, "utf8"));
  const frames = data.elements.filter((e) => e.type === "frame" && !e.isDeleted);
  const W = frames[0]?.width ?? 1600, H = frames[0]?.height ?? 900;
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
  const count = await gotoFrame(page, srv.url, 1);
  const list = only ? [+only] : Array.from({ length: count }, (_, i) => i + 1);
  const names = [];
  for (const n of list) {
    if (n !== 1 || only) await gotoFrame(page, srv.url, n);
    const name = `${String(n).padStart(2, "0")}.png`;
    await page.screenshot({ path: join(out, name) });
    names.push(name);
    console.log(`  ${join(relative(process.cwd(), out), name)}`);
  }
  if (!only && names.length > 1) { // contact sheet: every slide on one image
    const cols = names.length <= 4 ? 2 : 3, tw = 800, th = Math.round((tw * H) / W);
    await page.setViewportSize({ width: cols * (tw + 16) + 16, height: Math.ceil(names.length / cols) * (th + 44) + 16 });
    await page.setContent(`<body style="margin:0;padding:8px;background:#f1f3f5;font:16px system-ui;display:flex;flex-wrap:wrap">${names.map((nm, i) =>
      `<figure style="margin:8px;width:${tw}px"><img src="${srv.base}/out/${nm}" style="width:${tw}px;height:${th}px;display:block;background:#fff;box-shadow:0 1px 4px #0002"><figcaption style="padding-top:4px;color:#495057">${i + 1}</figcaption></figure>`).join("")}</body>`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: join(out, "sheet.png"), fullPage: true });
    console.log(`  ${join(relative(process.cwd(), out), "sheet.png")}  ← all slides on one image`);
  }
  await browser.close(); srv.close();
}

async function cmdRecord() {
  const file = resolve(need(args[0], "record <file.excalidraw>"));
  const out = resolve(flag("out", file.replace(/\.excalidraw$/, ".webm")));
  const width = +flag("width", 1280), height = Math.round((width * 9) / 16), hold = +flag("hold", 1200);
  const pw = await playwright();
  const srv = await startServer(file, 0);
  const browser = await pw.chromium.launch();
  const dir = join(dirname(out), ".excalideck-rec");
  const ctx = await browser.newContext({ viewport: { width, height }, recordVideo: { dir, size: { width, height } } });
  const page = await ctx.newPage();
  const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5);
  await page.goto(srv.url);
  const count = await page.evaluate(() => window.__deck.ready);
  const settle = async () => { await page.waitForFunction(() => !window.__deck.busy, null, { timeout: 30000 }); await page.waitForTimeout(hold); };
  console.log(`  ${at()}s  slide 1/${count}`);
  await settle();
  for (let i = 1; i < count; i++) { console.log(`  ${at()}s  slide ${i + 1}/${count}`); await page.keyboard.press("ArrowRight"); await page.waitForTimeout(100); await settle(); }
  const video = page.video(); await ctx.close(); await video.saveAs(out); await video.delete();
  rmSync(dir, { recursive: true, force: true });
  await browser.close(); srv.close();
  console.log(`  ${at()}s  end\nwrote ${relative(process.cwd(), out)}  (times are approximate; to convert: ffmpeg -i ${basename(out)} -c:v libx264 -pix_fmt yuv420p ${basename(out, ".webm")}.mp4)`);
}

// ── helpers ───────────────────────────────────────────────────────────────────

function need(v, usage) { if (!v) die(`usage: excalideck ${usage}`); return v; }
function die(msg) { console.error(msg); process.exit(1); }

function runNode(script) {
  return new Promise((res) => {
    const p = spawn(process.execPath, ["--import", pathToFileURL(join(ROOT, "cli", "register.mjs")).href, script], { stdio: "inherit", cwd: dirname(script) });
    p.on("exit", (code) => res(code === 0));
  });
}

async function gotoFrame(page, url, n) {
  await page.goto(`${url}&static&frame=${n}`);
  const count = await page.evaluate(() => window.__deck.ready);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  return count;
}

async function playwright() {
  const tries = [process.cwd(), ROOT];
  try { // also accept a global install (npm i -g playwright, or the one bundled with @playwright/mcp)
    const g = (await new Promise((r) => execFile("npm", ["root", "-g"], (e, out) => r(e ? "" : out.trim()))));
    if (g) tries.push(join(g, "x"), join(g, "@playwright", "mcp", "x"));
  } catch {}
  for (const from of tries) for (const name of ["playwright", "playwright-core"]) {
    try { const m = await import(pathToFileURL(createRequire(join(from, "x.js")).resolve(name)).href); return m.default ?? m; } catch {}
  }
  die(`This command needs Playwright:\n  npm install -D playwright && npx playwright install chromium\n` +
    `Or use any browser tool: run \`excalideck serve <file>\` and open <url>&static&frame=N to see slide N.`);
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".excalidraw": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".gif": "image/gif", ".webm": "video/webm" };

/** Serves the player from this package and the deck file at /deck.excalidraw. */
function startServer(deckFile, port, outDir) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    let p = decodeURIComponent(u.pathname);
    let fsPath;
    if (p === "/" ) { res.writeHead(302, { location: "/player/?file=/deck.excalidraw" }); return res.end(); }
    if (p === "/deck.excalidraw") fsPath = deckFile;
    else if (outDir && p.startsWith("/out/")) fsPath = join(outDir, basename(p));
    else if (p.startsWith("/media/") && deckFile) fsPath = join(dirname(deckFile), p.slice(7)); // images next to the deck
    else fsPath = join(ROOT, p);
    if (!fsPath.startsWith(ROOT) && fsPath !== deckFile && !(outDir && fsPath.startsWith(outDir)) && !fsPath.startsWith(dirname(deckFile))) { res.writeHead(403); return res.end(); }
    if (existsSync(fsPath) && statSync(fsPath).isDirectory()) fsPath = join(fsPath, "index.html");
    if (!existsSync(fsPath)) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "content-type": MIME[extname(fsPath)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(readFileSync(fsPath));
  });
  return new Promise((res, rej) => {
    const tryListen = (pt) => {
      server.once("error", (e) => { if (e.code === "EADDRINUSE" && pt) tryListen(pt + 1); else rej(e); });
      server.listen(pt, "127.0.0.1", () => {
        const base = `http://127.0.0.1:${server.address().port}`;
        res({ base, url: `${base}/player/?file=/deck.excalidraw`, close: () => server.close() });
      });
    };
    tryListen(port);
  });
}

function openBrowser(url) {
  const c = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  execFile(c, [url], () => {});
}

const TEMPLATE = `// __NAME__ — an excalideck talk.  Build: excalideck build __NAME__.mjs   Present: excalideck serve __NAME__.excalidraw
// Every frame is a slide. A shape with the same label on the next slide morphs into it.
import { Deck } from "excalideck";

const deck = new Deck();

{
  const f = deck.frame("Title", { appear: "rise" });
  f.text("__NAME__", { x: 800, y: 330, size: 96, align: "center" });
  f.text("subtitle goes here", { x: 800, y: 470, size: 36, align: "center", color: "#495057" });
}

{
  const f = deck.frame("Overview", { transition: "morph", appear: "draw" });
  f.title("Overview");
  const user = f.box("User", { x: 140, y: 400, shape: "ellipse", color: "orange" });
  const app = f.box("Our System", { x: 640, y: 380, w: 320, h: 140, size: 32 });
  const ext = f.box("Payment Provider", { x: 1200, y: 400, color: "gray" });
  f.arrow(user, app, { label: "uses" });
  f.arrow(app, ext);
}

{
  const f = deck.frame("Inside", { transition: "zoom", appear: "pop" });
  f.title("Inside");
  const user = f.box("User", { x: 40, y: 400, shape: "ellipse", color: "orange" });
  const region = { x: 300, y: 160, w: 860, h: 600 };
  f.region("Our System", region);                       // same label as the box → it grows into this
  const web = f.box("Web Frontend", { x: 360, y: 410 });
  const api = f.box("API", { x: 640, y: 410, color: "green" });
  const db = f.box("Database", { x: 640, y: 590, shape: "ellipse", color: "violet" });
  const ext = f.box("Payment Provider", { x: 1260, y: 410, color: "gray" });
  f.arrow(user, web); f.arrow(web, api); f.arrow(api, db); f.arrow(api, ext);
}

deck.save(new URL("./__NAME__.excalidraw", import.meta.url).pathname);
`;

// ── dispatch (last, so every constant above is initialised) ──────────────────
const commands = { new: cmdNew, build: cmdBuild, dev: cmdDev, check: cmdCheck, serve: cmdServe, render: cmdRender, record: cmdRecord };
if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") { console.log(HELP); process.exit(0); }
if (cmd === "--version" || cmd === "-v") { console.log(VERSION); process.exit(0); }
if (!commands[cmd]) { console.error(`unknown command "${cmd}"\n\n${HELP}`); process.exit(1); }
await commands[cmd]();
