// The deck format (src/deck/): converting .excalidraw decks, compiling deck folders, and saving slides edited in
// Excalidraw. Only neutral examples: the bundled ones, and small decks written here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadScene, match } from "../src/scene.js";
import { convert } from "../src/deck/convert.js";
import { compileDeck, toExcalidrawScene, pictureAt } from "../src/deck/compile.js";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { parseElement, printElement, setPrecision, tokenize } from "../src/deck/format.js";
import { openSlide, saveSlide } from "../src/deck/edit.js";
import { readDeck, writeDeck } from "../src/deck/node.js";
import { createServer, listen } from "../cli/server.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BIN = join(ROOT, "bin/excalideck");
const example = (name) => JSON.parse(readFileSync(join(ROOT, `examples/${name}/${name}.excalidraw`), "utf8"));
// an item as the player sees it, without ids (which the format renames) or z (its place in the whole file)
const plain = (it) => JSON.stringify({ ...it, alt: undefined, goto: undefined, id: 0, z: 0, startId: 0, endId: 0, img: 0, label: it.label && { ...it.label, id: 0 },
  startAttach: it.startAttach && { ...it.startAttach, id: 0 }, endAttach: it.endAttach && { ...it.endAttach, id: 0 } },
(k, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v));

const files = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/^\n/, "")]));

test("the bundled examples convert and compile back to the same slides, pairings and agenda", () => {
  setPrecision(15);
  try {
    for (const [name, agenda] of [["snapline", 0], ["board", 9], ["snapline-board", 17]]) {
      const data = example(name), { deck, report } = convert(data);
      const text = printDeck(deck), again = parseDeck(text);
      again.images = deck.images;
      assert.deepEqual(printDeck(again), text, `${name}: printing what was parsed gives the same files`);
      assert.equal(report.agenda.length, agenda, `${name}: agenda slides generated from the board`);
      assert.equal(report.agendaRejected.length, 0);
      const A = loadScene(data).slides, B = loadScene(toExcalidrawScene(again)).slides;
      assert.equal(B.length, A.length);
      for (let i = 0; i < A.length; i++) {
        assert.deepEqual(B[i].items.map(plain), A[i].items.map(plain), `${name} slide ${i + 1}`);
        assert.deepEqual([B[i].title, B[i].mode, B[i].appear, B[i].speed, B[i].drift, B[i].depth, B[i].series], [A[i].title, A[i].mode, A[i].appear, A[i].speed, A[i].drift, A[i].depth, A[i].series]);
        if (!i) continue;
        const ids = (j) => report.ids[j];
        const pa = match(A[i - 1], A[i]).map((p) => [p.a && `${i}/${ids(i - 1).get(p.a.id)}`, p.b && `${i + 1}/${ids(i).get(p.b.id)}`, p.how ?? null]);
        const pb = match(B[i - 1], B[i]).map((p) => [p.a?.id ?? null, p.b?.id ?? null, p.how ?? null]);
        assert.deepEqual(pb, pa.map((x) => x.map((v) => v ?? null)), `${name} ${i}→${i + 1}`);
      }
    }
  } finally { setPrecision(2); }
});

test("an element line keeps what Excalidraw has, and a line round-trips", () => {
  const line = 'rect web "Web app" .service 200,400 160x80 fill="#ffc9c9" sw=1 key=web order=2 dashed {"link2":1}';
  assert.equal(printElement(parseElement(line)), line);
  assert.deepEqual(tokenize('text t "a # b" 1,2 # a comment'), ["text", "t", '"a # b"', "1,2"]);
  assert.throws(() => parseElement("blob x 1,2"), /unknown element kind/);
  assert.equal(parseElement("arrow a 0,0 end=none").p.end, null);
});

