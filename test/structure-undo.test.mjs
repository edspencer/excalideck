// The slide list's actions as the editor does them: work out the new deck, write only the files whose text changes
// (editing.js filesToWrite), and undo by writing the old text back. Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { convert } from "../src/deck/convert.js";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { setPrecision } from "../src/deck/format.js";
import { addSlide, duplicateBlock, deleteRow, renameSlide, renameSection, moveBlock, shiftBlock, addSection, deleteSection, slideFrom } from "../src/deck/structure.js";
import { addStep, deleteStep } from "../src/deck/steps.js";
import { filesToWrite } from "../editor/src/editing.js";
import { outline } from "../editor/src/outline.js";

setPrecision(15);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const strip = (s) => s.replace(/^\n/, "");
// hand-written, with comments and blank lines the printer wouldn't make: they must come back byte for byte
const SMALL = {
  "deck.exd": strip(`
excalideck 1
# a talk about a shop
size 1600x900
background #ffffff

intro
  # the details come first
  detail
    deeper

shop
shop:2 series=b
next series=b
recap
build
`),
  "slides/build.exd": 'slide "Build"\nrect a "A" 100,100 200x100\n\nstep\n+ rect b "B" 400,100 200x100\n\nstep\n+ rect c "C" 700,100 200x100\n',
  "slides/intro.exd": 'slide "Intro"\n# the opening\ntext title "Hello" 64,44 fs=48\n',
  "slides/detail.exd": 'slide "Detail"\ntext title "Detail" 64,44\n',
  "slides/deeper.exd": 'slide "Deeper"\ntext title "Deeper" 64,44\n',
  "slides/shop.exd": 'slide "Shop"\nrect web "Web" 100,100 200x100   \n\nstep\n# then the caption\n+ text cap "Done" 100,700\n',
  "slides/next.exd": 'slide "Next" from=shop:2\n~ web 300,100\n',
  "slides/recap.exd": 'slide "Recap"\ntext title "Recap" 64,44\n',
  "seeds.exd": "shop web=7\nshop:2 web=7 cap=9\nnext web=7\n",
};
const BOARD = printDeck(convert(JSON.parse(readFileSync(join(ROOT, "examples/board/board.excalidraw"), "utf8"))).deck);

/** The editor's session, minus the server: texts on disk, a write that records its undo, and undo. */
function session(files) {
  const s = { texts: { ...files }, undo: [] };
  s.deck = () => parseDeck(s.texts);
  s.apply = (fn) => {
    const d = s.deck(), r = fn(d);
    const w = filesToWrite({ disk: s.texts, baseText: s.texts, basePrint: printDeck(d), outPrint: printDeck(r.deck) });
    s.undo.push(Object.fromEntries(Object.keys(w).map((p) => [p, s.texts[p] ?? null])));
    for (const [p, t] of Object.entries(w)) if (t == null) delete s.texts[p]; else s.texts[p] = t;
    return { r, written: Object.keys(w) };
  };
  s.back = () => { for (const [p, t] of Object.entries(s.undo.pop())) if (t == null) delete s.texts[p]; else s.texts[p] = t; };
  return s;
}

const SMALL_OPS = {
  "add a slide": (d) => addSlide(d, { at: 3, depth: 1, title: "New one" }),
  "duplicate a block": (d) => duplicateBlock(d, 0, 3),
  "duplicate a series": (d) => duplicateBlock(d, 3, 6),
  "delete a slide with slides under it": (d) => deleteRow(d, 0, 1),
  "delete a series slide": (d) => deleteRow(d, 5, 6),
  "rename": (d) => renameSlide(d, "shop", "The shop"),
  "move a block": (d) => moveBlock(d, 0, 3, 7, 0),
  "move one slide under another": (d) => moveBlock(d, 6, 7, 1, 1),
  "indent": (d) => shiftBlock(d, 6, 7, 1),
  "move the last slide first": (d) => moveBlock(d, 7, 8, 0, 0),
  "outdent": (d) => shiftBlock(d, 1, 3, -1),
  "add a step": (d) => addStep(d, "shop", 1),
  "delete a step": (d) => deleteStep(d, "build", 2),
  "copy to a new slide": (d) => slideFrom(d, { at: 8, depth: 0, title: "Mine", elements: d.pictures.get("recap").items, seeds: d.seeds.get("recap") }),
};
const BOARD_OPS = (d) => {
  const sec = d.agenda.sections[0].id, at = d.order.findIndex((e) => e.agenda?.kind === "zoom" && e.depth === 0);
  return {
    "add a section": (x) => addSection(x, { at, title: "Another" }),
    "rename a section": (x) => renameSection(x, sec, "Renamed"),
    "delete a section, keeping its slides": (x) => deleteSection(x, sec, { slides: "keep" }),
    "delete a section and its slides": (x) => deleteSection(x, sec, { slides: "delete" }),
  };
};

