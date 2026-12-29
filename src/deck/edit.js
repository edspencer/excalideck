// Editing one slide in Excalidraw: open it as plain Excalidraw elements, then save what came back into the deck.
// Pure.
//
// Saving writes each change where it belongs, and never anywhere else:
//   - an element this slide owns          → its own line changes
//   - an element inherited from an earlier step (or a from= slide) → a `~` override on THIS step; earlier slides
//     don't change. (Changing the earlier slide is a separate, explicit edit there.)
//   - a part of a component instance       → an override on the `use` line (part.key=value); the component itself
//     doesn't change
//   - deleted: own → the line goes; inherited → a `-` line on this step
//   - new or pasted                         → a new line on this slide or step, at its place in the drawing order
// After applying, the slide is compiled again and compared with what Excalidraw saved. If anything would be lost,
// the save stops and says what, and the deck is left as it was.
import { fromExcalidraw, resolve, same, textSize, r2, isLine } from "./format.js";
import { compileDeck, slideElements, parseRef, pictureAt, componentElements, componentSize } from "./compile.js";
import { compareSlide } from "./convert.js";

export const SLIDE_FRAME = "excalideck-slide";
/** A component opened like a slide, to edit the component itself: "@component:<name>". */
export const COMPONENT_REF = "@component:";
export const componentRef = (name) => COMPONENT_REF + name;
export const componentOfRef = (ref) => (typeof ref === "string" && ref.startsWith(COMPONENT_REF) ? ref.slice(COMPONENT_REF.length) : null);
const clone = (x) => structuredClone(x);
const READABLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Where a compiled slide lives in the deck: { kind: "picture"|"board"|"agenda", slug, step }. */
function locate(deck, ref) {
  if (deck.board && ref === deck.board.slug) return { kind: "board", slug: ref, step: 1 };
  const name = componentOfRef(ref);
  if (name != null) { if (!deck.components.has(name)) throw new Error(`no component "${name}"`); return { kind: "component", name, slug: ref, step: 1 }; }
  const [slug, step] = parseRef(ref);
  if (!deck.pictures.has(slug)) throw new Error(`no slide "${ref}"`);
  return { kind: "picture", slug, step };
}
function stateOf(deck, loc) {
  deck._memo = new Map();
  if (loc.kind === "board") {
    const els = compileBoard(deck);
    return { elements: els, size: deck.size, title: deck.board.title };
  }
  if (loc.kind === "component") return { elements: componentElements(deck, loc.name), size: componentSize(deck, loc.name), title: loc.name };
  const at = pictureAt(deck, loc.slug, loc.step);
  return { elements: at.elements, size: at.head.size ?? deck.size, title: at.head.title };
}
function compileBoard(deck) {
  const d = { ...deck, order: [{ depth: 0, agenda: { kind: "overview", section: null } }] };
  return compileDeck(d)[0].elements;
}

/**
 * Open a slide ("slug", "slug:3", or the agenda board's slug) as an Excalidraw scene: { elements, appState, files,
 * origin }. Element ids are the format's ids (a label is "<id>.t"). Agenda slides are generated, so open the board.
 */
export function openSlide(deck, ref) {
  const loc = locate(deck, ref), st = stateOf(deck, loc);
  const s = { key: ref, elements: st.elements.map((e) => ({ ...e, r: e.r ?? resolve(e, deck.styles) })), w: st.size[0], h: st.size[1] };
  const elements = slideElements(deck, s, { frameId: SLIDE_FRAME });
  elements.push({ id: SLIDE_FRAME, type: "frame", x: 0, y: 0, width: s.w, height: s.h, angle: 0, strokeColor: "#bbb", backgroundColor: "transparent",
    fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1,
    version: 1, versionNonce: 1, isDeleted: false, boundElements: [], updated: 1, link: null, locked: false, name: st.title ?? ref });
  const origin = {};
  for (const e of st.elements) origin[e.id] = e.part ? { from: "component", ...e.part, inherited: !!e.inherited } : e.inherited ? { from: "inherited" } : { from: "own" };
  const files = {};
  for (const e of elements) if (e.fileId && deck.images.has(e.fileId)) { const im = deck.images.get(e.fileId); files[e.fileId] = { id: e.fileId, mimeType: im.mimeType, dataURL: im.dataURL, created: 1 }; }
  return { type: "excalidraw", version: 2, elements, appState: { viewBackgroundColor: deck.background, gridSize: 20 }, files, origin, ref };
}