const SMALL = files({
  "deck.exd": `
excalideck 1
size 1600x900
background #ffffff

flow
flow:2 series=build
  flow:3 series=build
again
`,
  "styles.exd": `
style service rect stroke="#1971c2" fill="#a5d8ff"
style warn .service fill="#ffc9c9"

component card 200x100
  rect body "Card" .service 0,0 200x100
  text note "note" 10,10

component pair 500x100
  use card left 0,0
  use card right 300,0 body.text="Right" note.color="#e03131"
`,
  "slides/flow.exd": `
slide "Flow" [fade]
text title "Flow" 64,44 fs=48
rect web "Web" .service 200,400 160x80
rect api "API" .warn 600,400 160x80
arrow a1 368,440 pts=224,0 from=web to=api

step "Flow, with a pair" [nostagger]
+ use pair p 200,600 right.body.fill="#b2f2bb" left.note.text="first"
~ api 700,400
- a1

step "Flow, last"
+ rect db "DB" 1000,400 160x80 ^web
`,
  "slides/again.exd": `
slide "Again" from=flow:2
~ web stroke="#2f9e44"
`,
});

test("styles chain, components nest, and the instance beats the outer component beats the inner one", () => {
  const deck = parseDeck(SMALL), [one, two, three, again] = compileDeck(deck);
  const byId = (s) => new Map(s.elements.map((e) => [e.id, e]));
  assert.equal(byId(one).get("api").r.fill, "#ffc9c9"); // .warn on top of .service
  assert.equal(byId(one).get("api").r.stroke, "#1971c2");
  const b = byId(two);
  assert.equal(b.get("p.right.body").text, "Right"); // the outer component's override
  assert.equal(b.get("p.right.body").r.fill, "#b2f2bb"); // the instance's, on top
  assert.equal(b.get("p.right.note").r.color, "#e03131");
  assert.equal(b.get("p.left.note").text, "first");
  assert.equal(b.get("p.left.body").text, "Card"); // the inner component's own
  assert.equal(b.get("p.right.body").x, 500);
  assert.equal(b.get("api").x, 700); assert.ok(!b.has("a1")); // a step changes and removes
  const ids3 = three.elements.map((e) => e.id); assert.equal(ids3[ids3.indexOf("web") + 1], "db"); // ^web: just above it
  assert.equal(byId(again).get("web").r.stroke, "#2f9e44"); // from= another slide's step
  assert.equal(byId(again).get("p.left.note").text, "first");
  assert.deepEqual([two.series, three.depth], ["build", 1]);
});

test("saving a slide writes each change where it belongs, and nothing else", () => {
  const deck = parseDeck(SMALL);
  // step 2: an inherited shape moves, a new one is drawn, an inherited one is deleted
  const op = openSlide(deck, "flow:2");
  const els = structuredClone(op.elements).filter((e) => e.id !== "title");
  els.find((e) => e.id === "web").x += 50;
  const nb = { ...structuredClone(els.find((e) => e.id === "web")), id: "Xq1", x: 1200, boundElements: [] };
  els.splice(els.length - 1, 0, nb); // before the frame
  const r = saveSlide(deck, op, els);
  assert.equal(r.saved, true, JSON.stringify(r.report));
  const step = printDeck(r.deck)["slides/flow.exd"].split("\n");
  assert.ok(step.includes("~ web 250,400"), "an inherited element gets an override on this step");
  assert.ok(step.includes("- title"));
  assert.ok(step.some((l) => l.startsWith('+ rect web-2 "Web" 1200,400') || l.startsWith("+ rect ")), "a new element is a new line");
  assert.ok(printDeck(r.deck)["slides/flow.exd"].includes('rect web "Web" .service 200,400 160x80'), "the first slide is untouched");
  assert.ok(r.report.alsoChanges.some((s) => s.includes("flow:3")), "later steps that inherit it are reported");

  // step 1: an own element changes in place, keeping its style
  const op1 = openSlide(deck, "flow"), e1 = structuredClone(op1.elements);
  e1.find((e) => e.id === "api").strokeColor = "#e03131";
  const r1 = saveSlide(deck, op1, e1);
  assert.ok(printDeck(r1.deck)["slides/flow.exd"].includes('rect api "API" .warn 600,400 160x80 stroke="#e03131"'));

  // a component part: an override on the use line, not a change to the component
  const op2 = openSlide(deck, "flow:2"), e2 = structuredClone(op2.elements);
  e2.find((e) => e.id === "p.left.body.t").text = "Renamed";
  const r2 = saveSlide(deck, op2, e2);
  assert.equal(r2.saved, true, JSON.stringify(r2.report));
  assert.match(printDeck(r2.deck)["slides/flow.exd"], /~ p\.left\.body "Renamed"/);
  assert.equal(printDeck(r2.deck)["styles.exd"], printDeck(deck)["styles.exd"]);

  // nothing changed: nothing written
  const op3 = openSlide(deck, "again"), r3 = saveSlide(deck, op3, structuredClone(op3.elements));
  assert.deepEqual(printDeck(r3.deck), printDeck(deck));
});

