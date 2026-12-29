// One slide in Excalidraw: the scene it opens as, and what saving it writes. Pure, around src/deck/edit.js.
import { openSlide, saveSlide, fromScene, componentOfRef } from "../../src/deck/edit.js";
import { saveScoped } from "../../src/deck/steps.js";
import { slideElements } from "../../src/deck/compile.js";
import { tagCopies, untagCopies, copyEdits, renameCanvas, keepWhole, keepBindings, followArrows } from "../../src/deck/components.js";

/** The canvas without the marks that make a component's copy select as one (see components.js). */
export const plainCanvas = (els) => untagCopies(els).elements;

export const PAGE = "__page";
const isPage = (e) => e.id === PAGE;

/** The white page under the slide: locked, at the back. It's the slide's edge, not a shape, and is never saved. */
export function page(w, h, bg) {
  return { id: PAGE, type: "rectangle", x: 0, y: 0, width: w, height: h, angle: 0, strokeColor: "#ced2da", backgroundColor: bg || "#ffffff",
    fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null,
    seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: true, index: "a0" };
}

/** Open slide `ref` ("slug", "slug:2", or the board's slug) as { opened, elements, files, size }. */
export function openScene(deck, ref) {
  const opened = openSlide(deck, ref);
  const frame = opened.elements.find((e) => e.type === "frame");
  const els = tagCopies(opened.elements.filter((e) => e.type !== "frame").map((e) => ({ ...e, frameId: null })), opened.origin, deck, ref);
  const size = [frame?.width ?? deck.size[0], frame?.height ?? deck.size[1]];
  return { opened, elements: [page(size[0], size[1], deck.background), ...els], files: opened.files, size };
}

/** A generated slide (an agenda slide), to look at: Excalidraw elements and files. */
export function generatedScene(deck, s) {
  const els = slideElements(deck, s).map((e) => ({ ...e, frameId: null }));
  const files = {};
  for (const e of els) if (e.fileId && deck.images.has(e.fileId)) { const im = deck.images.get(e.fileId); files[e.fileId] = { id: e.fileId, mimeType: im.mimeType, dataURL: im.dataURL, created: 1 }; }
  return { elements: [page(s.w, s.h, deck.background), ...els], files, size: [s.w, s.h] };
}

const r2 = (v) => Math.round(v * 100) / 100;
const GEO = ["x", "y", "width", "height"];
/**
 * The canvas, ready to save: no page, and the numbers the user changed rounded to 2 decimals (unchanged ones keep
 * whatever precision the file has).
 */
export function forSaving(canvas, opened) {
  const was = new Map(opened.elements.map((e) => [e.id, e]));
  return canvas.filter((e) => !isPage(e) && !e.isDeleted).map((e) => {
    const b = was.get(e.id);
    const moved = !b || GEO.some((k) => Math.abs((b[k] ?? 0) - (e[k] ?? 0)) > 1e-6) || JSON.stringify(b.points) !== JSON.stringify(e.points);
    if (!moved) return e;
    const out = { ...e };
    for (const k of GEO) if (typeof out[k] === "number") out[k] = r2(out[k]);
    if (out.points) out.points = out.points.map(([x, y]) => [r2(x), r2(y)]);
    return out;
  });
}

/** Has the canvas anything that isn't in the opened slide? (Cheap: format elements compared as text.) */
export function differs(canvas, opened) {
  const a = fromScene(opened.elements), b = fromScene(plainCanvas(canvas.filter((e) => !isPage(e))));
  return JSON.stringify(a) !== JSON.stringify(b);
}

/**
 * Work out a save. `base`: the deck when this step was opened, `opened` its scene. Returns saveScoped's result.
 * With `current` (the deck on disk now, if it changed under us), it's a three-way merge; `prefer` settles clashes.
 */
export function computeSave({ base, opened, canvas, scope, current, prefer }) {
  const { elements: clean, tags } = untagCopies(forSaving(canvas, opened));
  // a copy moved, resized, pasted or duplicated: that's its `use` line (on both sides of a merge), then the rest as usual
  let b = base, op = opened, els = clean, cur = current, copies = false, ids = new Map();
  if (tags.size) {
    const ce = copyEdits(base, opened, clean, tags);
    if (ce.moved || ce.pasted) {
      b = ce.apply(base); op = openSlide(b, opened.ref); els = keepWhole(renameCanvas(clean, ce.ids), op, ce.whole()); copies = true; ids = ce.ids;
      if (current) try { cur = ce.apply(current); } catch { /* gone on disk: the merge says so */ }
    }
    els = keepBindings(els, op, ce.rigid);
  }
  const r = cur ? saveSlide(b, op, els, { current: cur, prefer }) : saveScoped(b, op, els, scope);
  // a component, or a copy, that changed size: the arrows joined to it still meet its edge
  const comp = componentOfRef(opened.ref) != null;
  if (r.saved && (comp || copies)) r.deck = followArrows(current ?? base, r.deck, { resized: !comp });
  if (copies && r.report) { r.report.copies = true; r.report.renamed = { ...Object.fromEntries(ids), ...(r.report.renamed || {}) }; }
  return r;
}

/**
 * Which files to write, as { path: text | null }. A file the edit didn't change is left alone, byte for byte, even
 * if it isn't written the way printDeck would write it. One it changed back gets its original text again.
 *   disk:      the files' text now
 *   baseText:  the text when editing started (what "changed back" returns to)
 *   basePrint: printDeck(base deck); outPrint: printDeck(result)
 */
export function filesToWrite({ disk, baseText, basePrint, outPrint }) {
  const out = {};
  for (const p of new Set([...Object.keys(basePrint), ...Object.keys(outPrint)])) {
    const want = outPrint[p] === basePrint[p] ? (baseText[p] ?? null) : keepLines(outPrint[p] ?? null, baseText[p], basePrint[p]);
    if ((disk[p] ?? null) !== want) out[p] = want;
  }
  return out;
}

/**
 * A changed file keeps the lines it didn't change as they were written (spacing, number style), not as the printer
 * would write them: where the file printed line for line, each line it printed differently maps back to the original.
 */
function keepLines(text, was, wasPrint) {
  if (text == null || was == null || wasPrint == null) return text;
  const a = was.split("\n"), b = wasPrint.split("\n");
  if (a.length !== b.length) return text;
  const back = new Map();
  const word = (l) => l.trim().split(/\s+/)[0];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && word(a[i]) === word(b[i])) { if (back.has(b[i]) && back.get(b[i]) !== a[i]) back.set(b[i], null); else back.set(b[i], a[i]); }
  if (!back.size) return text;
  return text.split("\n").map((l) => back.get(l) ?? l).join("\n");
}

/** The ids of elements that differ between two openings of the same slide: for outlining what someone else changed. */
export function changedIds(a, b) {
  const A = new Map(fromScene(a.elements).map((e) => [e.id, JSON.stringify(e)])), out = [];
  for (const e of fromScene(b.elements)) if (A.get(e.id) !== JSON.stringify(e)) out.push(e.id);
  return out;
}
