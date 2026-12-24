import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Deck } from "../lib/excalideck.mjs";
import { loadScene, match, outline, parseFrameName, textWidth } from "../src/scene.js";
import { check, formatReport } from "../src/check.js";

test("frame names carry order and transition tags", () => {
  const p = parseFrameName("03 Opening the box [zoom pop slow]");
  assert.equal(p.num, 3); assert.equal(p.title, "Opening the box");
  assert.equal(p.mode, "zoom"); assert.equal(p.appear, "pop"); assert.equal(p.speed, 1.6);
  assert.deepEqual(parseFrameName("Intro [wobble]").unknownTags, ["wobble"]);
  assert.equal(parseFrameName("Intro [fast]").speed, 0.6);
  assert.equal(parseFrameName("Intro [normal]").speed, 1);
  assert.equal(parseFrameName("Intro [zoom speed=0.8]").speed, 0.8);
  assert.equal(parseFrameName("Intro [speed=2]").speed, 2);
  for (const bad of ["speed=0", "speed=-1", "speed=fast", "speed="]) {
    const p = parseFrameName(`Intro [${bad}]`);
    assert.equal(p.speed, 1, bad); assert.deepEqual(p.unknownTags, [bad]);
  }
});

test("speed takes slow, normal, fast or a number, and check reports it", () => {
  const d = new Deck();
  const names = [undefined, "slow", "normal", "fast", 0.8, 1].map((speed, i) => d.frame(`S${i}`, { speed }).name);
  assert.deepEqual(names, ["01 S0", "02 S1 [slow]", "03 S2", "04 S3 [fast]", "05 S4 [speed=0.8]", "06 S5"]);
  assert.deepEqual(loadScene(d.toJSON()).slides.map((s) => s.speed), [1, 1.6, 1, 0.6, 0.8, 1]);
  for (const bad of ["medium", 0, -1, NaN, Infinity]) assert.throws(() => new Deck().frame("x", { speed: bad }), /speed/);
  const r = check(d.toJSON());
  assert.equal(r.transitions[3].speed, 0.8);
  assert.match(formatReport(r), /5\. S4 {2}\[morph \+ fade, ×0\.8\]/);
  assert.match(formatReport(r), /4 → 5 {2}morph \+ fade, ×0\.8: S4/);
  const hand = check({ elements: [{ id: "f", type: "frame", x: 0, y: 0, width: 800, height: 450, name: "01 Hi [speed=abc]" }] });
  assert.match(hand.slides[0].issues[0].msg, /speed takes a positive number/);
});

test("text widths come from real font metrics", () => {
  assert.ok(textWidth("API Gateway", 20) > 90 && textWidth("API Gateway", 20) < 140);
  assert.ok(textWidth("WWW", 20) > textWidth("iii", 20));
});

test("builder output is deterministic and well-formed", () => {
  const build = () => {
    const d = new Deck();
    const f = d.frame("One");
    const a = f.box("Web App", { x: 100, y: 100 }), b = f.box("API", { x: 500, y: 100 });
    f.arrow(a, b, { label: "calls" });
    return JSON.stringify(d.toJSON());
  };
  assert.equal(build(), build());
  const data = JSON.parse(build());
  const ids = new Set(data.elements.map((e) => e.id));
  for (const e of data.elements) {
    if (e.containerId) assert.ok(ids.has(e.containerId), "label points at its container");
    for (const b of e.boundElements || []) assert.ok(ids.has(b.id), "bound element exists");
    if (e.type === "arrow") { assert.ok(ids.has(e.startBinding.elementId)); assert.ok(ids.has(e.endBinding.elementId)); }
  }
  assert.equal(data.elements.at(-1).type, "frame", "frame comes after its children");
});

test("boxes size themselves to fit their label", () => {
  const d = new Deck(), f = d.frame("x");
  const small = f.box("DB", { x: 0, y: 0 }), big = f.box("Notification Service", { x: 0, y: 200 });
  assert.ok(big.w > small.w);
  assert.equal(check(d.toJSON()).errors, 0);
});

