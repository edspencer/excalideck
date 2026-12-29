// `excalideck render` and `excalideck record`: the two commands that drive a real browser, so the only two that
// need Playwright. Everything else in excalideck runs on Node alone.
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { EXIT } from "../src/contract/exit-codes.js";
import { createServer, listen } from "./server.mjs";
import { readDeckData } from "./deck-source.mjs";
import { ROOT, VERSION } from "./paths.mjs";

/** Playwright from the project, from excalideck's own folder, or from a global install. */
export async function playwright(out) {
  const tries = [process.cwd(), ROOT];
  try {
    const g = await new Promise((r) => execFile("npm", ["root", "-g"], (e, o) => r(e ? "" : o.trim())));
    if (g) tries.push(join(g, "x"), join(g, "@playwright", "mcp", "x"));
  } catch { /* no npm on PATH; the local tries may still work */ }
  for (const from of tries) {
    for (const name of ["playwright", "playwright-core"]) {
      try { const m = await import(pathToFileURL(createRequire(join(from, "x.js")).resolve(name)).href); return m.default ?? m; }
      catch { /* keep looking */ }
    }
  }
  out.error("this command needs Playwright: npm install -D playwright && npx playwright install chromium");
  out.warn("  Without it: `excalideck serve <deck>` and open <url>/player/?file=/deck.excalidraw&static&frame=N for slide N.");
  return null;
}

const serveFor = (deckFile, outDir) =>
  listen(createServer({ root: ROOT, version: VERSION, deckFile, outDir }).server, 0);

async function gotoFrame(page, base, n) {
  await page.goto(`${base}/player/?file=/deck.excalidraw&static&frame=${n}`);
  const count = await page.evaluate(() => window.__deck.ready);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  return count;
}

/** A PNG per slide, plus sheet.png with all of them. */
export async function runRender(o, out) {
  const pw = await playwright(out);
  if (!pw) return EXIT.FAILED;
  mkdirSync(o.out, { recursive: true });
  const srv = await serveFor(o.deckFile, o.out);
  const browser = await pw.chromium.launch();
  try {
    const data = readDeckData(o.deckFile);
    const frames = data.elements.filter((e) => e.type === "frame" && !e.isDeleted);
    const W = Math.round(frames[0]?.width ?? 1600), H = Math.round(frames[0]?.height ?? 900);
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: o.scale });
    const count = await gotoFrame(page, srv.base, o.frame ?? 1);
    if (o.frame && (o.frame < 1 || o.frame > count)) return out.error(`there is no slide ${o.frame}: the deck has ${count}`);
    const list = o.frame ? [o.frame] : Array.from({ length: count }, (_, i) => i + 1);
    const names = [];
    for (const n of list) {
      if (!(n === 1 && !o.frame)) await gotoFrame(page, srv.base, n);
      const name = `${String(n).padStart(2, "0")}.png`;
      await page.screenshot({ path: join(o.out, name) });
      names.push(name);
      out.say(`  ${join(relative(process.cwd(), o.out), name)}`);
    }
    if (names.length > 1) { // contact sheet: every slide on one image, to look at in one go
      const cols = names.length <= 4 ? 2 : 3, tw = 800, th = Math.round((tw * H) / W);
      await page.setViewportSize({ width: cols * (tw + 16) + 16, height: Math.ceil(names.length / cols) * (th + 44) + 16 });
      await page.setContent(`<body style="margin:0;padding:8px;background:#f1f3f5;font:16px system-ui;display:flex;flex-wrap:wrap">${names.map((nm, i) =>
        `<figure style="margin:8px;width:${tw}px"><img src="${srv.base}/out/${nm}" style="width:${tw}px;height:${th}px;display:block;background:#fff;box-shadow:0 1px 4px #0002"><figcaption style="padding-top:4px;color:#495057">${i + 1}</figcaption></figure>`).join("")}</body>`);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: join(o.out, "sheet.png"), fullPage: true });
      out.say(`  ${join(relative(process.cwd(), o.out), "sheet.png")}  ← all slides on one image`);
    }
    return EXIT.OK;
  } finally {
    await browser.close();
    await srv.close();
  }
}

/** A video of the deck playing through, one keypress per slide. */
export async function runRecord(o, out) {
  const pw = await playwright(out);
  if (!pw) return EXIT.FAILED;
  const height = Math.round((o.width * 9) / 16);
  const srv = await serveFor(o.deckFile);
  const browser = await pw.chromium.launch();
  const dir = join(dirname(o.out), ".excalideck-rec");
  try {
    const ctx = await browser.newContext({ viewport: { width: o.width, height }, recordVideo: { dir, size: { width: o.width, height } } });
    const page = await ctx.newPage();
    const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5);
    await page.goto(`${srv.base}/player/?file=/deck.excalidraw&nohud`); // recordings are for sharing: no slide counter
    const count = await page.evaluate(() => window.__deck.ready);
    const settle = async () => {
      await page.waitForFunction(() => !window.__deck.busy, null, { timeout: 30000 });
      await page.waitForTimeout(o.hold);
    };
    out.say(`  ${at()}s  slide 1/${count}`);
    await settle();
    // the talk as presented: → until it stops moving (an agenda's "where we are" slides, which only A reaches, and
    // sections skipped when presenting aren't in it)
    for (let i = 1; i < count; i++) {
      const was = await page.evaluate(() => window.__deck.idx);
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(100);
      const now = await page.evaluate(() => window.__deck.idx);
      if (now === was) break;
      out.say(`  ${at()}s  slide ${now + 1}/${count}`);
      await settle();
    }
    const video = page.video();
    await ctx.close();
    await video.saveAs(o.out);
    await video.delete();
    out.say(`  ${at()}s  end`);
    out.say(`wrote ${relative(process.cwd(), o.out)}  (times are approximate; to convert: ffmpeg -i ${basename(o.out)} -c:v libx264 -pix_fmt yuv420p ${basename(o.out, ".webm")}.mp4)`);
    return EXIT.OK;
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await browser.close();
    await srv.close();
  }
}
