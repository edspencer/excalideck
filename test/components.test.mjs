// Components, the editor's side: make, place, reset, detach, rename, delete, edit the component itself, what the
// canvas does to a copy (move, resize, paste), and finding repeats. Neutral decks written here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { setPrecision } from "../src/deck/format.js";
import { compileDeck } from "../src/deck/compile.js";
import { openSlide, saveSlide, componentRef } from "../src/deck/edit.js";
import { makeComponent, placeComponent, resetCopy, overridesOf, detachCopy, renameComponent, deleteComponent, usesOf, slidesShowing,
  tagCopies, untagCopies, copyEdits, renameCanvas, findRepeats, applyRepeats, assertSameLook } from "../src/deck/components.js";

setPrecision(15);
const files = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/^\n/, "")]));
const DECK = () => parseDeck(files({
  "deck.exd": "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\nfirst\nfirst:2\nsecond\nthird\n",
  "slides/first.exd": `
slide "First"
text title "Getting started" 64,44 fs=48
rect box "Web" 200,300 200x100 fill="#a5d8ff"
text note "a note" 210,410
rect other "Elsewhere" 900,300 200x100
arrow link 400,350 pts=500,0 from=box to=other

step
~ box fill="#ffc9c9"
~ note "changed"
`,
  "slides/second.exd": `
slide "Second"
rect a "Web" 100,100 200x100 fill="#a5d8ff"
rect b "Api" 500,100 200x100 fill="#a5d8ff"
`,
  "slides/third.exd": `
slide "Third"
rect c "Db" 100,500 200x100 fill="#a5d8ff" stroke="#e03131"
rect d "Web" 600,500 200x100 fill="#a5d8ff"
`,
}));
const text = (d) => printDeck(d);
const changedFiles = (a, b) => { const A = text(a), B = text(b); return Object.keys({ ...A, ...B }).filter((k) => A[k] !== B[k]).sort(); };

test("make a component: one use line, the same look on every step, arrows and later steps follow", () => {
  const d0 = DECK(), { deck: d, name, id } = makeComponent(d0, "first", ["box", "note"], "Web box");
  assert.equal(name, "web-box"); assert.equal(id, "web-box");
  const t = text(d);
  assert.match(t["slides/first.exd"], /^use web-box web-box 200,300$/m);
  assert.match(t["slides/first.exd"], /from=web-box\.box to=other/);
  assert.match(t["slides/first.exd"], /^~ web-box\.box fill="#ffc9c9"$/m);
  assert.match(t["styles.exd"], /^component web-box 200x\d+/m);
  assert.match(t["styles.exd"], /^ {2}rect box "Web" 0,0 200x100/m);
  assert.deepEqual(changedFiles(d0, d), ["seeds.exd", "slides/first.exd", "styles.exd"]);
  assertSameLook(d0, d, "check"); // throws if any slide looks different
  assert.throws(() => makeComponent(d0, "first:2", ["box"], "x"), /first drawn/);
  assert.throws(() => makeComponent(d, "first", ["other"], "web box"), /already a component/);
});

test("place, override, reset, and what a copy changes", () => {
  const { deck: d1 } = makeComponent(DECK(), "first", ["box", "note"], "card");
  const { deck: d2, id } = placeComponent(d1, "second", "card", 700, 400);
  assert.equal(id, "card");
  assert.match(text(d2)["slides/second.exd"], /^use card card 700,400$/m);
  assert.equal(usesOf(d2, "card").length, 2);
  assert.deepEqual(slidesShowing(d2, "card").map((s) => s.ref), ["first", "first:2", "second"]);
  // change a part's words on the canvas: an override on that copy only
  const op = openSlide(d2, "second"), els = op.elements.map((e) => (e.id === "card.box.t" ? { ...e, text: "Other", originalText: "Other" } : e));
  const r = saveSlide(d2, op, els);
  assert.ok(r.saved, JSON.stringify(r.report.conflicts));
  assert.match(text(r.deck)["slides/second.exd"], /^use card card 700,400 box\.text="Other"$/m);
  assert.deepEqual(overridesOf(r.deck, "second", "card"), [{ part: "box", keys: ["text"], hidden: false }]);
  assert.equal(text(resetCopy(r.deck, "second", "card", "box").deck)["slides/second.exd"], text(d2)["slides/second.exd"]);
  assert.equal(text(resetCopy(r.deck, "second", "card").deck)["slides/second.exd"], text(d2)["slides/second.exd"]);
  // on a later step, a placed copy is a `+ use` line
  assert.match(text(placeComponent(d1, "first:2", "card", 0, 0).deck)["slides/first.exd"], /^\+ use card card-2 0,0$/m);
});

