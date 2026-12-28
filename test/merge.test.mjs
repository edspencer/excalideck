// Saving while someone else changes the same slide: a person in the editor and an agent writing the files (or two
// editor windows). Both sides' work must end up in the files, or the save must say it clashes. Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { compileDeck } from "../src/deck/compile.js";
import { openSlide, saveSlide } from "../src/deck/edit.js";

const files = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/^\n/, "")]));
export const DECK = files({
  "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\nintro\nshop\nshop:2\n",
  "styles.exd": "style box rect stroke=#1971c2 fill=#a5d8ff\n",
  "slides/intro.exd": `
slide "Intro"
text title "Hello" 64,44 fs=48
rect one "One" .box 100,200 200x100
rect two "Two" .box 400,200 200x100
`,
  "slides/shop.exd": `
slide "Shop"
rect web "Web" .box 100,100 200x100
rect api "API" .box 500,100 200x100

step
+ text cap "Done" 100,700
`,
  "seeds.exd": "",
});
const deck0 = (over = {}) => parseDeck({ ...DECK, ...over });
const edit = (path, fn) => ({ [path]: fn(DECK[path]) });

let n = 0;
/** A shape as Excalidraw would add it: a random id, optionally with a label. */
export function drawn(opened, { x = 300, y = 500, text } = {}) {
  const like = opened.elements.find((e) => e.type === "rectangle" && e.id !== "excalideck-slide");
  const id = `Xq${++n}_aZ`, r = { ...structuredClone(like), id, x, y, width: 120, height: 60, boundElements: [], groupIds: [], seed: 1000 + n };
  if (!text) return [r];
  const lab = opened.elements.find((e) => e.containerId === like.id);
  const t = { ...structuredClone(lab), id: id + "t", containerId: id, text, originalText: text, x: x + 10, y: y + 20, width: 100, height: 20 };
  r.boundElements = [{ type: "text", id: t.id }];
  return [r, t];
}
const scene = (deck, ref) => compileDeck(deck).find((s) => s.key === ref).elements;
const texts = (deck, ref) => scene(deck, ref).map((e) => e.text ?? e.id);

/** The person's edit (`mine`, on the deck as it was opened) saved over the files as they are now (`disk`). */
function merge(ref, mine, disk) {
  const d0 = deck0(), opened = openSlide(d0, ref);
  const els = mine(opened, structuredClone(opened.elements));
  return saveSlide(d0, opened, els, { current: disk });
}
const ok = (r) => { assert.equal(r.saved, true, r.report.conflicts.join("; ")); return r.deck; };

test("a shape drawn here and one an agent added at the same place both stay", () => {
  const disk = deck0(edit("slides/intro.exd", (s) => s + 'rect agent-box "Agent box" 100,860 200x30\n'));
  const d = ok(merge("intro", (o, els) => [...els, ...drawn(o, { text: "Mine" })], disk));
  assert.deepEqual(texts(d, "intro"), ["Hello", "One", "Two", "Agent box", "Mine"]);
  assert.match(printDeck(d)["slides/intro.exd"], /rect agent-box "Agent box" 100,860 200x30\nrect mine "Mine"/);
});

test("same, in the middle of the drawing order", () => {
  const disk = deck0(edit("slides/intro.exd", (s) => s.replace('rect two', 'rect agent-box "Agent box" 100,860 200x30\nrect two')));
  const d = ok(merge("intro", (o, els) => { const at = els.findIndex((e) => e.id === "two"); els.splice(at, 0, ...drawn(o, { text: "Mine" })); return els; }, disk));
  assert.deepEqual(texts(d, "intro"), ["Hello", "One", "Agent box", "Mine", "Two"]);
});

test("on a build step", () => {
  const disk = deck0(edit("slides/shop.exd", (s) => s + '+ rect agent-box "Agent box" 100,800 200x30\n'));
  const d = ok(merge("shop:2", (o, els) => [...els, ...drawn(o, { text: "Mine" })], disk));
  assert.deepEqual(texts(d, "shop:2"), ["Web", "API", "Done", "Agent box", "Mine"]);
  assert.deepEqual(texts(d, "shop"), ["Web", "API"]);
  assert.match(printDeck(d)["slides/shop.exd"], /\+ rect agent-box[^\n]*\n\+ rect mine "Mine"/);
});

