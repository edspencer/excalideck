// The agenda as settings: the format, the five styles, the hand-drawn board kept as "drawing", and what the player
// is told so its marks follow the run. Neutral decks only: the bundled board example, and small decks written here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { convert } from "../src/deck/convert.js";
import { compileDeck, toExcalidrawScene } from "../src/deck/compile.js";
import { parseDeck, printDeck } from "../src/deck/deck.js";
import { setPrecision } from "../src/deck/format.js";
import { agendaPlan, agendaStates, STYLE_IDS, STYLES } from "../src/deck/agenda.js";
import { toSettings, setStyle, setWalk, setReturn, setSection, setTitle, setBackground, setFooter } from "../src/deck/agenda-edit.js";
import { contrast } from "../src/deck/agenda-styles.js";
import { addSection } from "../src/deck/structure.js";
import { check } from "../src/check.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
setPrecision(15);
const boardFiles = printDeck(convert(JSON.parse(readFileSync(join(ROOT, "examples/board/board.excalidraw"), "utf8"))).deck);
const NAMES = ["Getting started", "How it works", "What can go wrong", "A worked example", "Measuring it", "What we changed", "Questions people ask", "Where next"];
/** n sections; section k has sizes[k] slides */
function deck(head, sizes, extra = {}) {
  const files = { "slides/intro.exd": 'slide "Intro"\ntext t "A talk" 64,44 fs=72\n' };
  let man = `excalideck 1\nsize 1600x900\nbackground #ffffff\n\n${head}\n`, order = "\nintro\n";
  sizes.forEach((m, k) => {
    const id = `s${k + 1}`; man += `  section ${id} ${JSON.stringify(NAMES[k])}${extra[id] ? " " + extra[id] : ""}\n`; order += `section ${id}\n`;
    for (let j = 0; j < m; j++) { order += `  ${id}-${j + 1}\n`; files[`slides/${id}-${j + 1}.exd`] = `slide "${NAMES[k]} ${j + 1}"\nrect a "Part" 200,300 400x200\n`; }
  });
  files["deck.exd"] = man + order;
  return files;
}
const lines = (files) => files["deck.exd"].split("\n");
const changed = (a, b) => { const A = lines(printDeck(a)), B = lines(printDeck(b)); return [...A.filter((x) => !B.includes(x)), ...B.filter((x) => !A.includes(x))]; };

test("settings print back as written, and defaults are left out", () => {
  const f = deck('agenda route "Plan"\n  walk s1 s3\n  return never\n  route even\n  background #1d3a5f\n  footer "Ask \\"why\\" any time"', [2, 0, 6], { s2: "picture=none return=yes skip", s3: "off" });
  assert.equal(printDeck(parseDeck(f))["deck.exd"], f["deck.exd"]);
  const bare = deck("agenda spotlight", [2, 3]);
  const d = parseDeck(bare);
  assert.equal(printDeck(d)["deck.exd"], bare["deck.exd"]);
  assert.equal(d.agenda.style, "spotlight");
  assert.equal(d.agenda.walk, undefined); assert.equal(d.agenda.ret, undefined);
});

test("every style compiles, with 1, 3, 5 and 8 sections, an empty one and no pictures", () => {
  for (const style of STYLE_IDS.filter((s) => s !== "drawing")) for (const n of [1, 3, 5, 8]) {
    const sizes = Array.from({ length: n }, (_, k) => (k === 1 ? 0 : 1 + k)), extra = { s1: "picture=none" };
    const d = parseDeck(deck(`agenda ${style}\n  walk`, sizes, extra)), S = compileDeck(d);
    assert.equal(S.filter((s) => s.phase === "walk").length, n, `${style} ${n}: a press per item`);
    assert.equal(S.filter((s) => s.aside).length, n + 1, `${style} ${n}: an A agenda per section, and one for anywhere`);
    assert.equal(S.filter((s) => s.enter).length, n, `${style} ${n}: a title card per section`);
    assert.ok(S.every((s) => s.aside || s.raw || s.elements), `${style} ${n}`);
    const scene = toExcalidrawScene(d, { slides: S });
    const gotos = scene.elements.filter((e) => e.customData?.excalideck?.goto);
    assert.ok(gotos.length >= n, `${style} ${n}: each item links to its section`);
  }
});

