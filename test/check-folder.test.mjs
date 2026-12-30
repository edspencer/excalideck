// `excalideck check` on a deck folder: which file a slide is from, the agenda slides it makes itself, --slide and --since.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { convert } from "../src/deck/convert.js";
import { writeDeck } from "../src/deck/node.js";
import { parseDeck } from "../src/deck/deck.js";
import { compileDeck } from "../src/deck/compile.js";
import { agendaPlan } from "../src/deck/agenda.js";
import { blockEnd } from "../src/deck/structure.js";
import { AGENDA_STYLES } from "../src/deck/deck.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const cli = (...args) => { const r = spawnSync(process.execPath, [join(root, "bin/excalideck"), "check", ...args], { encoding: "utf8" }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const json = (...args) => JSON.parse(cli(...args, "--json").out);
const FILES = {
  "deck.exd": 'excalideck 1\nsize 1600x900\nbackground #ffffff\n\nagenda spotlight "Today"\n  section a "Ordering"\n  section b "Packing"\n\nopening\nsection a\n  flow\n  flow:2\nsection b\n  pack\n  tight\nclosing\n',
  "slides/opening.exd": 'slide "Hello"\ntext t "Hello" 600,400 fs=64\n',
  "slides/flow.exd": 'slide "Flow"\nrect web "Shop" 200,400 200x100\nrect api "Orders" 700,400 200x100\narrow a1 408,450 pts=284,0 from=web to=api\n\nstep "Flow, moved"\n~ api 1000,400\n~ a1 pts=584,0\n',
  "slides/pack.exd": 'slide "Flow"\nrect web "Shop" 200,200 200x100\nrect api "Orders" 700,200 200x100\n',
  "slides/tight.exd": 'slide "Tight"\nrect api "Orders" 700,300 200x100\nrect x "A label that is far too long" 300,300 100x60\n',
  "slides/closing.exd": 'slide "Questions?" [fade]\ntext t "Questions?" 600,400 fs=64\n',
};
function folder(files = FILES) {
  const dir = join(mkdtempSync(join(tmpdir(), "xd-check-")), "t.deck");
  for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); }
  return dir;
}
const edit = (dir, p, a, b) => { const f = join(dir, p), t = readFileSync(f, "utf8"); assert.ok(t.includes(a)); writeFileSync(f, t.replace(a, b)); };
const copy = (dir) => { const to = join(mkdtempSync(join(tmpdir(), "xd-was-")), "was.deck"); cpSync(dir, to, { recursive: true }); return to; };

test("each slide says its file and step, and the agenda's own slides aren't checked, in every built-in style", () => {
  const dir = folder(), { out, code } = cli(dir);
  assert.equal(code, 1);
  assert.match(out, /Flow, moved {2}\[morph \+ fade\] {2}2 boxes {2}slides\/flow\.exd step 2 {2}✓/);
  assert.match(out, /Ordering .*made from the agenda in deck\.exd\n/);
  assert.match(out, /\n1 error, 0 warnings\n$/);
  for (const style of AGENDA_STYLES.filter((s) => s !== "drawing")) {
    const d = folder({ ...FILES, "deck.exd": FILES["deck.exd"].replace("spotlight", style) }), r = json(d);
    assert.deepEqual([r.errors, r.warnings], [1, 0], style);
    assert.ok(r.slides.some((s) => s.agenda), style);
  }
});

test("an agenda drawn by hand is checked once, in its own file", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "xd-check-")), "board.deck");
  writeDeck(dir, convert(JSON.parse(readFileSync(join(root, "examples/board/board.excalidraw"), "utf8"))).deck);
  const r = json(dir);
  assert.equal(r.slides.filter((s) => !s.agenda && /board/.test(s.file)).length, 1);
  assert.ok(r.slides.some((s) => s.agenda));
});

