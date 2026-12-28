// Comments and blank lines in a deck's files survive parsing, printing and editing. Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { openSlide, saveSlide } from "../src/deck/edit.js";
import { addStep, deleteStep } from "../src/deck/steps.js";

const FILES = {
  "deck.exd": "# my talk\nexcalideck 1\ntitle \"A neutral talk\"\nsize 1600x900\nbackground #ffffff\n\n# the opening\nintro\n\n  # the main part\nshop\nshop:2\n# end notes\n",
  "styles.exd": "# colours\nstyle box rect stroke=\"#1971c2\" fill=\"#a5d8ff\"\n\n# a card\ncomponent card 200x100\n  # its body\n  rect body \"Card\" .box 0,0 200x100\n",
  "slides/intro.exd": "# about this slide\nslide \"Intro\"\n# the title\ntext title \"Hello\" 64,44 fs=48\n\nrect one \"One\" .box 100,200 200x100\n# two is the important one\nrect two \"Two\" .box 400,200 200x100\n# trailing thought\n",
  "slides/shop.exd": "slide \"Shop\"\nrect web \"Web\" .box 100,100 200x100\n\n# then the step\nstep\n# the caption\n+ text cap \"Done\" 100,700\n",
};

test("a deck's files with comments and blank lines print back exactly", () => {
  assert.deepEqual(printDeck(parseDeck(FILES)), FILES);
});

test("the deck's title is read from the manifest", () => {
  assert.equal(parseDeck(FILES).title, "A neutral talk");
  // a slide can still be called title
  const d = parseDeck({ ...FILES, "deck.exd": FILES["deck.exd"].replace("intro\n", "intro\ntitle\n"), "slides/title.exd": 'slide "T"\n' });
  assert.ok(d.order.some((e) => e.ref === "title"));
});

test("editing a slide keeps its comments", () => {
  const deck = parseDeck(FILES), o = openSlide(deck, "intro"), els = structuredClone(o.elements);
  els.find((e) => e.id === "two").x = 450;
  const r = saveSlide(deck, o, els);
  assert.equal(r.saved, true);
  assert.equal(printDeck(r.deck)["slides/intro.exd"], FILES["slides/intro.exd"].replace("400,200", "450,200"));
});

test("deleting a line moves the comments above it to the next line", () => {
  const deck = parseDeck(FILES), o = openSlide(deck, "intro");
  const r = saveSlide(deck, o, o.elements.filter((e) => e.id !== "two" && e.containerId !== "two"));
  const out = printDeck(r.deck)["slides/intro.exd"];
  assert.match(out, /# two is the important one\n# trailing thought\n$/);
  assert.doesNotMatch(out, /rect two/);
});

test("adding and deleting steps keeps the comments", () => {
  const deck = parseDeck(FILES);
  const { deck: d2 } = addStep(deck, "shop", 2);
  const printed = printDeck(d2)["slides/shop.exd"];
  assert.match(printed, /# then the step\nstep\n# the caption\n\+ text cap/);
  const { deck: d3 } = deleteStep(d2, "shop", 3);
  assert.equal(printDeck(d3)["slides/shop.exd"], FILES["slides/shop.exd"]);
});