test("a background and a footer: every style, any colour, 1 to 8 sections; without them, nothing changes", () => {
  assert.throws(() => parseDeck(deck("agenda camera\n  background blue", [1])), /colour like/);
  assert.throws(() => parseDeck(deck("agenda camera\n  footer Hello", [1])), /in quotes/);
  const C = (n, o) => ({ title: "Agenda", n, opt: true, cards: NAMES.slice(0, n).map((title, k) => ({ id: `s${k}`, k, title, n: k + 1, pic: null })), ...o });
  const states = (n) => { const S = agendaStates({ cards: C(n).cards, picks: C(n).cards.map((c) => c.k), returnsAfter: () => true }); return [...S.opening, S.back(n - 1), S.enter(0), S.aside(0), S.aside(null)]; };
  const over = (top, under, op) => "#" + [1, 3, 5].map((i) => { const a = parseInt(under.slice(i, i + 2), 16), b = parseInt(top.slice(i, i + 2), 16); return Math.round(a + (b - a) * op).toString(16).padStart(2, "0"); }).join("");
  for (const st of Object.values(STYLES)) for (const n of [1, 3, 5, 8]) for (const s of states(n)) {
    const els = (c) => { const r = st.render(c, s); return r.els || r; };
    assert.deepEqual(els(C(n, { background: st.bg })), els(C(n)), `${st.id}: the style's own colour is the same as none`);
    for (const background of ["#ffffff", "#000000", "#777777", "#ffd84d", "#2fa58a", "#c0392b", "#1d3a5f"].filter((c) => c !== st.bg)) {
      const E = els(C(n, { background, footer: "Questions any time" })), at = `${st.id} ${n} ${s.phase} ${background}`;
      assert.equal(E.find((e) => e.id === "ag-background").backgroundColor, background, at);
      const foot = E.filter((e) => e.text === "Questions any time");
      if (["full", "back", "aside"].includes(s.phase)) { // the footer: there, on the slide, and clear of everything else
        assert.equal(foot.length, 1, at); const f = foot[0]; assert.ok(f.y + f.height <= 900, at);
        for (const e of E) if (e !== f && e.id !== "ag-background" && e.opacity) assert.ok(e.y + e.height <= f.y + 1 || e.y >= f.y + f.height, `${at}: ${e.id} is on the footer`);
      }
      if (s.phase === "walk") assert.equal(foot.length, 0, at);
      // text that sits straight on the background (every style's, but for what's on a card, a pill or a bar)
      const boxes = E.filter((e) => e.type !== "text" && e.type !== "line" && e.id !== "ag-background" && !/^#.{6}0|transparent/.test(e.backgroundColor));
      for (const t of E.filter((e) => e.type === "text" && e.opacity)) {
        const x = t.x + t.width / 2, y = t.y + t.height / 2;
        if (boxes.some((b) => x > b.x && x < b.x + b.width && y > b.y && y < b.y + b.height)) continue;
        assert.ok(contrast(over(t.strokeColor.slice(0, 7), background, t.opacity / 100), background) >= 3, `${at}: "${t.text}" can't be read`);
      }
    }
  }
});

test("Camera board: the card the camera is on lights up, and Next is on a pill that comes and goes with it", () => {
  const S = compileDeck(parseDeck(deck("agenda camera\n  walk", [2, 6, 1]))), find = (s, re) => s.raw.find((e) => re.test(e.id));
  S.filter((s) => s.phase === "walk").forEach((s, k) => [1, 2, 3].forEach((c) => {
    const lit = find(s, new RegExp(`^ag-cam-s${c}-card$`));
    assert.equal(lit.strokeColor, c === k + 1 ? "#ffffff" : "#ffffff8c"); assert.equal(lit.backgroundColor, c === k + 1 ? "#00000000" : "#00000033");
  }));
  const back = S.find((s) => s.phase === "back"), pill = (c) => find(back, new RegExp(`^ag-cam-s${c}-next-pill$`));
  assert.equal(pill(3).opacity, 100); assert.equal(pill(1).opacity, 0);
  // white words over a picture, however pale: a card in colour has the darker strip, and a backing for its number
  const next = (part) => find(back, new RegExp(`^ag-cam-s3-${part}$`));
  assert.equal(next("band").backgroundColor, "#00000080"); assert.equal(next("numback").opacity, 100);
  const early = (part) => find(back, new RegExp(`^ag-cam-s1-${part}$`)).customData.excalideck.alt;
  assert.equal(early("numback").todo.opacity, 0, "a grey card has none");
  for (const part of ["next-pill", "next-"]) { const e = back.raw.find((x) => x.id.startsWith(`ag-cam-s1-${part}`)); assert.equal(e.customData.excalideck.alt.next.opacity, 100); }
});

test("the plan: picks, returns (auto at five slides), off and skip", () => {
  const d = parseDeck(deck("agenda spotlight\n  walk s2", [2, 5, 3, 1], { s3: "return=yes", s4: "off skip" }));
  const p = agendaPlan(d);
  assert.deepEqual(p.cards.map((c) => c.id), ["s1", "s2", "s3"]);
  assert.deepEqual(p.picks, [1]);
  assert.deepEqual([0, 1, 2].map(p.returnsAfter), [false, true, false]); // s2 has 5; s3 is the last card
  assert.ok(p.sections.find((s) => s.id === "s4").off && p.sections.find((s) => s.id === "s4").skip);
  const S = compileDeck(d);
  assert.equal(S.filter((s) => s.phase === "back").length, 1);
  assert.ok(S.filter((s) => s.section === "s4").every((s) => s.skip), "a skipped section's slides say so");
  assert.ok(!S.some((s) => s.enter && s.section === "s4"), "off the agenda: no title card");
});

test("each setting is one small change to deck.exd", () => {
  const d = parseDeck(deck("agenda spotlight\n  walk", [2, 3, 1]));
  assert.deepEqual(changed(d, setStyle(d, "cards").deck), ["agenda spotlight", "agenda cards"]);
  assert.deepEqual(changed(d, setWalk(d, ["s1", "s3"]).deck), ["  walk", "  walk s1 s3"]);
  assert.deepEqual(changed(d, setWalk(d, null).deck), ["  walk"]);
  assert.deepEqual(changed(d, setReturn(d, "always").deck), ["  return always"]);
  assert.deepEqual(changed(d, setTitle(d, "Our plan").deck), ["agenda spotlight", 'agenda spotlight "Our plan"']);
  assert.deepEqual(changed(d, setSection(d, "s2", { skip: true }).deck), ['  section s2 "How it works"', '  section s2 "How it works" skip']);
  assert.deepEqual(changed(d, setSection(d, "s2", { ret: "no", picture: "s2-3" }).deck), ['  section s2 "How it works"', '  section s2 "How it works" picture=s2-3 return=no']);
  assert.deepEqual(changed(d, setBackground(d, "#1d3a5f").deck), ["  background #1d3a5f"]);
  assert.deepEqual(changed(d, setFooter(d, "Questions any time").deck), ['  footer "Questions any time"']);
  for (const back of [setBackground(setBackground(d, "#1d3a5f").deck, null), setFooter(setFooter(d, "Hello").deck, "")]) assert.deepEqual(changed(d, back.deck), []);
  const added = addSection(d, { at: d.order.length });
  assert.ok(lines(printDeck(added.deck)).includes(`section ${added.id}`));
});

test("a board arranged by hand in ways settings can't say stays as it is", () => {
  const legacy = parseDeck(boardFiles);
  assert.equal(printDeck(legacy)["deck.exd"], boardFiles["deck.exd"], "an older deck still parses and prints as it was");
  assert.throws(() => toSettings(legacy), /arranged by hand/);
  assert.throws(() => setStyle(legacy, "spotlight"), /arranged by hand/);
});

// the bundled board with the running order a converted talk has: the walk-through, then each section with a return
const regular = () => {
  const f = { ...boardFiles }, [head] = f["deck.exd"].split("\noverview");
  const ids = ["where-we-are", "what-s-driving", "the-hidden-risks", "what-could", "what-to-do-next"];
  f["deck.exd"] = head + "\noverview [rise drift] series=agenda\n" + ids.map((id) => `focus ${id} [drift] series=agenda\n`).join("") + "overview [drift] series=agenda\n"
    + ids.map((id, k) => `zoom ${id} [drift]\n  the-hidden-risks\n${k < 4 ? "  overview [fade drift]\n" : ""}`).join("");
  return parseDeck(f);
};
test("a hand-drawn board: untouched, it stays as it was; as settings it compiles the same; back from a built-in style, exactly", () => {
  const legacy = regular();
  const before = compileDeck(legacy), sig = (S) => JSON.stringify(S.map((s) => [s.key, s.title, s.tags, s.depth, s.series, s.w, s.h, s.elements]));
  const settings = toSettings(legacy).deck;
  assert.equal(settings.agenda.style, "drawing");
  assert.equal(sig(compileDeck(settings)), sig(before));
  const spot = setStyle(legacy, "spotlight").deck;
  assert.ok(compileDeck(spot).some((s) => s.raw), "the built-in style draws the agenda");
  const back = setStyle(spot, "drawing").deck;
  assert.equal(sig(compileDeck(back)), sig(before), "the drawing comes back exactly");
  assert.deepEqual(changed(spot, back).map((l) => l.split(" ").slice(0, 2).join(" ")), ["agenda spotlight", "agenda drawing"]);
});

test("the player is told what it needs for honest marks", () => {
  const d = parseDeck(deck("agenda cards\n  walk", [2, 0, 3]));
  const scene = toExcalidrawScene(d), frames = scene.elements.filter((e) => e.type === "frame").map((f) => f.customData?.excalideck ?? {});
  const last = frames.filter((f) => f.last).map((f) => f.section);
  assert.deepEqual(last, ["s1", "s2", "s3"], "each section's last slide (an empty one: its title card)");
  assert.ok(frames.filter((f) => !f.aside).every((f) => f.agenda), "A goes somewhere from every slide");
  const alts = scene.elements.filter((e) => e.customData?.excalideck?.alt);
  assert.ok(alts.length && alts.every((e) => ["done", "todo", "next"].every((m) => m in e.customData.excalideck.alt)));
});

test("check: a zoomed agenda slide drawn through the camera isn't 'sticking out'; a real slide still is", () => {
  const f = printDeck(regular()), slide = "slides/the-hidden-risks.exd";
  const [pic, ...steps] = f[slide].split(/^(?=step\b)/m);
  const legacy = parseDeck({ ...f, [slide]: pic.trimEnd() + '\nrect off "Off" 1500,800 300x200\n\n' + steps.join("") });
  const scene = toExcalidrawScene(legacy), frames = scene.elements.filter((e) => e.type === "frame");
  assert.ok(frames.some((f) => f.customData?.excalideck?.zoomed), "the focus and zoom slides say so");
  const r = check(scene), out = r.slides.filter((s) => s.issues.some((i) => /sticks out/.test(i.msg)));
  assert.ok(out.length >= 1, "the slide with a box off its edge still says so");
  const zoomed = new Set(frames.filter((f) => f.customData?.excalideck?.zoomed).map((f) => f.name));
  assert.ok(out.every((s) => !zoomed.has(s.name)), "no zoomed slide does");
});