/** The saved Excalidraw elements as format elements, in drawing order (frames and labels folded in). */
export function fromScene(elements) {
  const live = elements.filter((e) => !e.isDeleted && e.type !== "frame"), byId = new Map(live.map((e) => [e.id, e]));
  const labelOf = new Map();
  for (const e of live) if (e.type === "text" && e.containerId && byId.has(e.containerId)) labelOf.set(e.containerId, e);
  return live.filter((e) => !(e.type === "text" && e.containerId && byId.has(e.containerId))).map((e) => fromExcalidraw(e, labelOf.get(e.id), 0, 0));
}

const LABEL_KEYS = ["fs", "font", "align", "valign", "color", "lh", "lop"];
/** What changed between two format elements, as resolved values: { text, x, y, w, h, p, extras, lextras }. */
export function changes(a, b, styles) {
  const f = { p: {} }, Ra = resolve(a, styles), Rb = resolve(b, styles);
  if (a.kind !== b.kind) f.kind = b.kind;
  if ((a.text ?? null) !== (b.text ?? null)) f.text = b.text;
  // lines and freehand: compare where the points are, not how they're written (Excalidraw rebases them on 0,0)
  const abs = (e, R) => [[0, 0], ...String(R.pts || "").split(";").filter(Boolean).map((q) => q.split(",").map(Number))]
    .map((q, i) => (i === 0 ? String(R.p0 || "0,0").split(",").map(Number) : q)).map(([px, py]) => [e.x + px, e.y + py]);
  const pointy = isLine(a.kind) || a.kind === "draw";
  const samePoints = pointy && (() => { const pa = abs(a, Ra), pb = abs(b, Rb); return pa.length === pb.length && pa.every((q, i) => Math.abs(q[0] - pb[i][0]) < 0.01 && Math.abs(q[1] - pb[i][1]) < 0.01); })();
  if (!samePoints && (Math.abs(a.x - b.x) > 0.005 || Math.abs(a.y - b.y) > 0.005)) { f.x = b.x; f.y = b.y; }
  // a text that sizes itself takes the size of its new words: compare with that, or a kept width would be lost
  const sa = f.text !== undefined && a.kind === "text" && a.w == null ? sizeOf({ ...a, text: b.text }, Ra) : sizeOf(a, Ra), sb = sizeOf(b, Rb);
  if (sa && sb && (Math.abs(sa[0] - sb[0]) > 0.005 || Math.abs(sa[1] - sb[1]) > 0.005)) { f.w = r2(sb[0]); f.h = r2(sb[1]); }
  for (const k of new Set([...Object.keys(Ra), ...Object.keys(Rb)])) {
    if (k === "section" || k === "only" || k === "seed") continue;
    if (samePoints && (k === "pts" || k === "p0")) continue;
    // Excalidraw 0.18 can't bind a line, and drops a line's bindings when it opens one: keep the deck's
    if (a.kind === "line" && (k === "from" || k === "to") && Rb[k] == null) continue;
    if (b.text == null && a.text == null && LABEL_KEYS.includes(k) && b.kind !== "text") continue; // no label: label keys mean nothing
    if (!same(Ra[k], Rb[k]) && !(typeof Ra[k] === "number" && typeof Rb[k] === "number" && Math.abs(Ra[k] - Rb[k]) < 0.005)) f.p[k] = Rb[k];
  }
  const ex = (e) => JSON.stringify(e || {});
  if (ex(a.extras) !== ex(b.extras)) f.extras = b.extras || {};
  if (ex(a.lextras) !== ex(b.lextras)) f.lextras = b.lextras || {};
  return f;
}
const sizeOf = (e, R) => (e.w != null ? [e.w, e.h] : e.kind === "text" ? textSize(e.text, R.fs, R.font, R.lh) : null);
const isEmpty = (f) => !Object.keys(f).some((k) => k !== "p") && !Object.keys(f.p).length;