test("edit the component itself: every copy follows, except where a copy has its own", () => {
  const { deck: d1 } = makeComponent(DECK(), "first", ["box", "note"], "card");
  let d2 = placeComponent(d1, "second", "card", 700, 400).deck;
  d2 = parseDeck({ ...printDeck(d2), "slides/second.exd": printDeck(d2)["slides/second.exd"].replace("use card card 700,400", 'use card card 700,400 box.fill="#ffec99"') });
  const op = openSlide(d2, componentRef("card"));
  assert.deepEqual(op.elements.filter((e) => e.type !== "frame").map((e) => e.id).sort(), ["box", "box.t", "note"]);
  const els = op.elements.map((e) => (e.id === "box" ? { ...e, backgroundColor: "#b2f2bb", strokeColor: "#2f9e44" } : e));
  const r = saveSlide(d2, op, els);
  assert.ok(r.saved, JSON.stringify(r.report.conflicts));
  assert.deepEqual(changedFiles(d2, r.deck), ["styles.exd"]);
  assert.ok(r.report.alsoChanges.length >= 2, "the slides with copies change");
  const S = compileDeck(r.deck), boxOf = (key) => S.find((s) => s.key === key).elements.find((e) => e.id === "card.box");
  assert.equal(boxOf("first").r.stroke, "#2f9e44");
  assert.equal(boxOf("second").r.stroke, "#2f9e44");
  assert.equal(boxOf("second").r.fill, "#ffec99", "its own fill stays");
  assert.equal(boxOf("first:2").r.fill, "#ffc9c9", "a step's change stays");
});

test("detach: plain shapes again, the same look, later steps follow", () => {
  const d0 = DECK(), { deck: d1 } = makeComponent(d0, "first", ["box", "note"], "card");
  const { deck: d2, ids } = detachCopy(d1, "first", "card");
  assert.deepEqual(ids, ["box", "note"]);
  assertSameLook(d1, d2, "check");
  assert.equal(text(d2)["slides/first.exd"], text(d0)["slides/first.exd"], "the same lines as before it was made");
});

test("rename and delete", () => {
  const { deck: d1 } = makeComponent(DECK(), "first", ["box", "note"], "card");
  const d2 = placeComponent(d1, "second", "card", 700, 400).deck;
  const r = renameComponent(d2, "card", "Big card").deck;
  assert.match(text(r)["slides/second.exd"], /^use big-card card 700,400$/m);
  assert.ok(r.components.has("big-card") && !r.components.has("card"));
  const del = deleteComponent(d2, "card").deck;
  assert.ok(!del.components.has("card"));
  assert.ok(!/^use /m.test(text(del)["slides/second.exd"]) && /rect box/.test(text(del)["slides/second.exd"]));
  assertSameLook(d2, del, "check");
  const gone = deleteComponent(d2, "card", { uses: "delete" }).deck;
  assert.ok(!compileDeck(gone).some((s) => s.elements?.some((e) => e.part)));
});

