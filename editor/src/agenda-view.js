// What the agenda page shows, worked out from the deck as compiled: the board (the agenda's "whole agenda" frame), where
// each card sits on it, and short runs of frames for the style previews and Play. Nothing here is stored.
import { compileDeck, toExcalidrawScene, slideElements } from "../../src/deck/compile.js";
import { agendaPlan } from "../../src/deck/agenda.js";
import { setStyle } from "../../src/deck/agenda-edit.js";

/** The frame that shows the whole agenda: the end of the opening. */
export const boardFrame = (slides) => { const i = slides.findIndex((s) => s.phase === "full"); return i >= 0 ? i : slides.findIndex((s) => s.generated); };

/**
 * Where each card is on frame `i`, in the frame's own units: [{ id, x, y, w, h }] (id "title" for the agenda's title).
 * A built-in style marks its cards' shapes (`hit`); a drawing links its cards and their images to sections.
 */
export function hitsOf(deck, slides, i) {
  const s = slides[i]; if (!s) return [];
  const els = s.raw ?? slideElements(deck, s);
  const idOf = (e) => (s.raw ? e.customData?.excalideck?.hit ?? null : s.hitById?.get(e.id) ?? null);
  const v = s.raw && s.view ? s.view : null, k = v ? s.w / v[2] : 1;
  const boxes = new Map();
  for (const e of els) {
    const id = idOf(e); if (!id || e.isDeleted) continue;
    let x = e.x, y = e.y, w = e.width, h = e.height;
    if (v) { x = (x - v[0]) * k; y = (y - v[1]) * k; w *= k; h *= k; }
    const b = boxes.get(id);
    if (!b) boxes.set(id, { id, x, y, w, h });
    else if (!s.raw) { const x1 = Math.max(b.x + b.w, x + w), y1 = Math.max(b.y + b.h, y + h); b.x = Math.min(b.x, x); b.y = Math.min(b.y, y); b.w = x1 - b.x; b.h = y1 - b.y; }
  }
  return [...boxes.values()];
}

/** A scene of just these frames (no links between them), for a preview. */
export function sceneOf(deck, slides, idxs) {
  const sub = idxs.map((i) => ({ ...slides[i], agendaAt: undefined }));
  return toExcalidrawScene(deck, { slides: sub });
}

/** A style's preview: the deck in that style, a few of its frames in order. */
export function stylePreview(deck, styleId) {
  const d = deck.agenda?.style === styleId ? deck : setStyle(deck, styleId).deck;
  const slides = compileDeck(d), ph = (p) => slides.map((s, i) => (s.phase === p ? i : -1)).filter((i) => i >= 0);
  const idxs = [...ph("open"), ...ph("walk").slice(0, 3), ...ph("full"), ...ph("enter").slice(0, 1), ...ph("back").slice(0, 1)];
  return { scene: sceneOf(d, slides, idxs), n: idxs.length };
}

/** Play: the opening, into the first section, its first slide, and the first return with where it goes next. */
export function playRun(deck, slides) {
  const plan = agendaPlan(deck), title = (id) => `“${plan.cards.find((c) => c.id === id)?.title ?? id}”`;
  const steps = [];
  const cap = (s) => ({ open: "The agenda: it starts here", walk: `Walk-through: ${s.title}`, full: "The whole agenda", back: "Back to the agenda", enter: `Into ${title(s.section)}: its title card` }[s.phase] ?? s.title);
  slides.forEach((s, i) => { if (["open", "walk", "full"].includes(s.phase)) steps.push({ i, t: s.phase === "walk" ? 1900 : 2300, cap: cap(s) }); });
  const e0 = slides.findIndex((s) => s.phase === "enter");
  if (e0 >= 0) {
    steps.push({ i: e0, t: 2200, cap: cap(slides[e0]) });
    const first = slides.findIndex((s, j) => j > e0 && s.section === slides[e0].section && !s.generated);
    const c0 = plan.cards[0];
    if (first >= 0) steps.push({ i: first, t: 1600, cap: `${title(c0.id)} plays: ${c0.n} slide${c0.n === 1 ? "" : "s"}` });
    const b = slides.findIndex((s) => s.phase === "back");
    if (b >= 0) { steps.push({ i: b, t: 2800, cap: cap(slides[b]) }); if (slides[b + 1]?.phase === "enter") steps.push({ i: b + 1, t: 2200, cap: cap(slides[b + 1]) }); }
    else { const e1 = slides.findIndex((s, j) => j > e0 && s.phase === "enter"); if (e1 >= 0) steps.push({ i: e1, t: 2200, cap: `No return: straight into ${title(slides[e1].section)}` }); }
  }
  const idxs = [...new Set(steps.map((s) => s.i))];
  return { scene: sceneOf(deck, slides, idxs), steps: steps.map((s) => ({ ...s, f: idxs.indexOf(s.i) })) };
}
