// Changing the talk's structure: slides and sections in deck.exd, and the slide files. Neutral decks only: the bundled
// board example, and small decks written here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { convert } from "../src/deck/convert.js";
import { compileDeck } from "../src/deck/compile.js";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { setPrecision } from "../src/deck/format.js";
import { addSlide, duplicateBlock, deleteRow, renameSlide, renameSection, moveBlock, shiftBlock, depthRange, addSection, deleteSection, blockEnd, slideFrom } from "../src/deck/structure.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
setPrecision(15);
const boardFiles = printDeck(convert(JSON.parse(readFileSync(join(ROOT, "examples/board/board.excalidraw"), "utf8"))).deck);
const board = () => parseDeck(boardFiles);
const files = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/^\n/, "")]));
const SMALL = files({
  "deck.exd": `
excalideck 1
size 1600x900
background #ffffff

intro
  detail
    deeper
shop
shop:2 series=b
next series=b
recap
`,
  "slides/intro.exd": 'slide "Intro"\ntext title "Hello" 64,44 fs=48\n',
  "slides/detail.exd": 'slide "Detail"\ntext title "Detail" 64,44\n',
  "slides/deeper.exd": 'slide "Deeper"\ntext title "Deeper" 64,44\n',
  "slides/shop.exd": 'slide "Shop"\nrect web "Web" 100,100 200x100\n\nstep\n+ text cap "Done" 100,700\n',
  "slides/next.exd": 'slide "Next" from=shop:2\n~ web 300,100\n',
  "slides/recap.exd": 'slide "Recap"\ntext title "Recap" 64,44\n',
  "seeds.exd": "shop web=7\nshop:2 web=7 cap=9\nnext web=7\n",
});
const small = () => parseDeck(SMALL);
const refs = (d) => d.order.map((e) => "  ".repeat(e.depth) + (e.ref ?? `${e.agenda.kind} ${e.agenda.section ?? ""}`.trim()));
/** Lines that differ between two printings. */
function changed(a, b) {
  const pa = printDeck(a), pb = printDeck(b), out = [];
  for (const k of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    const la = (pa[k] ?? "").split("\n"), lb = (pb[k] ?? "").split("\n");
    const A = new Set(la), B = new Set(lb);
    for (const l of lb) if (!A.has(l)) out.push(`${k} + ${l}`);
    for (const l of la) if (!B.has(l)) out.push(`${k} - ${l}`);
  }
  return out;
}

test("a block is a row and what's nested under it", () => {
  const d = small();
  assert.equal(blockEnd(d.order, 0), 3);
  assert.equal(blockEnd(d.order, 1), 3);
  assert.equal(blockEnd(d.order, 3, 6), 6);
});

test("adding a slide writes one manifest line and a small file", () => {
  const d0 = small(), { deck, slug } = addSlide(d0, { at: 3, depth: 0, title: "A new one" });
  assert.equal(slug, "a-new-one");
  assert.deepEqual(changed(d0, deck), ["deck.exd + a-new-one", 'slides/a-new-one.exd + slide "A new one"', 'slides/a-new-one.exd + text title "A new one" 64,44 fs=48']);
  assert.ok(compileDeck(deck).some((s) => s.key === "a-new-one"));
  assert.equal(d0.pictures.has("a-new-one"), false, "the old deck is untouched");
});

test("duplicating copies the slides, keeps their steps, from= and series linked inside the copy, and their seeds", () => {
  const d0 = small(), { deck, refs: made } = duplicateBlock(d0, 3, 6);
  assert.deepEqual(made, ["shop-copy", "shop-copy:2", "next-copy"]);
  assert.equal(deck.pictures.get("next-copy").from, "shop-copy:2");
  assert.deepEqual(deck.order.slice(6, 9).map((e) => e.series), [null, "b-copy", "b-copy"]);
  assert.equal(deck.seeds.get("shop-copy:2").get("cap"), 9);
  const look = (d, k) => JSON.stringify(compileDeck(d).find((s) => s.key === k).elements.map(({ inherited, ...e }) => e));
  assert.equal(look(deck, "next-copy"), look(d0, "next"));
});

test("deleting a row: what was under it moves up, the file goes, and a slide others start from stays", () => {
  const d0 = small();
  const { deck, gone } = deleteRow(d0, 0, 1);
  assert.deepEqual(refs(deck).slice(0, 2), ["detail", "  deeper"]);
  assert.deepEqual(gone, ["intro"]);
  assert.equal(printDeck(deck)["slides/intro.exd"], undefined);
  assert.throws(() => deleteRow(d0, 3, 5), /Next.*starts from this slide/);
  // a series member that's its own file
  const r2 = deleteRow(d0, 5, 6);
  assert.equal(r2.deck.pictures.has("next"), false);
  assert.equal(r2.deck.seeds.has("next"), false);
});

test("renaming changes the title line only; links stay", () => {
  const d0 = small(), deck = renameSlide(d0, "shop", "The shop").deck;
  assert.deepEqual(changed(d0, deck), ['slides/shop.exd + slide "The shop"', 'slides/shop.exd - slide "Shop"']);
  assert.equal(deck.pictures.get("next").from, "shop:2");
});