test("on the canvas: a copy selects as one; moved, resized or pasted, it's still a copy", () => {
  const { deck: d1 } = makeComponent(DECK(), "first", ["box", "note"], "card");
  const d = placeComponent(d1, "second", "card", 700, 400).deck;
  const op = openSlide(d, "second"), tagged = tagCopies(op.elements, op.origin, d, "second");
  const parts = tagged.filter((e) => e.customData?.excalideck?.use);
  assert.equal(parts.length, 3); assert.ok(parts.every((e) => e.groupIds.at(-1) === "use:card"));
  const run = (canvas) => {
    const { elements, tags } = untagCopies(canvas);
    assert.ok(!elements.some((e) => e.customData?.excalideck?.use || e.groupIds.some((g) => g.startsWith("use:"))));
    const ce = copyEdits(d, op, elements, tags), d2 = ce.apply(d);
    return saveSlide(d2, openSlide(d2, "second"), renameCanvas(elements, ce.ids));
  };
  // moved: the use line moves, nothing else
  const moved = run(tagged.map((e) => (e.customData?.excalideck?.use ? { ...e, x: e.x + 50, y: e.y - 20 } : e)));
  assert.ok(moved.saved, JSON.stringify(moved.report.conflicts));
  assert.match(text(moved.deck)["slides/second.exd"], /^use card card 750,380$/m);
  // resized from its top left, twice as big: the use line gets a size
  const [X, Y] = [700, 400];
  const big = run(tagged.map((e) => (e.customData?.excalideck?.use ? { ...e, x: X + (e.x - X) * 2, y: Y + (e.y - Y) * 2, width: e.width * 2, height: e.height * 2 } : e)));
  assert.ok(big.saved, JSON.stringify(big.report.conflicts));
  assert.match(text(big.deck)["slides/second.exd"], /^use card card 700,400 400x\d+/m);
  // pasted: new ids and a new group, carrying the mark: a second copy
  const copy = tagged.filter((e) => e.customData?.excalideck?.use).map((e) => ({ ...e, id: "p" + e.id.replace(/\W/g, ""), x: e.x + 300, groupIds: ["zz9"],
    containerId: e.containerId ? "p" + e.containerId.replace(/\W/g, "") : e.containerId, boundElements: e.boundElements?.map((b) => ({ ...b, id: "p" + b.id.replace(/\W/g, "") })) }));
  const pasted = run([...tagged, ...copy]);
  assert.ok(pasted.saved, JSON.stringify(pasted.report.conflicts));
  assert.match(text(pasted.deck)["slides/second.exd"], /^use card card-2 1000,400$/m);
});