/** Apply resolved changes to an element line, keeping it as short as its style allows. */
function writeInto(el, f, styles) {
  if (f.text !== undefined) el.text = f.text;
  if (f.x !== undefined) { el.x = f.x; el.y = f.y; }
  if (f.w !== undefined) { el.w = f.w; el.h = f.h; }
  for (const [k, v] of Object.entries(f.p)) {
    el.p[k] = v;
    const without = { ...el, p: { ...el.p } }; delete without.p[k];
    if (same(resolve(without, styles)[k], v)) delete el.p[k];
  }
  if (f.extras !== undefined) { if (Object.keys(f.extras).length) el.extras = f.extras; else delete el.extras; }
  if (f.lextras !== undefined) { if (Object.keys(f.lextras).length) el.lextras = f.lextras; else delete el.lextras; }
  // a text whose size is what its words give needs no WxH
  if (el.kind === "text" && el.w != null) { const R = resolve(el, styles), [w, h] = textSize(el.text, R.fs, R.font, R.lh); if (Math.abs(r2(w) - el.w) < 0.005 && Math.abs(r2(h) - el.h) < 0.005) { delete el.w; delete el.h; } }
}
/** Changes as override tokens for a `use` line: part.key=value. */
export function overrideTokens(f) {
  const t = [];
  if (f.text !== undefined) t.push(`text=${JSON.stringify(f.text)}`);
  if (f.x !== undefined) t.push(`x=${r2(f.x)}`, `y=${r2(f.y)}`);
  if (f.w !== undefined) t.push(`w=${r2(f.w)}`, `h=${r2(f.h)}`);
  for (const [k, v] of Object.entries(f.p)) t.push(`${k}=${v == null ? "none" : typeof v === "string" && /[\s"]/.test(v) ? JSON.stringify(v) : v}`);
  return t;
}

/**
 * Save a slide's elements, as Excalidraw saved them, back into the deck. `opened` is what openSlide returned.
 * `current` (optional) is the deck as it is on disk now, if it may have changed since the slide was opened: a property
 * changed both there and in the editor stops the save. Returns { deck, report } with a new deck; the old one is untouched.
 * report: { changed: [[id, keys]], added, removed, conflicts, renamed }.
 */