test("moving a block moves its lines and nothing else; depth follows where it lands", () => {
  const d0 = small();
  const { deck } = moveBlock(d0, 0, 3, 7, 0); // intro (with detail, deeper) to the end
  assert.deepEqual(refs(deck), ["shop", "shop:2", "next", "recap", "intro", "  detail", "    deeper"]);
  const { deck: d2 } = moveBlock(d0, 6, 7, 1, 1); // recap under intro
  assert.deepEqual(refs(d2).slice(0, 3), ["intro", "  recap", "  detail"]);
  assert.equal(moveBlock(d0, 0, 3, 2, 0).moved, false, "into itself: nothing");
});

test("indenting and outdenting take the nested lines along, within what's allowed", () => {
  const d0 = small();
  assert.deepEqual(depthRange(d0.order, 0), [0, 0]);
  assert.deepEqual(depthRange(d0.order, 3), [0, 3]);
  const { deck } = shiftBlock(d0, 3, 6, 1);
  assert.deepEqual(refs(deck).slice(3, 6), ["  shop", "  shop:2", "  next"]);
});

test("sections: add one with a card, rename it, move it, delete it keeping or deleting its slides", () => {
  const d0 = board();
  const first = d0.order.findIndex((e) => e.agenda?.kind === "zoom");
  const { deck: d1, id } = addSection(d0, { at: d0.order.length - 1, title: "Questions" });
  assert.equal(id, "questions");
  assert.ok(d1.board.items.some((e) => e.p?.section === "questions" && e.text === "Questions"), "a card on the board");
  assert.ok(compileDeck(d1).some((s) => s.title === "Questions"), "its title card compiles");
  const d2 = renameSection(d1, "questions", "Any questions").deck;
  assert.ok(d2.board.items.some((e) => e.text === "Any questions"));
  // move the first section (with its slides) to the end
  const end = blockEnd(d0.order, first);
  const { deck: d3 } = moveBlock(d0, first, end, d0.order.length, 0);
  assert.equal(d3.order.at(-1).ref, d0.order[end - 1].ref ?? d3.order.at(-1).ref);
  compileDeck(d3);
  // delete, keeping its slides
  const sec = d0.order[first].agenda.section;
  const { deck: d4 } = deleteSection(d0, sec, { slides: "keep" });
  assert.ok(!d4.order.some((e) => e.agenda?.section === sec));
  assert.ok(d4.order.some((e) => e.ref === d0.order[first + 1].ref), "its slides stay");
  compileDeck(d4);
  const { deck: d5, gone } = deleteSection(d0, sec, { slides: "delete" });
  assert.ok(gone.length >= 1);
  assert.ok(!d5.order.some((e) => e.ref === d0.order[first + 1].ref));
  compileDeck(d5);
});

test("an agenda slide's seeds move with its line", () => {
  const d0 = board();
  const keys = [...d0.seeds.keys()].filter((k) => k.startsWith("@overview"));
  assert.ok(keys.length >= 2);
  const first = d0.order.findIndex((e) => e.agenda?.kind === "zoom"), sec = d0.order[first].agenda.section;
  const { deck } = deleteSection(d0, sec, { slides: "delete" });
  // the overview after the deleted section's own way back is now the 2nd: it keeps its own seeds
  const seedsOf = (d) => new Map([...d.seeds].filter(([k]) => k.startsWith("@overview")).at(-1)[1]);
  const a = seedsOf(deck), b = seedsOf(d0);
  assert.ok(a.size > 0);
  for (const [id, v] of a) assert.deepEqual(v, b.get(id), id);
});

test("every operation then its inverse gives the same files", () => {
  const d0 = small(), base = printDeck(d0);
  const moved = moveBlock(d0, 0, 3, 7, 0).deck;
  assert.deepEqual(printDeck(moveBlock(moved, 4, 7, 0, 0).deck), base);
  const sh = shiftBlock(d0, 3, 6, 1).deck;
  assert.deepEqual(printDeck(shiftBlock(sh, 3, 6, -1).deck), base);
  const rn = renameSlide(d0, "shop", "X").deck;
  assert.deepEqual(printDeck(renameSlide(rn, "shop", "Shop").deck), base);
});

test("a slide made from shapes: ids become plain and links follow", () => {
  const d0 = small();
  const els = [{ kind: "rect", id: "c1.body", text: "Body", x: 0, y: 0, w: 10, h: 10, p: {} }, { kind: "arrow", id: "a", x: 0, y: 0, p: { from: "c1.body", to: "gone", pts: "10,0" } }];
  const { deck, slug } = slideFrom(d0, { at: 1, depth: 0, title: "Shop (my version)", elements: els, seeds: new Map([["c1.body", 5]]) });
  assert.equal(slug, "shop-my-version");
  const out = printDeck(deck)[`slides/${slug}.exd`];
  assert.match(out, /rect c1-body "Body"/);
  assert.match(out, /from=c1-body/);
  assert.doesNotMatch(out, /to=gone/);
  assert.equal(deck.seeds.get(slug).get("c1-body"), 5);
  compileDeck(deck);
});