test("a save that would lose an edit stops and says why", () => {
  const deck = parseDeck(SMALL);
  // deleting an element on step 1 that step 2 changes: it's gone from step 2 too, and that's reported
  const op = openSlide(deck, "flow"), els = op.elements.filter((e) => e.id !== "api" && e.id !== "api.t");
  const r = saveSlide(deck, op, els);
  assert.equal(r.saved, true, r.report.conflicts.join());
  assert.doesNotMatch(printDeck(r.deck)["slides/flow.exd"], /^(rect api|~ api)/m);
  assert.ok(r.report.alsoChanges.length);
  // the same property changed on disk and in the editor
  const op2 = openSlide(deck, "flow"), mine = structuredClone(op2.elements);
  mine.find((e) => e.id === "web").x = 10;
  const disk = parseDeck({ ...SMALL, "slides/flow.exd": SMALL["slides/flow.exd"].replace('rect web "Web" .service 200,400', 'rect web "Web" .service 20,400') });
  const r2 = saveSlide(deck, op2, mine, { current: disk });
  assert.equal(r2.saved, false);
  assert.match(r2.report.conflicts.join(), /web: x/);
  // a different property changed on disk: both are kept
  const disk2 = parseDeck({ ...SMALL, "slides/flow.exd": SMALL["slides/flow.exd"].replace('rect web "Web" .service 200,400 160x80', 'rect web "Web" .service 200,400 160x80 sw=4') });
  const r3 = saveSlide(deck, op2, mine, { current: disk2 });
  assert.equal(r3.saved, true, JSON.stringify(r3.report));
  assert.match(printDeck(r3.deck)["slides/flow.exd"], /rect web "Web" \.service 10,400 160x80 sw=4/);
});

test("a deck folder is served, checked and exported like an .excalidraw file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deck-"));
  try {
    const src = join(dir, "snapline.excalidraw"), out = join(dir, "snap.deck");
    writeFileSync(src, readFileSync(join(ROOT, "examples/snapline/snapline.excalidraw")));
    const said = execFileSync(process.execPath, [BIN, "convert", src, "--out", out], { encoding: "utf8" });
    assert.match(said, /10 slides/);
    assert.ok(existsSync(join(out, "deck.exd")) && existsSync(join(out, "slides")));
    const report = execFileSync(process.execPath, [BIN, "check", out, "--json"], { encoding: "utf8" });
    assert.equal(JSON.parse(report).slides.length, 10);
    execFileSync(process.execPath, [BIN, "export", out, "--out", join(dir, "back.excalidraw")]);
    assert.equal(loadScene(JSON.parse(readFileSync(join(dir, "back.excalidraw"), "utf8"))).slides.length, 10);
    const srv = await listen(createServer({ root: ROOT, version: "test", deckFile: out }).server, 0);
    try {
      const got = await (await fetch(`${srv.base}/deck.excalidraw`)).json();
      assert.equal(loadScene(got).slides.length, 10);
    } finally { await srv.close(); }
    // a written deck reads back the same
    const d = readDeck(out);
    writeDeck(join(dir, "copy.deck"), d);
    assert.deepEqual(printDeck(readDeck(join(dir, "copy.deck"))), printDeck(d));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