test("two or more shapes on each side", () => {
  const disk = deck0(edit("slides/shop.exd", (s) => s + '+ rect a1 "A1" 100,800 200x30\n+ rect a2 "A2" 400,800 200x30\n'));
  const d = ok(merge("shop:2", (o, els) => [...els, ...drawn(o, { text: "M1" }), ...drawn(o, { text: "M2", x: 600 }), ...drawn(o, { x: 900 })], disk));
  assert.deepEqual(texts(d, "shop:2").slice(0, 7), ["Web", "API", "Done", "A1", "A2", "M1", "M2"]);
  assert.equal(scene(d, "shop:2").length, 8);
});

test("both sides' new shapes would get the same id: mine gets another", () => {
  const disk = deck0(edit("slides/intro.exd", (s) => s + 'rect agent-box "Agent box" 100,860 200x30\n'));
  const d = ok(merge("intro", (o, els) => [...els, ...drawn(o, { text: "Agent box" })], disk));
  const ids = scene(d, "intro").map((e) => e.id);
  assert.deepEqual(ids.slice(-2), ["agent-box", "agent-box-2"]);
});

test("two windows each drawing a shape on the same slide", () => {
  const d0 = deck0(), a = openSlide(d0, "intro"), b = openSlide(d0, "intro");
  const first = ok({ ...saveSlide(d0, a, [...a.elements, ...drawn(a, {})]) });
  const second = ok(saveSlide(d0, b, [...b.elements, ...drawn(b, { x: 700 })], { current: first }));
  assert.deepEqual(scene(second, "intro").map((e) => e.id), ["title", "one", "two", "rect", "rect-2"]);
});

test("I reorder while the agent adds", () => {
  const disk = deck0(edit("slides/intro.exd", (s) => s + 'rect agent-box "Agent box" 100,860 200x30\n'));
  const d = ok(merge("intro", (o, els) => { const i = els.findIndex((e) => e.id === "two"), [t] = els.splice(i, 1); els.splice(1, 0, t); return [...els, ...drawn(o, { text: "Mine" })]; }, disk));
  assert.deepEqual(texts(d, "intro"), ["Hello", "Two", "One", "Mine", "Agent box"]);
});

test("the agent reorders while I add", () => {
  const disk = deck0(edit("slides/intro.exd", (s) => s.replace(/(rect one[^\n]*\n)(rect two[^\n]*\n)/, "$2$1")));
  const d = ok(merge("intro", (o, els) => [...els, ...drawn(o, { text: "Mine" })], disk));
  assert.deepEqual(texts(d, "intro"), ["Hello", "Two", "One", "Mine"]);
});

test("on a build step, I reorder while the agent adds", () => {
  const disk = deck0(edit("slides/shop.exd", (s) => s + '+ rect agent-box "Agent box" 100,800 200x30\n'));
  const d = ok(merge("shop:2", (o, els) => { const i = els.findIndex((e) => e.id === "api"), [t] = els.splice(i, 1); els.splice(0, 0, t); return [...els, ...drawn(o, { text: "Mine" })]; }, disk));
  assert.deepEqual(texts(d, "shop:2"), ["API", "Web", "Done", "Mine", "Agent box"]);
  assert.deepEqual(texts(d, "shop"), ["Web", "API"]);
});

test("the agent deletes the shape mine was drawn after", () => {
  const disk = deck0(edit("slides/intro.exd", (s) => s.replace(/rect two[^\n]*\n/, "")));
  const d = ok(merge("intro", (o, els) => [...els, ...drawn(o, { text: "Mine" })], disk));
  assert.deepEqual(texts(d, "intro"), ["Hello", "One", "Mine"]);
});

test("both delete the same shape", () => {
  const disk = deck0(edit("slides/shop.exd", (s) => s + "- api\n"));
  const d = ok(merge("shop:2", (o, els) => els.filter((e) => e.id !== "api" && e.containerId !== "api"), disk));
  assert.deepEqual(texts(d, "shop:2"), ["Web", "Done"]);
  assert.equal(printDeck(d)["slides/shop.exd"].match(/- api/g).length, 1);
});
