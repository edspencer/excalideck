// Random edits, done the way Excalidraw does them, for the merge fuzz test. Neutral decks only.
import { parseDeck } from "../src/deck/deck.js";
import { openSlide, saveSlide } from "../src/deck/edit.js";

const files = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/^\n/, "")]));
export const DECK = files({
  "deck.exd": "excalideck 1\nsize 1600x900\nbackground #ffffff\n\nintro\nshop\nshop:2\nshop:3\nrecap\n",
  "styles.exd": "style box rect stroke=#1971c2 fill=#a5d8ff\n\ncomponent card 200x100\n  rect body \"Card\" .box 0,0 200x100\n  text note \"note\" 10,110\n",
  "slides/intro.exd": `
slide "Intro"
text title "Hello" 64,44 fs=48
rect one "One" .box 100,200 200x100
rect two "Two" .box 400,200 200x100
oval three "Three" 700,200 160x100
arrow link 300,250 pts=100,0 from=one to=two
`,
  "slides/shop.exd": `
slide "Shop"
rect web "Web" .box 100,100 200x100
rect api "API" .box 500,100 200x100
use card c1 100,400
text foot "Footer" 100,800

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
+ rect more "More" 900,500 200x100
`,
  "seeds.exd": "",
});

export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const COLOURS = ["#ffc9c9", "#b2f2bb", "#ffec99", "#d0bfff", "#a5d8ff"];
export const SKIP = (e) => e.id === "excalideck-slide" || e.containerId;

let fresh = 0;
/** One random edit, done the way Excalidraw would do it. Returns a description of what should survive. */
export function randomEdit(r, opened, els) {
  const shapes = els.filter((e) => !SKIP(e) && !e.isDeleted && !e.locked);
  const pick = () => shapes[Math.floor(r() * shapes.length)];
  const kind = Math.floor(r() * 6), e = pick();
  if (!e && kind !== 4) return null;
  switch (kind) {
    case 0: { const dx = Math.round(r() * 200 - 100), dy = Math.round(r() * 200 - 100); e.x += dx; e.y += dy; for (const t of els) if (t.containerId === e.id) { t.x += dx; t.y += dy; } return { k: "move", id: e.id, x: e.x }; }
    case 1: { if (["arrow", "line", "text", "freedraw"].includes(e.type)) return null; e.backgroundColor = COLOURS[Math.floor(r() * COLOURS.length)]; return { k: "fill", id: e.id, v: e.backgroundColor }; }
    case 2: { const t = e.type === "text" ? e : els.find((x) => x.containerId === e.id); if (!t) return null; t.text = t.originalText = "T" + Math.floor(r() * 1e6); return { k: "text", id: e.id, v: t.text }; }
    case 3: { e.isDeleted = true; for (const t of els) if (t.containerId === e.id) t.isDeleted = true; for (const t of els) if (t.boundElements) t.boundElements = t.boundElements.filter((b) => b.id !== e.id); return { k: "delete", id: e.id }; }
    case 4: {
      const like = opened.elements.find((x) => x.type === "rectangle" && x.id !== "excalideck-slide");
      const id = `Rz${++fresh}_Q`, text = "N" + fresh;
      const box = { ...structuredClone(like), id, x: Math.round(r() * 1200), y: Math.round(r() * 700), width: 120, height: 60, boundElements: [{ type: "text", id: id + "t" }], groupIds: [], seed: 5000 + fresh, frameId: like.frameId };
      const lab = { ...structuredClone(els.find((x) => x.containerId === like.id)), id: id + "t", containerId: id, text, originalText: text, isDeleted: false };
      const at = Math.floor(r() * (els.length - 1)) + 1; els.splice(at, 0, box, lab);
      return { k: "add", id, text };
    }
    case 5: { const i = els.indexOf(e), [x] = els.splice(i, 1); els.splice(1 + Math.floor(r() * (els.length - 1)), 0, x); return { k: "order", id: e.id }; }
  }
}
export function edits(r, opened, n) {
  const els = structuredClone(opened.elements), did = [];
  for (let i = 0; i < n; i++) { const d = randomEdit(r, opened, els); if (d) did.push(d); }
  return { els, did };
}