export function saveSlide(deck, opened, savedElements, { current, prefer } = {}) {
  const ref = opened.ref, loc = locate(deck, ref);
  if (loc.kind === "agenda") throw new Error("agenda slides are made from the board: open the board instead");
  const base = fromScene(opened.elements), saved = fromScene(savedElements);
  const baseById = new Map(base.map((e) => [e.id, e])), savedIds = new Set(saved.map((e) => e.id));
  const report = { changed: [], added: [], removed: [], conflicts: [], renamed: {} };

  // three-way: what changed on disk since the slide was opened
  let target = current ?? deck, expected = saved;
  // the drawing order the slide should end up in, and the order it's in now (in the deck being written to)
  let order = saved.map((e) => e.id), was = base.map((e) => e.id), now = null;
  const back = new Set(); // deleted on disk, changed here, and kept: they come back as new elements
  if (current) {
    const nowList = fromScene(openSlide(current, ref).elements);
    now = new Map(nowList.map((e) => [e.id, e]));
    for (const e of saved) {
      const b = baseById.get(e.id), n = now.get(e.id); if (!b) continue;
      if (!n) { if (!prefer && !isEmpty(changes(b, e))) report.conflicts.push(`${e.id}: deleted on disk, changed here`); continue; }
      const mine = changes(b, e), theirs = changes(b, n);
      if (prefer) continue; // a clash someone has already decided: see below
      const both = [...Object.keys(mine.p).filter((k) => k in theirs.p && !same(mine.p[k], theirs.p[k])),
        ...[["text"], ["x", "y"], ["w", "h"]].filter(([k]) => mine[k] !== undefined && theirs[k] !== undefined).filter((ks) => ks.some((k) => !same(mine[k], theirs[k]))).map(([k]) => k)];
      if (both.length) report.conflicts.push(`${e.id}: ${both.join(", ")} changed both on disk and here`);
    }
    for (const b of base) if (!savedIds.has(b.id) && now.has(b.id) && !isEmpty(changes(b, now.get(b.id)))) {
      if (!prefer) report.conflicts.push(`${b.id}: deleted here, changed on disk`);
      else if (prefer === "theirs") { saved.splice(Math.min(saved.length, base.indexOf(b)), 0, clone(now.get(b.id))); savedIds.add(b.id); }
    }
    if (report.conflicts.length) return { deck: current, report, saved: false };
    // what the slide should come out as: this edit, plus whatever else changed on disk
    // prefer: how to settle a property changed both on disk and here. "mine" keeps this edit's value, "theirs" the
    // disk's. An element deleted on disk and changed here goes with it ("theirs") or comes back ("mine").
    const gone = (e) => baseById.has(e.id) && !now.has(e.id);
    if (prefer === "theirs") for (let i = saved.length - 1; i >= 0; i--) if (gone(saved[i])) { savedIds.delete(saved[i].id); saved.splice(i, 1); }
    if (prefer === "mine") for (const e of saved) if (gone(e) && !isEmpty(changes(baseById.get(e.id), e))) { baseById.delete(e.id); back.add(e.id); } // changed here: back as a new element
    if (prefer === "theirs") for (const e of saved) { const b = baseById.get(e.id), n = now.get(e.id); if (b && n) writeInto(e, changes(b, n), current.styles); }
    expected = clone(saved).filter((e) => !baseById.has(e.id) || now.has(e.id) || !isEmpty(changes(baseById.get(e.id), e)));
    for (const e of expected) {
      const b = baseById.get(e.id), n = now.get(e.id); if (!b || !n) continue;
      const theirs = changes(b, n);
      if (prefer === "mine") {
        const mine = changes(b, e);
        for (const k of Object.keys(mine.p)) delete theirs.p[k];
        for (const k of ["text", "extras", "lextras"]) if (mine[k] !== undefined) delete theirs[k];
        if (mine.x !== undefined) { delete theirs.x; delete theirs.y; }
        if (mine.w !== undefined) { delete theirs.w; delete theirs.h; }
      }
      writeInto(e, theirs, current.styles);
    }
    for (const n of nowList) if (!baseById.has(n.id)) expected.push(clone(n));
    // Drawing order. Whoever moved things keeps their order (this edit, if both did); the other side's additions go
    // in after the nearest thing before them that's still there. Two additions at the same place: theirs, then mine.
    const T = nowList.map((e) => e.id), M = saved.map((e) => e.id), keep = new Set(expected.map((e) => e.id));
    const common = (xs) => xs.filter((id) => baseById.has(id) && savedIds.has(id) && now.has(id));
    const mineMoved = common(M).join() !== common(base.map((e) => e.id)).join();
    const [first, second] = mineMoved ? [M, T] : [T, M];
    order = first.filter((id) => keep.has(id));
    const placed = new Set(order);
    second.forEach((id, k) => {
      if (!keep.has(id) || placed.has(id)) return;
      let j = k - 1; while (j >= 0 && !placed.has(second[j])) j--;
      const last = !second.slice(k + 1).some((x) => placed.has(x) || (keep.has(x) && baseById.has(x))); // added on top of everything
      let at = last ? order.length : j < 0 ? 0 : order.indexOf(second[j]) + 1;
      if (!mineMoved) while (at < order.length && !baseById.has(order[at]) && now.has(order[at]) && !savedIds.has(order[at])) at++; // after their additions there
      order.splice(at, 0, id); placed.add(id);
    });
    for (const e of expected) if (!placed.has(e.id)) { order.push(e.id); placed.add(e.id); }
    const pos = new Map(order.map((id, i) => [id, i]));
    expected.sort((a, b) => pos.get(a.id) - pos.get(b.id));
    was = T;
  }

  const d = cloneDeck(target), styles = d.styles;
  const pic = loc.kind === "board" ? d.board : loc.kind === "component" ? componentAsPicture(d, loc.name) : d.pictures.get(loc.slug);
  const stepOps = loc.kind === "board" ? null : loc.step > 1 ? pic.steps[loc.step - 2].ops : pic.from ? pic.items : null; // null: write lines in place
  const origin = opened.origin;

  // ids for new elements: readable, unique in the picture
  const used = new Set(allIds(d, pic));
  const ren = (id) => report.renamed[id] ?? id;
  for (const e of saved) if (!baseById.has(e.id) && (!origin[e.id] || back.has(e.id))) {
    // an id that's already readable (an element saved once and renamed, or pasted from another slide) is kept
    const nid = READABLE.test(e.id) && !used.has(e.id) ? (used.add(e.id), e.id) : uniq(slug(e.text ?? (e.kind === "text" ? "" : "")) || e.kind, used);
    report.renamed[e.id] = nid;
  }
  for (const e of expected === saved ? saved : [...saved, ...expected]) {
    e.id = ren(e.id);
    for (const k of ["from", "to"]) if (e.p[k]) { const [id, rest] = String(e.p[k]).split("@"); if (report.renamed[id]) e.p[k] = report.renamed[id] + (rest ? "@" + rest : ""); }
  }
  order = order.map(ren);
  if (!stepOps) {
    // a `use` line draws all its parts together: anything put between them goes just after them
    const uses = new Set(pic.items.filter((it) => it.kind === "use").map((it) => it.id));
    const partOf = (id) => (origin[id]?.from === "component" && !origin[id].inherited ? origin[id].instance : uses.has(id.split(".")[0]) && id.includes(".") ? id.split(".")[0] : null);
    const together = [], seen = new Set();
    for (const id of order) {
      const g = partOf(id);
      if (!g) together.push(id);
      else if (!seen.has(g)) { // in the component's own order
        seen.add(g); const w = new Map(was.map((x, i) => [x, i]));
        together.push(...order.filter((x) => partOf(x) === g).sort((a, b) => (w.get(a) ?? 1e9) - (w.get(b) ?? 1e9)));
      }
    }
    if (together.join() !== order.join()) {
      order = together; report.reshaped = true; // the editor shows the slide as it'll be drawn
      const pos = new Map(order.map((id, i) => [id, i]));
      expected = (expected === saved ? [...saved] : expected).sort((a, b) => (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1));
    }
  }
  const predOf = new Map(order.map((id, i) => [id, i ? order[i - 1] : ""]));

  const lineOf = (id) => findLine(pic, id, loc);
  // removals
  for (const b of base) {
    if (savedIds.has(b.id)) continue;
    if (now && !now.has(b.id)) continue; // deleted on disk too
    const o = origin[b.id] || { from: "own" };
    report.removed.push(b.id);
    if (o.from === "own" && !stepOps) {
      removeLine(pic, b.id);
    } else if (o.from === "own" && stepOps) {
      const i = stepOps.findIndex((op) => op.op === "add" && op.item.id === b.id);
      if (i >= 0) { dropLine(pic, stepOps, i); for (let j = stepOps.length - 1; j >= 0; j--) if (stepOps[j].op === "change" && stepOps[j].id === b.id) dropLine(pic, stepOps, j); }
      else stepOps.push({ op: "remove", id: b.id });
    } else if (o.from === "component" && !o.inherited && !stepOps) {
      const u = lineOf(o.instance); u.hide.push(o.path);
    } else if (stepOps) stepOps.push({ op: "remove", id: b.id });
    else report.conflicts.push(`${b.id}: can't delete it here`);
  }
  // deleted from here on: later steps, and slides that start from= here, stop changing it (it's gone)
  if (report.removed.length && loc.kind === "picture") forgetLater(d, loc, new Set(report.removed), was);
  // a whole copy moved on a later step (or on a slide that starts from= another): one `~ copy x,y` line, not one
  // per part. Only when every part moved by the same amount and nothing else about them changed.
  const wholeMoved = new Set();
  if (stepOps) {
    const savedById = new Map(saved.map((e) => [e.id, e])), byCopy = new Map();
    for (const b of base) { const o = origin[b.id]; if (o?.from === "component" && o.at) (byCopy.get(o.instance) ?? byCopy.set(o.instance, []).get(o.instance)).push(b); }
    for (const [inst, parts] of byCopy) {
      let d0 = null;
      const same = parts.every((b) => {
        const e = savedById.get(b.id); if (!e || (now && !now.has(b.id))) return false;
        const f = changes(b, e, styles);
        if (f.x === undefined || Object.keys(f.p).length || Object.keys(f).some((k) => !["p", "x", "y"].includes(k))) return false;
        const dd = [e.x - b.x, e.y - b.y];
        d0 ??= dd;
        return Math.abs(dd[0] - d0[0]) < 0.01 && Math.abs(dd[1] - d0[1]) < 0.01;
      });
      if (!same || !d0 || stepOps.some((op) => op.op === "change" && op.id.startsWith(inst + ".") && op.f.x !== undefined)) continue;
      const at = origin[parts[0].id].at, x = r2(at[0] + d0[0]), y = r2(at[1] + d0[1]);
      const own = stepOps.find((op) => (op.op === "add" ? op.item : op.op ? null : op)?.id === inst);
      if (own) { const u = own.op === "add" ? own.item : own; u.x = x; u.y = y; } // placed here: its own `use` line moves
      else { const op = stepOps.find((o) => o.op === "change" && o.id === inst); if (op) Object.assign(op.f, { x, y }); else stepOps.push({ op: "change", id: inst, f: { p: {}, x, y } }); }
      for (const b of parts) wholeMoved.add(b.id);
      report.changed.push([inst, ["x"]]);
    }
  }
  // changes and additions, in drawing order
  const inOrder = [...saved].sort((a, b) => (predOf.has(a.id) ? order.indexOf(a.id) : -1) - (predOf.has(b.id) ? order.indexOf(b.id) : -1));
  inOrder.forEach((e) => {
    const pred = predOf.get(e.id) ?? "";
    const b = baseById.get(e.id);
    if (b && now && !now.has(e.id)) return; // deleted on disk, and not changed here
    if (!b) {
      report.added.push(e.id);
      const item = clone(e);
      if (stepOps) { item.after = pred; stepOps.push({ op: "add", item }); }
      else { const at = pred ? indexAfter(pic.items, pred) : 0; pic.items.splice(at, 0, item); }
      return;
    }
    if (wholeMoved.has(e.id)) return;
    const f = changes(b, e, styles);
    if (f.kind) { report.conflicts.push(`${e.id}: changed kind (${b.kind} → ${e.kind}); delete it and draw a new one`); return; }
    if (isEmpty(f)) return;
    report.changed.push([e.id, [...Object.keys(f).filter((x) => x !== "p" && x !== "y" && x !== "h"), ...Object.keys(f.p)]]);
    const o = origin[e.id] || { from: "own" };
    if (o.from === "own" && !stepOps) writeInto(lineOf(e.id), f, styles);
    else if (o.from === "own" && stepOps && stepOps.find((op) => op.op === "add" && op.item.id === e.id)) writeInto(stepOps.find((op) => op.op === "add" && op.item.id === e.id).item, f, styles);
    else if (o.from === "component" && !o.inherited && !stepOps) { const u = lineOf(o.instance); (u.over[o.path] ??= []).push(...overrideTokens(f)); }
    else mergeChange(stepOps, e.id, f);
  });
  // drawing order: if the kept elements are now in a different order, place the moved ones
  const wasSet = new Set(was), orderSet = new Set(order);
  const kept = order.filter((id) => wasSet.has(id)), wasKept = was.filter((id) => orderSet.has(id));
  if (kept.join() !== wasKept.join()) { report._was = wasKept; reorder(pic, stepOps, order, report); delete report._was; }

  if (report.conflicts.length) return { deck: target, report, saved: false };
  // check: the slide must now compile to exactly what Excalidraw saved
  d._memo = new Map();
  let after;
  try { after = fromScene(openSlide(d, ref).elements); }
  catch (e) { report.conflicts.push(`the slide would break: ${e.message}`); return { deck: target, report, saved: false }; }
  const bad = compareSlide(expected, after.map((e) => ({ ...e, r: resolve(e, d.styles) })), d.styles);
  if (bad.length) { report.conflicts.push(...bad.map((x) => `would not keep ${x}`)); return { deck: target, report, saved: false }; }
  // the rest of the deck must still compile, and every other slide this changes is reported (later steps of a
  // build-up, and slides that start from= this one, inherit the change: that's what a build-up means)
  let before, afterAll;
  try { before = compileDeck(target); afterAll = compileDeck(d); }
  catch (e) { report.conflicts.push(`the rest of the deck would break: ${e.message}`); return { deck: target, report, saved: false }; }
  const sig = (sl) => JSON.stringify(sl.elements ? sl.elements.map(({ part, inherited, ...e }) => e) : sl.raw ?? sl); // an agenda slide is drawn from raw
  report.alsoChanges = afterAll.map((sl, i) => (sl.key !== ref && sig(sl) !== sig(before[i]) ? `${i + 1} ${sl.key}` : null)).filter(Boolean);
  return { deck: d, report, saved: true };
}

