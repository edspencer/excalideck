import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Deck } from "../lib/excalideck.mjs";
import { loadScene, match, parseFrameName, textWidth } from "../src/scene.js";
import { check } from "../src/check.js";

test("frame names carry order and transition tags", () => {
  const p = parseFrameName("03 Opening the box [zoom pop slow]");
  assert.equal(p.num, 3); assert.equal(p.title, "Opening the box");
  assert.equal(p.mode, "zoom"); assert.equal(p.appear, "pop"); assert.equal(p.speed, 1.6);
  assert.deepEqual(parseFrameName("Intro [wobble]").unknownTags, ["wobble"]);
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