test("every action on the slide list, then undo, leaves every file byte-identical", () => {
  assert.throws(() => deleteStep(parseDeck(SMALL), "shop", 2), /starts from this step/, "a step another slide starts from stays");
  for (const [name, op] of Object.entries(SMALL_OPS)) {
    const s = session(SMALL), { written } = s.apply(op);
    assert.ok(written.length, `${name}: wrote something`);
    s.back();
    assert.deepEqual(s.texts, SMALL, name);
  }
  for (const [name, op] of Object.entries(BOARD_OPS(parseDeck(BOARD)))) {
    const s = session(BOARD), { written } = s.apply(op);
    assert.ok(written.length, `${name}: wrote something`);
    s.back();
    assert.deepEqual(s.texts, BOARD, name);
  }
  // two sections: move the first after the second
  const b = parseDeck(BOARD), two = printDeck(addSection(b, { at: b.order.length, title: "Second" }).deck);
  const s2 = session(two), { written } = s2.apply((x) => { const rs = outline(x, null).filter((r) => r.kind === "section"); return moveBlock(x, rs[0].start, rs[0].end, rs[1].end, 0); });
  assert.ok(written.length, "move a section: wrote something");
  assert.deepEqual(outline(s2.deck(), null).filter((r) => r.kind === "section").map((r) => r.title), ["Second", outline(parseDeck(two), null).find((r) => r.kind === "section").title]);
  s2.back();
  assert.deepEqual(s2.texts, two, "move a section");
});

test("an action writes only the files it changes, and keeps their comments", () => {
  const s = session(SMALL), { written } = s.apply(SMALL_OPS["move a block"]);
  assert.deepEqual(written, ["deck.exd"]);
  assert.match(s.texts["deck.exd"], /# a talk about a shop/);
  assert.match(s.texts["deck.exd"], /# the details come first\n {2}detail/, "a comment moves with its line");
  const t = session(SMALL); t.apply(SMALL_OPS["rename"]);
  assert.deepEqual(Object.keys(t.texts).filter((p) => t.texts[p] !== SMALL[p]), ["slides/shop.exd"]);
  assert.match(t.texts["slides/shop.exd"], /rect web "Web" 100,100 200x100 {3}\n\nstep\n# then the caption/, "the rest of the file as it was");
});

test("an agent edits deck.exd while the user moves a slide: done again on theirs, both land, and undo takes back only the move", () => {
  const s = session(SMALL);
  const before = outline(s.deck(), null), recap = before.find((r) => r.title === "Recap"), shop = before.find((r) => r.title === "Shop");
  // the agent got there first: a new slide at the top, and a tag on another line
  s.texts["deck.exd"] = s.texts["deck.exd"].replace("intro\n", "late\nintro\n").replace("    deeper", "    deeper [fade]");
  s.texts["slides/late.exd"] = 'slide "Late"\ntext title "Late" 64,44\n';
  const agent = { ...s.texts };
  // the user's move, worked out again on the files as they are now: rows found by id, not by where they were
  s.apply((d) => { const rs = outline(d, null), from = rs.find((r) => r.id === recap.id), over = rs.find((r) => r.id === shop.id); return moveBlock(d, from.start, from.end, over.start, 0); });
  const order = s.deck().order.map((e) => e.ref);
  assert.deepEqual(order, ["late", "intro", "detail", "deeper", "recap", "shop", "shop:2", "next", "build"]);
  assert.match(s.texts["deck.exd"], /deeper \[fade\]/);
  s.back();
  assert.deepEqual(s.texts, agent);
});

test("a series shows as one row whose strip is its slides, without changing the deck", () => {
  const d = parseDeck(SMALL), rows = outline(d, null).filter((r) => r.kind === "slide");
  const shop = rows.find((r) => r.title === "Shop");
  assert.deepEqual(shop.strip.map((m) => m.ref), ["shop", "shop:2", "next"]);
  assert.equal(shop.steps, 3);
  assert.deepEqual(printDeck(d), printDeck(parseDeck(SMALL)));
});