/** A component's lines, as a picture's: saving writes straight into them (the same array). */
function componentAsPicture(d, name) { const c = d.components.get(name); return { items: c.items, steps: [], slug: componentRef(name) }; }

export function cloneDeck(deck) {
  const d = { ...deck };
  d.styles = new Map([...deck.styles].map(([k, v]) => [k, clone(v)]));
  d.components = new Map([...deck.components].map(([k, v]) => [k, clone(v)]));
  d.pictures = new Map([...deck.pictures].map(([k, v]) => [k, clone(v)]));
  d.board = deck.board ? clone(deck.board) : null;
  d.agenda = deck.agenda ? clone(deck.agenda) : null; d.pre = deck.pre ? clone(deck.pre) : deck.pre;
  if (deck.dismissed) d.dismissed = clone(deck.dismissed);
  d.order = clone(deck.order); d.seeds = new Map([...deck.seeds].map(([k, v]) => [k, new Map(v)])); d.images = deck.images; d._memo = new Map();
  return d;
}
function allIds(d, pic) {
  const ids = [];
  const add = (it) => { if (it.op === "add") add(it.item); else if (it.id && !it.op) ids.push(it.id); };
  pic.items.forEach(add); for (const st of pic.steps || []) st.ops.forEach(add);
  return ids;
}
function slug(s) { return String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 20).replace(/-+$/, ""); }
function uniq(base, used) { let id = base, n = 2; while (used.has(id)) id = `${base}-${n++}`; used.add(id); return id; }
function findLine(pic, id) {
  const it = pic.items.find((x) => !x.op && x.id === id);
  if (!it) throw new Error(`can't find the line for ${id}`);
  return it;
}
function removeLine(pic, id) { const i = pic.items.findIndex((x) => !x.op && x.id === id); if (i >= 0) dropLine(pic, pic.items, i); }
/** Take a line out of a picture's lines or a step's, keeping the comments above it: they go above the next line. */
function dropLine(pic, list, i) {
  const [gone] = list.splice(i, 1);
  if (!gone?.pre?.some((l) => l.trim())) return gone;
  const k = list === pic.items ? 0 : pic.steps.findIndex((st) => st.ops === list) + 1;
  const next = list[i] ?? pic.steps[k];
  if (next?.ops) next.pre = [...(next.pre ?? [""]), ...gone.pre.filter((l) => l.trim())]; // a step: just above its line
  else if (next) next.pre = [...gone.pre, ...(next.pre ?? [])];
  else pic.tail = [...gone.pre, ...(pic.tail || [])];
  return gone;
}
function indexAfter(items, id) { const i = items.findIndex((x) => !x.op && (x.id === id || String(id).startsWith(x.id + "."))); return i < 0 ? items.length : i + 1; }
/**
 * Elements deleted at slug:step are gone from every later step and every slide that starts from= one of them: drop
 * their `~`/`-` lines there, and whatever was placed just after them (^id) goes after what came before them instead.
 */