test("matching: same label morphs, extra copies clone, arrows re-attach", () => {
  const d = new Deck();
  const f1 = d.frame("A");
  const s = f1.box("Shop", { x: 600, y: 400 }), u = f1.box("User", { x: 100, y: 400 }), w = f1.box("Worker", { x: 1100, y: 400 });
  f1.arrow(u, s); f1.arrow(s, w);
  const f2 = d.frame("B", { transition: "zoom" });
  f2.region("Shop", { x: 300, y: 150, w: 700, h: 600 });
  const u2 = f2.box("User", { x: 40, y: 400 }), api = f2.box("API", { x: 350, y: 400 });
  const ws = [200, 400, 600].map((y) => f2.box("Worker", { x: 1200, y }));
  f2.arrow(u2, api); f2.arrow(api, ws[0]);
  const [A, B] = loadScene(d.toJSON()).slides;
  const pairs = match(A, B);
  const label = (it) => it?.label?.text;
  assert.ok(pairs.some((p) => p.a && p.b && label(p.a) === "Shop" && p.b.w > p.a.w * 3), "box grows into region");
  assert.equal(pairs.filter((p) => p.how === "clone" && label(p.b) === "Worker").length, 2);
  assert.ok(pairs.some((p) => p.how === "reattach" && p.a.endKey === "L:shop" && p.b.endKey === "L:api"));
  const r = check(d.toJSON());
  assert.match(r.transitions[0].notes.join(" "), /zoom anchors on rectangle "Shop"/);
});

