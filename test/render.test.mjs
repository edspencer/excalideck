// `excalideck render`: a PNG per slide and the contact sheet. Needs Playwright; skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deck } from "../lib/excalideck.mjs";
import { playwright, runRender } from "../cli/media.mjs";

const quiet = { error(m) { throw new Error(m); }, warn() {}, info() {}, say() {} };
const pw = await playwright({ ...quiet, error() {} });

test("render: a slide drawn by hand, whose size isn't whole pixels", { skip: !pw && "needs Playwright" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "excalideck-render-"));
  try {
    const d = new Deck();
    for (const n of ["One", "Two"]) d.frame(n).box(n, { x: 600, y: 400, w: 400, h: 100 });
    const deckFile = d.save(join(dir, "deck.excalidraw")), doc = JSON.parse(readFileSync(deckFile, "utf8"));
    for (const e of doc.elements) if (e.type === "frame") { e.width = 1533.369; e.height = 862.52; }
    writeFileSync(deckFile, JSON.stringify(doc));
    assert.equal(await runRender({ deckFile, out: join(dir, "out"), scale: 1 }, quiet), 0);
    assert.deepEqual(readdirSync(join(dir, "out")).sort(), ["01.png", "02.png", "sheet.png"]);
    const png = readFileSync(join(dir, "out/01.png"));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1533, 863]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