function forgetLater(d, { slug, step }, gone, order) {
  const before = (id) => { let i = order.indexOf(id); while (i > 0 && gone.has(order[i - 1])) i--; return i > 0 ? order[i - 1] : ""; };
  // `~ copy x,y` moves a whole copy: it goes once every part of that copy is gone
  const wholeGone = (id) => { const ps = order.filter((x) => x.startsWith(id + ".")); return !order.includes(id) && ps.length > 0 && ps.every((x) => gone.has(x)); };
  const fix = (ops, here = false) => {
    for (let i = ops.length - 1; i >= 0; i--) {
      const op = ops[i];
      if (!here && (op.op === "change" || op.op === "remove") && (gone.has(op.id) || (op.op === "change" && wholeGone(op.id)))) { ops.splice(i, 1); continue; }
      for (const o of [op.item, op.f]) if (o && o.after !== undefined && gone.has(o.after)) o.after = before(o.after);
    }
  };
  const done = new Set();
  const walk = (s, from) => {
    const pic = d.pictures.get(s); if (!pic || done.has(`${s}:${from}`)) return; done.add(`${s}:${from}`);
    if (from === 1 && pic.from && s !== slug) fix(pic.items);
    pic.steps.forEach((st, k) => { if (k + 2 > from) fix(st.ops); else if (s === slug && k + 2 === from) fix(st.ops, true); });
    if (s === slug && from === 1 && pic.from) fix(pic.items, true);
    for (const [os, other] of d.pictures) if (other.from) {
      const [fs, fstep] = parseRef(other.from);
      if (fs === s && fstep >= from) walk(os, 1);
    }
  };
  walk(slug, step);
}
function mergeChange(ops, id, f) {
  let op = ops.find((x) => x.op === "change" && x.id === id);
  if (!op) { op = { op: "change", id, f: { p: {} } }; ops.push(op); }
  for (const k of ["text", "x", "y", "w", "h", "extras", "lextras"]) if (f[k] !== undefined) op.f[k] = f[k];
  Object.assign(op.f.p, f.p);
}
function reorder(pic, stepOps, order, report) {
  if (!stepOps) {
    // lines in place: sort this picture's own lines into the saved order (use lines go where their first part is)
    const pos = new Map(order.map((id, i) => [id, i]));
    const at = (it) => pos.get(it.id) ?? Math.min(...order.filter((x) => x.startsWith(it.id + ".")).map((x) => pos.get(x)), Infinity);
    pic.items.sort((a, b) => at(a) - at(b));
    return;
  }
  // only the elements that left their place move: the rest keep their order (a longest increasing run)
  const before = report._was, pos = new Map(before.map((id, i) => [id, i]));
  const kept = order.filter((id) => pos.has(id)), stay = new Set(lis(kept.map((id) => pos.get(id))).map((i) => kept[i]));
  const addAt = (id) => stepOps.findIndex((op) => op.op === "add" && op.item.id === id);
  order.forEach((id, k) => {
    if (stay.has(id)) return;
    const after = k ? order[k - 1] : "", i = addAt(id);
    if (!pos.has(id)) { if (i >= 0) { const [op] = stepOps.splice(i, 1); op.item.after = after; stepOps.push(op); } return; } // new: placed in turn
    // added on this step, with nothing moved after it: its own line says where
    if (i >= 0 && addAt(after) < i && !stepOps.slice(i + 1).some((x) => x.f?.after !== undefined || x.item?.after !== undefined)) { stepOps[i].item.after = after; return; }
    // moves happen in turn: reuse a line that already changes it only if nothing is placed after that line
    const j = stepOps.findLastIndex((x) => x.op === "change" && x.id === id);
    if (j >= 0 && !stepOps.slice(j + 1).some((x) => x.op === "add" || x.f?.after !== undefined)) stepOps[j].f.after = after;
    else stepOps.push({ op: "change", id, f: { p: {}, after } });
  });
  report.reordered = true;
}

function lis(a) {
  const tails = [], prev = new Array(a.length);
  a.forEach((v, i) => { let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[tails[m]] < v) lo = m + 1; else hi = m; } prev[i] = lo ? tails[lo - 1] : -1; tails[lo] = i; });
  const out = []; for (let i = tails.at(-1) ?? -1; i >= 0; i = prev[i]) out.unshift(i);
  return out;
}
