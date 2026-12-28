// Build-up steps and the editor's saving rules (src/deck/steps.js, saveSlide's `prefer`). Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { compileDeck } from "../src/deck/compile.js";
import { openSlide, saveSlide } from "../src/deck/edit.js";
import { addStep, deleteStep, saveScoped } from "../src/deck/steps.js";

const files = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/^\n/, "")]));
const DECK = files({
  "deck.exd": `
excalideck 1
size 1600x900
background #ffffff

intro
shop
shop:2
shop:3
recap from-shop
`,
  "styles.exd": `
style box rect stroke=#1971c2 fill=#a5d8ff

component card 200x100
  rect body "Card" .box 0,0 200x100
  text note "note" 10,110
`,
  "slides/intro.exd": `
slide "Intro"
text title "Hello" 64,44 fs=48
`,
  "slides/shop.exd": `
slide "Shop"
rect web "Web" .box 100,100 200x100
rect api "API" .box 500,100 200x100
use card c1 100,400

step
+ arrow a1 300,150 pts=200,0 from=web to=api
~ web fill=#ffc9c9

step
+ text cap "Done" 100,700
- api
`,
  "slides/recap.exd": `
slide "Recap" from=shop:3
~ web 120,100
`,
  "seeds.exd": `
shop web=11:1 api=12:2
shop:2 web=11:1 a1=13:3
shop:3 web=11:1
`,
});
// recap's slug is "recap" but the manifest line names it by its file
DECK["deck.exd"] = DECK["deck.exd"].replace("recap from-shop", "recap");
const deck0 = () => parseDeck(DECK);
const ids = (deck, ref) => compileDeck(deck).find((s) => s.key === ref).elements.map((e) => e.id);
const slides = (deck) => compileDeck(deck).map((s) => [s.key, JSON.stringify(s.elements.map(({ inherited, part, ...e }) => e))]);

test("adding a step copies the one before, renumbers the later ones everywhere, and keeps seeds", () => {
  const d0 = deck0(), { deck, ref } = addStep(d0, "shop", 2);
  assert.equal(ref, "shop:3");
  assert.deepEqual(deck.order.map((e) => e.ref), ["intro", "shop", "shop:2", "shop:3", "shop:4", "recap"]);
  assert.deepEqual(ids(deck, "shop:3"), ids(d0, "shop:2"));
  assert.deepEqual(ids(deck, "shop:4"), ids(d0, "shop:3"));
  assert.deepEqual([...deck.seeds.keys()], ["shop", "shop:2", "shop:3", "shop:4"]);
  assert.equal(deck.seeds.get("shop:3").get("a1").seed, 13);
  assert.match(printDeck(deck)["slides/shop.exd"], /\n\nstep\n\nstep\n\+ text cap/);
  // the old deck is untouched
  assert.deepEqual(d0.order.map((e) => e.ref), ["intro", "shop", "shop:2", "shop:3", "recap"]);
});

test("deleting a step keeps the later steps as they looked, and renumbers from= and seeds", () => {
  const d0 = deck0(), before = slides(d0);
  const { deck } = deleteStep(d0, "shop", 2);
  const after = slides(deck);
  assert.deepEqual(after.map((s) => s[0]), ["intro", "shop", "shop:2", "recap"]);
  assert.equal(after[2][1], before[3][1], "the old step 3 looks the same as step 2");
  assert.equal(after[3][1], before[4][1], "recap, which starts from it, too");
  assert.equal(deck.pictures.get("recap").from, "shop:2");
  assert.deepEqual([...deck.seeds.keys()], ["shop", "shop:2"]);
  assert.deepEqual([...d0.seeds.keys()], ["shop", "shop:2", "shop:3"], "the old deck's seeds are untouched");
  assert.doesNotMatch(printDeck(deck)["seeds.exd"], /shop:3/);
  assert.equal(addStep(d0, "shop", 2).deck.pictures.get("recap").from, "shop:4");
  assert.throws(() => deleteStep(d0, "shop", 3), /recap\.exd starts from this step/);
  assert.throws(() => deleteStep(d0, "intro", 1), /only step/);
});

test("deleting step 1 makes step 2 the picture: its changes are folded into the lines", () => {
  const d = deck0();
  const before = slides(d);
  const { deck } = deleteStep(d, "shop", 1);
  const text = printDeck(deck)["slides/shop.exd"];
  assert.match(text, /^slide "Shop"\nrect web "Web" \.box 100,100 200x100 fill="#ffc9c9"\nrect api/);
  assert.match(text, /arrow a1 300,150/);
  const after = slides(deck);
  assert.equal(after.find((s) => s[0] === "shop")[1], before.find((s) => s[0] === "shop:2")[1]);
});

test("an edit on a step reaches the steps the chip says", () => {
  const d0 = deck0(), opened = openSlide(d0, "shop:2");
  const edit = (els) => els.map((e) => (e.id === "web.t" ? { ...e, text: "Website", originalText: "Website" } : e));
  const fill = (k) => compileDeck(k).map((s) => s.elements.find((e) => e.id === "web")?.text).slice(1, 5);
  // later (default): steps 2 and 3, not 1
  const later = saveScoped(d0, opened, edit(opened.elements), "later");
  assert.ok(later.saved, later.report.conflicts.join());
  assert.deepEqual(fill(later.deck), ["Web", "Website", "Website", "Website"]);
  // only: step 2
  const only = saveScoped(d0, opened, edit(opened.elements), "only");
  assert.ok(only.saved, only.report.conflicts.join());
  assert.deepEqual(fill(only.deck), ["Web", "Website", "Web", "Web"]);
  // all: steps 1, 2 and 3 (and recap, which starts from step 2)
  const all = saveScoped(d0, opened, edit(opened.elements), "all");
  assert.ok(all.saved, all.report.conflicts.join());
  assert.deepEqual(fill(all.deck), ["Website", "Website", "Website", "Website"]);
  assert.match(printDeck(all.deck)["slides/shop.exd"], /^slide "Shop"\nrect web "Website"/);
});

test("a clash with the disk can be settled either way, and different properties merge", () => {
  const d0 = deck0(), opened = openSlide(d0, "shop");
  // on disk, an agent made web red and api's label "Server"
  const disk = parseDeck({ ...DECK, "slides/shop.exd": DECK["slides/shop.exd"].replace('rect web "Web" .box 100,100 200x100', 'rect web "Web" .box 100,100 200x100 fill=#ff0000').replace('"API"', '"Server"') });
  // here, the user made web green and moved api
  const mine = opened.elements.map((e) => (e.id === "web" ? { ...e, backgroundColor: "#00ff00" } : e.id === "api" || e.id === "api.t" ? { ...e, x: e.x + 40 } : e));
  const clash = saveSlide(d0, opened, mine, { current: disk });
  assert.equal(clash.saved, false);
  assert.match(clash.report.conflicts.join(), /web: fill changed both on disk and here/);
  const keep = saveSlide(d0, opened, mine, { current: disk, prefer: "mine" });
  assert.ok(keep.saved, keep.report.conflicts.join());
  const k = printDeck(keep.deck)["slides/shop.exd"];
  assert.match(k, /rect web "Web" \.box 100,100 200x100 fill="#00ff00"/);
  assert.match(k, /rect api "Server" \.box 540,100/);
  const take = saveSlide(d0, opened, mine, { current: disk, prefer: "theirs" });
  assert.ok(take.saved, take.report.conflicts.join());
  const t = printDeck(take.deck)["slides/shop.exd"];
  assert.match(t, /fill="#ff0000"/);
  assert.match(t, /rect api "Server" \.box 540,100/);
});