test("--slide: by number, name, step or path, with the transitions either side", () => {
  const dir = folder(), n = json(dir).slides.find((s) => s.file === "slides/flow.exd" && s.step === 2).index;
  for (const which of [String(n), "flow:2"]) {
    const r = json(dir, "--slide", which);
    assert.deepEqual([r.slides.map((s) => s.index), r.transitions.map((t) => [t.from, t.to])], [[n], [[n - 1, n], [n, n + 1]]]);
  }
  for (const which of ["flow", "slides/flow.exd"]) assert.equal(json(dir, "--slide", which).slides.length, 2);
  assert.equal(cli(dir, "--slide", "flow").code, 0, "another slide's error doesn't count");
  assert.equal(cli(dir, "--slide", "tight").code, 1);
  for (const which of ["0", "99", "nope", "flow:9"]) { const r = cli(dir, "--slide", which); assert.equal(r.code, 2, which); assert.match(r.err, /there's no slide/); }
});

test("--since: nothing, then a new problem and a fixed one", () => {
  const dir = folder(), was = copy(dir);
  assert.match(cli(dir, "--since", was).out, /^Nothing that check looks at has changed\.\n\n0 new errors, 0 new warnings\n$/);
  assert.equal(cli(dir, "--since", was).code, 0, "the old error isn't counted");

  edit(dir, "slides/tight.exd", "100x60", "400x60");
  edit(dir, "slides/pack.exd", "Orders\" 700,200 200x100", "Orders desk\" 700,200 60x100");
  const r = json(dir, "--since", was), at = (f) => r.slides.find((s) => s.file === f);
  assert.deepEqual([r.errors, at("slides/tight.exd").issues.length, at("slides/tight.exd").fixed.length, at("slides/pack.exd").issues.length], [1, 0, 1, 1]);
  const { out, code } = cli(dir, "--since", was);
  assert.equal(code, 1);
  assert.match(out, /✓ gone: label of rectangle "A label that is far too long"/);
  assert.match(out, /✗ new: label of rectangle "Orders desk"/);
});

test("--since: a slide added in the middle doesn't make the later ones look new, and a removed one is named", () => {
  const dir = folder(), was = copy(dir);
  edit(dir, "deck.exd", "  flow\n", "  extra\n  flow\n"); edit(dir, "deck.exd", "  tight\n", "");
  writeFileSync(join(dir, "slides/extra.exd"), 'slide "Extra"\nrect web "Shop" 200,400 200x100\n');
  const r = json(dir, "--since", was);
  assert.deepEqual(r.slides.filter((s) => !s.agenda).map((s) => [s.file, s.added]), [["slides/extra.exd", true]]);
  assert.deepEqual(r.removed.map((s) => s.file), ["slides/tight.exd"]);
  assert.match(cli(dir, "--since", was).out, /removed: Tight {2}slides\/tight\.exd, which was slide \d+/);
});

test("--since: a box reworded on one slide and not the next stops moving, and it says so", () => {
  const files = { ...FILES, "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\nflow\npack\n" }, dir = folder(files), was = copy(dir);
  edit(dir, "slides/flow.exd", '"Shop"', '"Web shop"');
  const [t] = json(dir, "--since", was).transitions;
  assert.ok(t.exit.some((x) => /"Web shop"/.test(x)) && t.enter.some((x) => /"Shop"/.test(x)));
});

test("an indented section stops where the indent does; a flat one runs to the next section, as before", () => {
  const plan = (order) => { const d = parseDeck({ ...FILES, "deck.exd": FILES["deck.exd"].replace(/opening[^]*/, order) }); return [d, agendaPlan(d).cards.map((c) => c.n)]; };
  const [nested, a] = plan("opening\nsection a\n  flow\nsection b\n  pack\n  tight\nclosing\n");
  assert.deepEqual(a, [1, 2]);
  const S = compileDeck(nested);
  assert.equal(S.find((s) => s.key === "closing").section, undefined);
  assert.ok(S.find((s) => s.key === "tight").last, "the section is done at its own last slide");
  assert.equal(blockEnd(nested.order, 3), 6);
  assert.deepEqual(plan("opening\nsection a\nflow\nsection b\npack\ntight\nclosing\n")[1], [1, 3]);
});

test("a zoom with nothing to zoom into is marked as the warning it's counted as", () => {
  const dir = folder({ ...FILES, "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\nflow\npack\n" }), was = copy(dir);
  edit(dir, "slides/pack.exd", 'slide "Flow"', 'slide "Flow" [zoom]');
  assert.match(cli(dir).out, /! zoom found no shape[^]*0 errors, 1 warning\n$/);
  assert.match(cli(dir, "--since", was).out, /\(was morph \+ fade\)\n {6}! new: zoom found no shape[^]*0 new errors, 1 new warning\n$/);
});