test("check catches overflowing labels, overlaps and arrows through boxes", () => {
  const d = new Deck(), f = d.frame("Bad");
  const a = f.box("Very long label text here", { x: 100, y: 100, w: 100 });
  f.box("Overlap", { x: 150, y: 120 });
  const l = f.box("Left", { x: 100, y: 500 }), m = f.box("Middle", { x: 500, y: 500 }), r = f.box("Right", { x: 900, y: 500 });
  f.arrow(l, r);
  const rep = check(d.toJSON()), msgs = rep.slides[0].issues.map((i) => i.msg).join("\n");
  assert.match(msgs, /doesn't fit/); assert.match(msgs, /overlaps/); assert.match(msgs, /passes through rectangle "Middle"/);
  assert.ok(rep.errors >= 2);
});

test("the Snapline example checks clean", () => {
  const data = JSON.parse(readFileSync(new URL("../examples/snapline/snapline.excalidraw", import.meta.url), "utf8"));
  const r = check(data);
  assert.equal(r.slides.length, 10);
  assert.equal(r.errors, 0); assert.equal(r.warnings, 0);
});

test("customData keys match unlabelled shapes across slides, and [drift] is a tag", () => {
  assert.equal(parseFrameName("02 Agenda [drift slow]").drift, true);
  const d = new Deck();
  d.frame("a").background("#2fa58a", { grid: 80 });
  d.frame("b").background("#1971c2", { grid: 80 });
  const s = loadScene(d.toJSON());
  assert.equal(s.slides[0].items[0].key, "K:background");
  assert.equal(s.slides[0].items[0].grid, 80);
  const pairs = match(s.slides[0], s.slides[1]);
  assert.equal(pairs.length, 1); assert.equal(pairs[0].how, "key");
});

test("a frame view scales the slide up around part of it, and check treats it as a camera move", () => {
  const d = new Deck();
  const draw = (f) => { const a = f.box("Edge", { x: 100, y: 100, w: 200, h: 100 }); const b = f.box("Core", { x: 500, y: 100, w: 200, h: 100 }); f.arrow(a, b); };
  draw(d.frame("whole")); draw(d.frame("close", { view: [0, 0, 800, 450] }));
  const s = loadScene(d.toJSON()), core = s.slides[1].items.find((i) => i.label?.text === "Core");
  assert.deepEqual([core.x, core.y, core.w, core.h], [1000, 200, 400, 200]);
  assert.equal(core.label.fs, 40);
  assert.deepEqual(s.slides[1].view, [0, 0, 800, 450]);
  const r = check(d.toJSON());
  assert.equal(r.errors + r.warnings, 0);
  assert.match(r.transitions[0].notes.join(), /camera moves in/);
  assert.deepEqual(r.transitions[0].morph, []);
});

test("board cards turn to colour once covered and stay that way", () => {
  const d = new Deck();
  const board = d.board({ title: "Agenda", topics: ["One", "Two", "Three"] });
  const frames = board.tour();
  assert.equal(frames.length, 5);
  const s = loadScene(d.toJSON());
  const fill = (slide, label) => s.slides[slide].items.find((i) => i.label?.text === label).bg;
  assert.equal(fill(0, "One"), fill(0, "Two"), "all grey at first");
  assert.notEqual(fill(1, "One"), fill(0, "One"), "focused card is in colour");
  assert.equal(fill(2, "One"), fill(1, "One"), "and stays in colour");
  assert.equal(fill(2, "Three"), fill(0, "Three"), "later cards still grey");
  assert.ok(s.slides.slice(1, 4).every((sl) => sl.view && sl.drift));
  const r = check(d.toJSON());
  assert.equal(r.errors + r.warnings, 0);
});

test("board moves are slow unless told otherwise, and tour() passes its options to every slide", () => {
  const speeds = (d) => loadScene(d.toJSON()).slides.map((s) => s.speed);
  const d1 = new Deck();
  d1.board({ topics: ["One", "Two"] }).tour();
  assert.deepEqual(speeds(d1), [1, 1.6, 1.6, 1.6], "board moves default to slow");

  const d2 = new Deck();
  const b2 = d2.board({ topics: ["One", "Two"] });
  b2.overview(); b2.focus(0, { speed: "normal" }); b2.focus(1, { speed: 0.8 });
  assert.deepEqual(speeds(d2), [1, 1, 0.8], "normal overrides the board's slow default");

  const d3 = new Deck();
  const b3 = d3.board({ topics: ["One", "Two", "Three"] });
  const frames = b3.tour({ name: "Agenda", at: [5000, 5000], speed: "fast", transition: "camera", appear: "pop", drift: false, mark: false });
  const s = loadScene(d3.toJSON()).slides;
  assert.equal(frames.length, 5);
  assert.deepEqual(s.map((x) => x.speed), [0.6, 0.6, 0.6, 0.6, 0.6]);
  assert.deepEqual(s.map((x) => x.mode), Array(5).fill("camera"));
  assert.deepEqual(s.map((x) => x.appear), Array(5).fill("pop"));
  assert.ok(s.every((x) => !x.drift), "drift: false reaches every slide");
  assert.deepEqual(s.map((x) => x.title), ["Agenda", "One", "Two", "Three", "Overview"], "name is for the first slide only");
  assert.deepEqual([frames[0].x, frames[0].y], [5000, 5000]);
  assert.ok(frames.slice(1).every((f) => f.x !== 5000 || f.y !== 5000), "at is for the first slide only");
  assert.equal(b3.visited.size, 0, "mark: false reaches the focus slides");

  const d4 = new Deck();
  d4.board({ topics: ["One", "Two"] }).tour({ zoom: true, speed: 0.8 });
  const z = loadScene(d4.toJSON()).slides;
  assert.deepEqual(z.map((x) => x.speed), [0.8, 0.8, 0.8, 0.8]);
  assert.ok(z[1].view && z[2].view && !z[3].view, "zoom: true still zooms, and the closing overview has no view");
});

test("board cards can be a picture, words or both, and boards can sit on the deck's own background", () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const d = new Deck();
  const board = d.board({ background: "none", title: "Agenda", topics: [{ name: "Picture only", image: png }, { title: "Both", image: png }, "Words only"] });
  board.overview(); board.focus(0);
  const data = d.toJSON(), s = loadScene(data);
  assert.ok(!s.slides[0].items.some((i) => i.key === "K:background"), "no background");
  assert.equal(s.slides[0].items.find((i) => i.text?.text === "Agenda").stroke, "#1e1e1e", "dark text on a white deck");
  assert.equal(s.slides[1].title, "Picture only");
  const card = (sl, n) => s.slides[sl].items.find((i) => i.key === `K:board card ${n}`);
  assert.ok(card(0, 1) && !card(0, 1).label, "picture-only card has no label");
  assert.equal(match(s.slides[0], s.slides[1]).find((p) => p.a === card(0, 1)).b, card(1, 1), "and still morphs");
  assert.equal(card(0, 2).round, false, "clean cards are square");
  assert.throws(() => d.board({ topics: [{ color: "red" }] }), /title, an image, or both/);
  assert.equal(check(data).errors, 0);
});

