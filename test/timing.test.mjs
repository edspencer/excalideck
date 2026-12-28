// A slide's arrival timing: a `timing` line, stored once, played as each shape's delay. Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { compileDeck, toExcalidrawScene } from "../src/deck/compile.js";

const FILES = {
  "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\nshop\nshop:2\n",
  "slides/shop.exd": 'slide "Shop" [fade]\ntiming within=0.5 between=1 title | web api | gone db\ntext title "Shop" 64,44 fs=48\nrect web "Web" 100,100 200x100\nrect api "API" 500,100 200x100 delay=300\nrect db "DB" 900,100 200x100\n\nstep\n# second step\ntiming within=0.25 between=2 cap\n+ text cap "Done" 100,700\n',
};

test("a timing line prints back as it was", () => {
  assert.deepEqual(printDeck(parseDeck(FILES)), FILES);
});

test("it becomes each listed shape's delay; the gap into a group is `between`", () => {
  const [s1, s2] = compileDeck(parseDeck(FILES));
  const d = Object.fromEntries(s1.elements.map((e) => [e.id, e.r.delay ?? null]));
  assert.deepEqual(d, { title: 0, web: 1000, api: 1500, db: 2500 });
  const d2 = Object.fromEntries(s2.elements.map((e) => [e.id, e.r.delay ?? null]));
  assert.equal(d2.cap, 0);
  assert.equal(d2.web, null, "a step's timing is its own: the step before's doesn't carry over");
  const scene = toExcalidrawScene(parseDeck(FILES));
  assert.equal(scene.elements.find((e) => e.id === "1/web").customData.excalideck.delay, 1000);
});

test("without a timing line, a shape's own delay plays as it did", () => {
  const files = { ...FILES, "slides/shop.exd": FILES["slides/shop.exd"].replace(/timing within=0.5[^\n]*\n/, "") };
  const [s1] = compileDeck(parseDeck(files));
  assert.equal(s1.elements.find((e) => e.id === "api").r.delay, 300);
  assert.equal(s1.elements.find((e) => e.id === "web").r.delay ?? null, null);
});