test("find repeats, and make the ticked ones copies without changing a thing", () => {
  const d = DECK(), groups = findRepeats(d);
  const g = groups.find((x) => x.kind === "size" && x.key.startsWith("size|rect|100|50"));
  assert.ok(g, "the 200x100 boxes");
  assert.equal(g.uses.length, 6);
  assert.equal(g.label, "Web");
  assert.deepEqual(g.uses.find((u) => u.id === "c").differs, { stroke: "#e03131", text: "Db" });
  const chosen = g.uses.filter((u) => u.id !== "other").map((u) => `${u.slug}/${u.id}`);
  const r = applyRepeats(d, g, chosen, "Box");
  assert.equal(r.made, 5);
  assertSameLook(d, r.deck, "check");
  assert.match(text(r.deck)["slides/third.exd"], /^use box c 100,500 body\.text="Db" body\.stroke=#e03131$/m);
  assertSameLook(d, parseDeck(text(r.deck)), "read back"); // and it reads back the same
  assert.match(text(r.deck)["slides/first.exd"], /^~ box\.body fill="#ffc9c9"$/m);
  assert.match(text(r.deck)["slides/first.exd"], /^rect other /m, "unticked: left alone");
  assert.equal(printDeck(d)["slides/third.exd"], text(DECK())["slides/third.exd"], "the deck it was given is untouched");
});

test("a copy moved or resized whole on the canvas: only its use line changes, even when Excalidraw rebinds arrows and scales text", async () => {
  const { openScene, computeSave } = await import("../editor/src/editing.js");
  const d0 = parseDeck(files({
    "deck.exd": "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\nflow\n",
    "slides/flow.exd": `
slide "Flow"
use pair p 100,100
`,
    "styles.exd": `
component pair 600x100
  rect a "One" 0,0 200x100
  rect b "Two" 400,0 200x100
  arrow ab 200,50 pts=200,0 from=a to=b
`,
  }));
  const sc = openScene(d0, "flow"), mine = (e) => e.customData?.excalideck?.use;
  const rebind = (e) => (e.startBinding ? { ...e, startBinding: { ...e.startBinding, gap: 1 }, endBinding: { ...e.endBinding, gap: 1 } } : e);
  const save = (canvas) => { const r = computeSave({ base: d0, opened: sc.opened, canvas, scope: "later" }); assert.ok(r.saved, JSON.stringify(r.report.conflicts)); return text(r.deck)["slides/flow.exd"]; };
  // moved: Excalidraw also rebinds the arrow
  assert.match(save(sc.elements.map((e) => (mine(e) ? rebind({ ...e, x: e.x + 50, y: e.y + 20 }) : e))), /^use pair p 150,120$/m);
  // resized to half from the top left: positions, sizes and the arrow's points halve, and Excalidraw shrinks the text
  const half = (e) => ({ ...e, x: 100 + (e.x - 100) / 2, y: 100 + (e.y - 100) / 2, width: e.width / 2, height: e.height / 2,
    ...(e.points ? { points: e.points.map(([x, y]) => [x / 2, y / 2]) } : {}), ...(e.fontSize ? { fontSize: e.fontSize / 2 } : {}) });
  const t = save(sc.elements.map((e) => (mine(e) ? rebind(half(e)) : e)));
  assert.match(t, /^use pair p 100,100 300x50$/m, "a size, and nothing else");
  // the arrow scales with it, so it still meets both boxes
  const S = compileDeck(parseDeck({ ...printDeck(d0), "slides/flow.exd": t }));
  const ab = S[0].elements.find((e) => e.id === "p.ab");
  assert.equal(ab.x, 200); assert.equal(ab.p.pts, "100,0");
});

test("saving a slide in a deck whose agenda Excalideck draws", async () => {
  const { openScene, computeSave } = await import("../editor/src/editing.js");
  const d0 = parseDeck(files({
    "deck.exd": "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\nagenda spotlight \"Plan\"\n  walk\n  section s1 \"One\"\n  section s2 \"Two\"\n\nsection s1\n  a\nsection s2\n  b\n",
    "slides/a.exd": "\nslide \"A\"\nrect x \"X\" 100,100 200x100\n",
    "slides/b.exd": "\nslide \"B\"\nrect y \"Y\" 100,100 200x100\n",
  }));
  const sc = openScene(d0, "a");
  const r = computeSave({ base: d0, opened: sc.opened, canvas: sc.elements.map((e) => (e.id === "x" ? { ...e, x: 300 } : e)), scope: "later" });
  assert.ok(r.saved, JSON.stringify(r.report.conflicts));
  assert.match(text(r.deck)["slides/a.exd"], /^rect x "X" 300,100 200x100$/m);
});

test("a copy moved on the canvas while an agent changed its use line: both land", async () => {
  const { openScene, computeSave } = await import("../editor/src/editing.js");
  const src = files({
    "deck.exd": "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\nflow\n",
    "slides/flow.exd": "\nslide \"Flow\"\ntext t \"Title\" 64,44\nuse card c 100,100\n",
    "styles.exd": "\ncomponent card 200x100\n  rect body \"Card\" 0,0 200x100\n",
  });
  const d0 = parseDeck(src), sc = openScene(d0, "flow");
  // the agent gives the copy its own words, and changes the component
  const theirs = parseDeck({ ...src, "slides/flow.exd": src["slides/flow.exd"].replace("use card c 100,100", 'use card c 100,100 body.text="Theirs"'),
    "styles.exd": src["styles.exd"].replace('"Card" 0,0', '"Card" 0,0 fill="#ffec99"') });
  // meanwhile the copy is dragged 50 right here
  const canvas = sc.elements.map((e) => (e.customData?.excalideck?.use ? { ...e, x: e.x + 50 } : e));
  const r = computeSave({ base: d0, opened: sc.opened, canvas, current: theirs });
  assert.ok(r.saved, JSON.stringify(r.report.conflicts));
  const t = text(r.deck);
  assert.match(t["slides/flow.exd"], /^use card c 150,100 body\.text="Theirs"$/m);
  assert.match(t["styles.exd"], /fill="#ffec99"/);
});

test("a part of a component inside a component: changing it on a slide is an override on the slide's use line", () => {
  const d = parseDeck(files({
    "deck.exd": "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\nflow\n",
    "slides/flow.exd": "\nslide \"Flow\"\nuse panel p 100,100\n",
    "styles.exd": "\ncomponent card 200x100\n  rect body \"Card\" 0,0 200x100\n\ncomponent panel 500x100\n  use card left 0,0\n  use card right 300,0\n",
  }));
  const op = openSlide(d, "flow");
  assert.deepEqual(op.elements.filter((e) => e.type !== "frame" && !e.containerId).map((e) => e.id), ["p.left.body", "p.right.body"]);
  const r = saveSlide(d, op, op.elements.map((e) => (e.id === "p.right.body" ? { ...e, backgroundColor: "#ffc9c9" } : e)));
  assert.ok(r.saved, JSON.stringify(r.report.conflicts));
  assert.match(text(r.deck)["slides/flow.exd"], /^use panel p 100,100 right\.body\.fill=#ffc9c9$/m);
  assert.deepEqual(changedFiles(d, r.deck), ["slides/flow.exd"]);
});

test("find repeats keeps each shape's own morph key", () => {
  const src = files({
    "deck.exd": "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\none\ntwo\nthree\n",
    "slides/one.exd": "\nslide \"One\"\nrect a \"A\" 100,100 200x100 key=alpha\n",
    "slides/two.exd": "\nslide \"Two\"\nrect b \"B\" 300,100 200x100\n",
    "slides/three.exd": "\nslide \"Three\"\nrect c \"C\" 500,100 200x100 key=gamma\n",
  });
  const d = parseDeck(src), [g] = findRepeats(d);
  const r = applyRepeats(d, g, g.uses.map((u) => `${u.slug}/${u.id}`), "box");
  const keyOf = (deck, key) => compileDeck(deck).find((s) => s.key === key).elements[0].p.key ?? null;
  for (const k of ["one", "two", "three"]) assert.equal(keyOf(r.deck, k), keyOf(d, k), k);
  assert.doesNotMatch(text(r.deck)["styles.exd"], /key=/);
});

test("find repeats: labelled things at any size, shapes with things inside, no bare text, most useful first", () => {
  const slide = (n, w) => `
slide "S${n}"
text crumb "a/b/c" 20,20
rect db "Database" ${100 + n},300 ${w}x80 fill="#a5d8ff"
rect card ${600 + n},300 300x200
text title "Card ${n}" ${620 + n},320
text note "small print" ${620 + n},440 fs=16
`;
  const d = parseDeck(files({
    "deck.exd": "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\none\ntwo\nthree\n",
    "slides/one.exd": slide(1, 160), "slides/two.exd": slide(2, 200), "slides/three.exd": slide(3, 240),
  }));
  const gs = findRepeats(d);
  assert.ok(!gs.some((g) => g.uses.some((u) => u.id === "crumb")), "bare text isn't suggested");
  const db = gs.find((g) => g.kind === "label" && g.label === "Database");
  assert.ok(db, "the same labelled box at three sizes");
  assert.equal(db.name, "database");
  assert.deepEqual(db.uses.map((u) => u.size[0]), [160, 200, 240]);
  const card = gs.find((g) => g.kind === "group");
  assert.deepEqual(card.parts, ["body", "text", "text-2"]);
  assert.equal(gs[0], card, "a group of shapes ranks first");
  assert.deepEqual(card.uses[1].differs, { "text.text": "Card 2" });
  for (const u of [...db.uses, ...card.uses]) assert.equal(u.box.length, 4);
  // making them: sizes stay per copy; a group becomes one copy of several parts
  const r1 = applyRepeats(d, db, db.uses.map((u) => `${u.slug}/${u.id}`), db.name);
  assert.match(text(r1.deck)["slides/three.exd"], /^use database db 103,300 240x80$/m);
  const r2 = applyRepeats(r1.deck, card, card.uses.map((u) => `${u.slug}/${u.id}`), card.name);
  const t = text(r2.deck)["slides/two.exd"];
  assert.match(t, /^use card card 602,300 text\.text="Card 2"$/m);
  assert.doesNotMatch(t, /^text (title|note) /m);
  assert.match(text(r2.deck)["styles.exd"], /^component card 300x200\n {2}rect body 0,0 300x200\n {2}text text "Card 1" 20,20\n {2}text text-2 "small print" 20,140 fs=16$/m);
  assertSameLook(d, r2.deck, "check");
});

test("a whole copy moved on a later step is one `~ copy x,y` line; detaching spreads it back to its parts", () => {
  const { deck: d1 } = makeComponent(DECK(), "first", ["box", "note"], "card");
  assert.match(text(d1)["slides/first.exd"], /^use card card 200,300$/m);
  const move = (d, ref, dx, dy) => {
    const op = openSlide(d, ref);
    return saveSlide(d, op, op.elements.map((e) => (e.id.startsWith("card.") ? { ...e, x: e.x + dx, y: e.y + dy } : e)));
  };
  const r = move(d1, "first:2", 100, 50);
  assert.ok(r.saved, JSON.stringify(r.report.conflicts));
  const step = text(r.deck)["slides/first.exd"].split(/^step$/m)[1];
  assert.match(step, /^~ card 300,350$/m);
  assert.doesNotMatch(step, /^~ card\.\S+ [\d.-]+,[\d.-]+/m, "no move line per part");
  const at = (d, ref, id) => { const e = compileDeck(d).find((s) => s.key === ref).elements.find((x) => x.id === id); return [e.x, e.y]; };
  assert.deepEqual(at(r.deck, "first:2", "card.box"), [300, 350]);
  assert.deepEqual(at(r.deck, "first:2", "card.note"), [310, 460]);
  assert.deepEqual(at(r.deck, "first", "card.box"), [200, 300], "the first step stays");
  assert.equal(compileDeck(r.deck).find((s) => s.key === "first:2").elements.find((x) => x.id === "card.box").r.fill, "#ffc9c9", "the step's own change stays");
  // moving it again changes the same line
  const r2 = move(r.deck, "first:2", -40, 0);
  assert.ok(r2.saved, JSON.stringify(r2.report.conflicts));
  const step2 = text(r2.deck)["slides/first.exd"].split(/^step$/m)[1];
  assert.equal(step2.match(/^~ card /gm).length, 1);
  assert.match(step2, /^~ card 260,350$/m);
  // one part moved on its own: lines per part, as before
  const op = openSlide(d1, "first:2");
  const r3 = saveSlide(d1, op, op.elements.map((e) => (e.id === "card.note" ? { ...e, x: e.x + 10 } : e)));
  assert.match(text(r3.deck)["slides/first.exd"], /^~ card\.note "changed" 220,410$/m);
  // detaching the copy: the step moves each part instead, and every slide looks the same
  const det = detachCopy(r.deck, "first", "card");
  assert.doesNotMatch(text(det.deck)["slides/first.exd"], /^~ card /m);
  assert.deepEqual(at(det.deck, "first:2", "box"), [300, 350]);
  // deleting the copy before that step: the move goes with it
  const op4 = openSlide(r.deck, "first");
  const r4 = saveSlide(r.deck, op4, op4.elements.filter((e) => !e.id.startsWith("card.")));
  assert.ok(r4.saved, JSON.stringify(r4.report.conflicts));
  assert.doesNotMatch(text(r4.deck)["slides/first.exd"], /^~ card/m);
  assert.doesNotThrow(() => compileDeck(r4.deck));
  // a whole copy only moves: anything else is per part
  const bad = parseDeck({ ...printDeck(d1), "slides/first.exd": printDeck(d1)["slides/first.exd"].replace("~ card.box", "~ card fill=\"#ffffff\"\n~ card.box") });
  assert.throws(() => compileDeck(bad), /a whole copy can only move/);
});