test("depth and series in customData make the deck's outline; nothing is inferred from names", () => {
  const d = new Deck();
  d.frame("Agenda");
  d.frame("Section A", { depth: 1 });
  for (const n of [1, 2, 3]) d.frame(`Build ${n}`, { depth: 2, series: "build" });
  d.frame("Aside", { depth: 2 });
  d.frame("Agenda");
  d.frame("Section B", { depth: 1 });
  d.frame("Deep", { depth: 3 }); // two levels below its parent: still its child, one level in
  const json = d.toJSON();
  assert.deepEqual(json.elements.filter((e) => e.type === "frame").map((f) => f.customData?.excalideck ?? null),
    [null, { depth: 1 }, { depth: 2, series: "build" }, { depth: 2, series: "build" }, { depth: 2, series: "build" }, { depth: 2 }, null, { depth: 1 }, { depth: 3 }]);
  const { slides } = loadScene(json), o = outline(slides);
  const shape = (ns) => ns.map((n) => [slides[n.steps[0]].title, n.level, n.series, n.steps.length, shape(n.kids)]);
  assert.deepEqual(shape(o.roots), [
    ["Agenda", 0, null, 1, [["Section A", 1, null, 1, [["Build 1", 2, "build", 3, []], ["Aside", 2, null, 1, []]]]]],
    ["Agenda", 0, null, 1, [["Section B", 1, null, 1, [["Deep", 2, null, 1, []]]]]],
  ]);
  assert.deepEqual(o.split, []);
  // The same titles in a deck without metadata are a flat list: no guessing.
  assert.deepEqual(outline(loadScene({ elements: json.elements.map(({ customData, ...e }) => e) }).slides).roots.map((n) => n.level), Array(9).fill(0));
  for (const bad of [-1, 1.5, "1"]) assert.throws(() => new Deck().frame("x", { depth: bad }), /depth/);
  for (const bad of ["", 3]) assert.throws(() => new Deck().frame("x", { series: bad }), /series/);
});

test("check warns about a series that starts again, and about metadata it can't use", () => {
  const frame = (id, x, excalideck) => ({ id, type: "frame", x, y: 0, width: 800, height: 450, name: `0${x / 1000 + 1} ${id}`, customData: { excalideck } });
  const r = check({ elements: [frame("A", 0, { series: "s" }), frame("B", 1000, { series: "s" }), frame("C", 2000, {}),
    frame("D", 3000, { series: "s" }), frame("E", 4000, { depth: -1, series: "" })] });
  const msgs = r.slides.map((s) => s.issues.map((i) => i.msg));
  assert.deepEqual(msgs.slice(0, 3), [[], [], []]);
  assert.match(msgs[3][0], /series "s" starts again here/);
  assert.match(msgs[4][0], /depth is -1/); assert.match(msgs[4][1], /series is ""/);
  assert.equal(r.warnings, 3);
});

test("delay is saved by the builder, 0 included, and read into the scene", () => {
  const d = new Deck();
  const f = d.frame("Bullets");
  const a = f.box("First", { x: 100, y: 100, delay: 0 }), b = f.box("Second", { x: 400, y: 100, delay: 500 });
  f.text("Note", { x: 100, y: 300, delay: 1500, order: 2 });
  f.text("Plain", { x: 400, y: 300 });
  f.arrow(a, b, { delay: 250 });
  const els = d.toJSON().elements, cd = (pred) => els.find(pred).customData?.excalideck;
  assert.deepEqual(cd((e) => e.type === "rectangle" && e.x === f.x + 100), { delay: 0 });
  assert.deepEqual(cd((e) => e.text === "Note"), { order: 2, delay: 1500 });
  assert.equal(cd((e) => e.text === "Plain"), undefined);
  assert.deepEqual(cd((e) => e.type === "arrow"), { delay: 250 });
  const items = loadScene(d.toJSON()).slides[0].items;
  assert.deepEqual(items.map((i) => i.delay), [0, 500, 1500, undefined, 250]);
  for (const bad of ["500", -200, NaN, Infinity]) assert.throws(() => new Deck().frame("x").text("t", { delay: bad }), /delay/);
  assert.throws(() => new Deck().frame("x").arrow(a, b, { delay: -1 }), /delay/);
  // by hand in Excalidraw: a bad delay is ignored, and check says so
  for (const delay of ["500", -200]) {
    const data = { elements: [{ id: "t", type: "text", x: 0, y: 0, width: 50, height: 25, text: "x", customData: { excalideck: { delay } } }] };
    assert.equal(loadScene(data).slides[0].items[0].delay, undefined);
    const r = check(data);
    assert.equal(r.warnings, 1); assert.match(r.slides[0].issues[0].msg, new RegExp(`delay is ${JSON.stringify(delay)}, so it's ignored`));
  }
});
