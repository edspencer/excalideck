// Components, the editor's side: make one from shapes on a slide, place, detach, reset a copy's overrides, rename,
// delete, find look-alike shapes that could be one, and turn what Excalidraw did to a placed copy (moved it, resized
// it, pasted it) into its `use` line. Pure: each returns a new deck and leaves the one it was given alone.
//
// A change here must not change how anything looks: every operation that reshapes lines (make, detach, apply
// repeats) compiles the slides it touched before and after and throws if a single shape would differ. Ids do change
// (a part of a copy is `<copy>.<part>`), so the seeds that give each shape its wobble move with them.
import { applyFields, scalePts, compileDeck, expandUse, parseRef, pictureAt, slideElements, componentSize } from "./compile.js";
import { cloneDeck, componentOfRef } from "./edit.js";
import { overrideFields } from "./deck.js";
import { hashSeed, resolve, textSize, same, r2 } from "./format.js";

const clone = (x) => structuredClone(x);
const TOKEN = /^[a-z0-9][a-z0-9_-]*$/;
export function componentName(text) {
  const s = String(text ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
  return TOKEN.test(s) ? s : "component";
}
const uniq = (base, used) => { let id = base, n = 2; while (used.has(id)) id = `${base}-${n++}`; used.add(id); return id; };

// ── where lines are ──────────────────────────────────────────────────────────
/** Every list of lines in the deck that can hold a `use`: [{ list, where, slug?, step? }]. */
function lineLists(deck) {
  const out = [];
  for (const [slug, pic] of deck.pictures) {
    out.push({ list: pic.items, where: `slides/${slug}.exd`, slug, step: 1 });
    pic.steps.forEach((st, k) => out.push({ list: st.ops, where: `slides/${slug}.exd step ${k + 2}`, slug, step: k + 2 }));
  }
  if (deck.board) out.push({ list: deck.board.items, where: "the agenda board", slug: deck.board.slug, step: 1 });
  for (const [name, c] of deck.components) out.push({ list: c.items, where: `component ${name}`, comp: name });
  return out;
}
const useOf = (line) => (line.kind === "use" ? line : line.op === "add" && line.item.kind === "use" ? line.item : null);

/** The use lines of a component, directly or inside other components: [{ use, slug, step, comp (the holder) }]. */
export function usesOf(deck, name) {
  const out = [];
  for (const L of lineLists(deck)) for (const line of L.list) { const u = useOf(line); if (u && u.comp === name) out.push({ use: u, slug: L.slug ?? null, step: L.step ?? null, comp: L.comp ?? null }); }
  return out;
}
/** The slides (refs in the running order) that show a component, counting copies inside other components. */
export function slidesShowing(deck, name) {
  const slides = compileDeck(deck), refs = [];
  slides.forEach((s, i) => { if (s.elements?.some((e) => e.part && partComps(deck, e).includes(name))) refs.push({ i, ref: s.key, title: s.title }); });
  return refs;
}
// the component an expanded part belongs to, and the ones around it
export function partComps(deck, e) {
  const out = [e.part.comp]; let c = deck.components.get(e.part.comp); const path = e.part.path.split(".");
  for (const step of path.slice(0, -1)) { const it = c?.items.find((x) => x.id === step && x.kind === "use"); if (!it) break; out.push(it.comp); c = deck.components.get(it.comp); }
  return out;
}

// ── ids: renaming shapes on a slide, with everything that points at them ─────
/** The refs whose compiled elements come from `slug`: its steps, and slides that start from= them (and theirs). */
function dependents(deck, slug) {
  const refs = [], seen = new Set();
  const walk = (s, from = 1) => {
    if (seen.has(`${s}:${from}`)) return; seen.add(`${s}:${from}`);
    const pic = deck.pictures.get(s); if (!pic) return;
    for (let k = from; k <= pic.steps.length + 1; k++) refs.push(k > 1 ? `${s}:${k}` : s);
    for (const [os, other] of deck.pictures) if (other.from) { const [fs, fk] = parseRef(other.from); if (fs === s && fk >= from) walk(os, 1); }
  };
  walk(slug);
  return [...new Set(refs)];
}
const renameRef = (v, map) => { if (v == null) return v; const [id, rest] = String(v).split("@"); return map.has(id) ? map.get(id) + (rest ? "@" + rest : "") : v; };
function renameIn(lines, map, ownIds = true) {
  for (const line of lines) {
    const it = line.op === "add" ? line.item : line.op ? null : line;
    if (line.op === "change" || line.op === "remove") { if (map.has(line.id)) line.id = map.get(line.id); if (line.f?.after !== undefined) line.f.after = renameRef(line.f.after, map); if (line.f?.p) for (const k of ["from", "to"]) if (line.f.p[k]) line.f.p[k] = renameRef(line.f.p[k], map); }
    if (!it) continue;
    if (ownIds && map.has(it.id)) it.id = map.get(it.id);
    if (it.after !== undefined) it.after = renameRef(it.after, map);
    if (it.p) for (const k of ["from", "to"]) if (it.p[k]) it.p[k] = renameRef(it.p[k], map);
  }
}
/**
 * Rename shapes as `slug` and everything built from it sees them (`map`: old id → new id). Lines that point at them
 * follow (`~`, `-`, `^`, from=/to=), and so does each shape's wobble: its seed is written down under the new id.
 */
function renameShapes(deck, slug, map, { lines = true, before = deck } = {}) {
  const refs = dependents(before, slug), full = new Map(map);
  for (const [a, b] of map) full.set(a + ".t", b + ".t");
  // the seeds each shape had, on each ref that shows it
  const present = new Map(refs.map((ref) => { try { const [s, k] = parseRef(ref); return [ref, new Map(pictureAt(before, s, k).elements.map((e) => [e.id, e]))]; } catch { return [ref, new Map()]; } }));
  for (const ref of refs) {
    const m = new Map(deck.seeds.get(ref) ?? []), here = present.get(ref);
    let touched = false;
    for (const [a, b] of full) {
      const shape = a.endsWith(".t") ? a.slice(0, -2) : a, e = here.get(shape);
      if (!m.has(a) && (!e || (shape !== a && (e.text == null || e.kind === "text")))) continue; // a label's only if it has one
      const v = m.has(a) ? m.get(a) : hashSeed(a);
      m.delete(a); m.set(b, v); touched = true;
    }
    if (touched) deck.seeds.set(ref, m);
  }
  if (!lines) return;
  for (const ref of refs) {
    const [s, k] = parseRef(ref), pic = deck.pictures.get(s);
    if (k === 1) renameIn(pic.items, map, s === slug || !pic.from);
    else renameIn(pic.steps[k - 2].ops, map, true);
  }
  for (const pic of deck.pictures.values()) for (const v of pic.variants || []) if (map.has(v.id)) v.id = map.get(v.id);
}

// ── checking that nothing looks different ────────────────────────────────────
const LOOK_SKIP = new Set(["id", "containerId", "boundElements", "groupIds", "frameId", "version", "versionNonce", "updated", "index"]);
function look(deck, s) {
  return slideElements(deck, s).map((e) => {
    const o = {};
    for (const [k, v] of Object.entries(e)) if (!LOOK_SKIP.has(k)) o[k] = k === "startBinding" || k === "endBinding" ? (v ? { ...v, elementId: null } : v) : v;
    if (o.customData?.excalideck) { const x = { ...o.customData.excalideck }; delete x.use; if (s.generated) delete x.key; /* an agenda slide's keys are made from ids; a slide's own are what it says */ const cd = { ...o.customData, excalideck: x }; if (!Object.keys(x).length) delete cd.excalideck; if (Object.keys(cd).length) o.customData = cd; else delete o.customData; }
    if (e._z != null) o._z = e._z;
    return JSON.stringify(o, (k, v) => (typeof v === "number" ? Math.round(v * 100 + 1e-6) / 100 : v));
  });
}
/** Throw if any slide of `after` looks different from `before` (ids aside). */
export function assertSameLook(before, after, what) {
  const A = compileDeck(before), B = compileDeck(after);
  if (A.length !== B.length) throw new Error(`${what} would change the talk's slides`);
  A.forEach((s, i) => {
    const a = look(before, s), b = look(after, B[i]);
    if (a.length !== b.length || a.some((x, j) => x !== b[j])) throw new Error(`${what} would change how “${s.title ?? s.key}” looks`);
  });
}

// ── make ─────────────────────────────────────────────────────────────────────
/**
 * Make a component `name` from shapes `ids` on slide `ref` (the slide's own lines, on the slide where they're first
 * drawn). They become one `use` line where they were, and look exactly as before. Returns { deck, name, id }.
 */
export function makeComponent(deck, ref, ids, name) {
  name = componentName(name);
  if (deck.components.has(name)) throw new Error(`there's already a component called “${name}”`);
  const [slug, step] = parseRef(ref), pic0 = deck.pictures.get(slug);
  if (!pic0) throw new Error(`no slide "${ref}"`);
  if (step !== 1 || pic0.from) throw new Error("make it on the slide where these shapes are first drawn (its first step)");
  const want = new Set(ids.map((id) => String(id).replace(/\.t$/, "")));
  const idx = pic0.items.map((it, i) => (want.has(it.id) && !it.op ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) throw new Error("select shapes this slide draws itself");
  if (idx.length !== want.size) throw new Error("some of the selected shapes come from somewhere else (an earlier step, another slide, or a component's copy)");
  const d = cloneDeck(deck), pic = d.pictures.get(slug);
  // where the shapes are, from the slide as drawn
  const els = pictureAt(deck, slug, 1).elements, mine = (e) => want.has(e.id) || want.has(e.part?.instance);
  const box = bbox(deck, els.filter(mine));
  // nothing else may sit between them in the drawing order, over them: it would end up above or below them all
  const first = idx[0], last = idx.at(-1);
  for (let i = first + 1; i < last; i++) if (!want.has(pic.items[i].id)) {
    const other = els.filter((e) => e.id === pic.items[i].id || e.part?.instance === pic.items[i].id);
    if (other.length && overlaps(bbox(deck, other), box)) throw new Error("another shape sits between these in the drawing order, over them: bring them together (or select it too) first");
  }
  const lines = idx.map((i) => pic.items[i]);
  const used = new Set(pic.items.filter((x) => !x.op).map((x) => x.id));
  const inst = uniq(name, used);
  const items = lines.map((l) => { const c = clone(l); delete c.pre; delete c.after; c.x = r2(c.x - box[0]); c.y = r2(c.y - box[1]); return c; });
  // bindings to shapes outside the component can't come along
  const partIds = new Set(items.map((x) => x.id));
  for (const it of items) for (const k of ["from", "to"]) if (it.p?.[k] && !partIds.has(String(it.p[k]).split("@")[0])) delete it.p[k];
  d.components.set(name, { name, w: r2(box[2]), h: r2(box[3]), items, pre: [""] });
  const u = { kind: "use", comp: name, id: inst, x: r2(box[0]), y: r2(box[1]), over: {}, hide: [], ...(lines[0].pre ? { pre: lines[0].pre } : {}) };
  // the copy goes where the last of them was: it draws all its parts together
  for (let i = idx.length - 1; i >= 0; i--) pic.items.splice(idx[i], 1);
  pic.items.splice(last - idx.length + 1, 0, u);
  const map = new Map([...partIds].map((p) => [p, `${inst}.${p}`]));
  // nested: a selected `use` brings its parts' names with it
  for (const it of items) if (it.kind === "use") for (const e of expandUse(it, deck)) map.set(e.id, `${inst}.${e.id}`);
  renameShapes(d, slug, map, { lines: false, before: deck });
  // lines outside the selection that point at its shapes now point at the parts; later steps too
  const notMoved = new Map([...map].filter(([a]) => true));
  renameIn(pic.items.filter((x) => x !== u), notMoved, false);
  for (const ref2 of dependents(d, slug)) { const [s, k] = parseRef(ref2); const p2 = d.pictures.get(s); if (k > 1) renameIn(p2.steps[k - 2].ops, notMoved, true); else if (s !== slug) renameIn(p2.items, notMoved, true); }
  assertSameLook(deck, d, "making the component");
  return { deck: d, name, id: inst };
}
function bbox(deck, els) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of els) {
    const R = e.r ?? resolve(e, deck.styles);
    let [w, h] = e.w != null ? [e.w, e.h] : e.kind === "text" ? textSize(e.text, R.fs, R.font, R.lh) : [0, 0];
    let ex = e.x, ey = e.y;
    if (R.pts) { const pts = String(R.pts).split(";").filter(Boolean).map((q) => q.split(",").map(Number)); const xs = [0, ...pts.map((q) => q[0])], ys = [0, ...pts.map((q) => q[1])]; ex += Math.min(...xs); ey += Math.min(...ys); w = Math.max(...xs) - Math.min(...xs); h = Math.max(...ys) - Math.min(...ys); }
    x0 = Math.min(x0, ex); y0 = Math.min(y0, ey); x1 = Math.max(x1, ex + w); y1 = Math.max(y1, ey + h);
  }
  return [x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
}
const overlaps = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

// ── place, reset, detach ─────────────────────────────────────────────────────
/** The lines of slide `ref` a change goes into: the picture's own (step 1, not from=) or the step's operations. */
function linesAt(d, ref) {
  const [slug, step] = parseRef(ref), pic = d.pictures.get(slug);
  if (!pic) throw new Error(`no slide "${ref}"`);
  if (step > 1) return { pic, slug, ops: pic.steps[step - 2].ops };
  return { pic, slug, ops: pic.from ? pic.items : null };
}
function idsOn(d, ref) { const [s, k] = parseRef(ref); return new Set(pictureAt(d, s, k).elements.map((e) => e.id.split(".")[0])); }
/** Put a copy of `name` on slide `ref` with its top left at x,y. Returns { deck, id }. */
export function placeComponent(deck, ref, name, x, y) {
  if (!deck.components.has(name)) throw new Error(`no component "${name}"`);
  if (componentOfRef(ref) === name) throw new Error("a component can't contain itself");
  const d = cloneDeck(deck), { pic, ops } = linesAt(d, ref), id = uniq(name, idsOn(d, ref));
  const u = { kind: "use", comp: name, id, x: r2(x), y: r2(y), over: {}, hide: [] };
  if (ops) ops.push({ op: "add", item: u }); else pic.items.push(u);
  return { deck: d, id };
}
/** The `use` line for copy `id` on slide `ref` (on its own lines, or added by its step). */
function useLine(pic, ops, id) {
  for (const l of ops ?? pic.items) { const u = useOf(l); if (u && u.id === id) return u; } // this step's own lines only
  throw new Error(`“${id}” isn't a copy placed on this slide`);
}
/** Is copy `id` placed by slide `ref` itself (so it can be reset or detached there)? */
export function placedHere(deck, ref, id) { try { const { pic, ops } = linesAt(deck, ref); useLine(pic, ops, id); return true; } catch { return false; } }
/** Undo a copy's own changes: of one part (`part`), its size (SIZE), or all of them (null). */
export const SIZE = "@size";
export function resetCopy(deck, ref, id, part = null) {
  const d = cloneDeck(deck), { pic, ops } = linesAt(d, ref), u = useLine(pic, ops, id);
  if (part == null) { u.over = {}; u.hide = []; delete u.w; delete u.h; }
  else if (part === SIZE) { delete u.w; delete u.h; }
  else { for (const k of Object.keys(u.over)) if (k === part || k.startsWith(part + ".")) delete u.over[k]; u.hide = u.hide.filter((h) => h !== part); }
  return { deck: followArrows(deck, d) };
}
/** What a copy changes: [{ part, keys: [key], hidden }], from its use line. */
export function overridesOf(deck, ref, id) {
  const [slug, step] = parseRef(ref), pic = deck.pictures.get(slug); if (!pic) return [];
  let u; try { u = useLine(pic, step > 1 ? pic.steps[step - 2].ops : pic.from ? pic.items : null, id); } catch { return []; }
  const out = Object.entries(u.over).map(([part, toks]) => ({ part, keys: [...new Set(toks.map((t) => t.split("=")[0]))], hidden: false }));
  for (const h of u.hide) out.push({ part: h, keys: [], hidden: true });
  return out;
}
/** What a copy says for itself, one by one: Map("@size" → "348x134", "body.fill" → "fill=#fff"). Its place isn't one, nor its wobble. */
export function ownOf(use) {
  const m = new Map();
  if (use.w != null) m.set(SIZE, `${use.w}x${use.h}`);
  for (const [part, toks] of Object.entries(use.over)) for (const t of toks) { const k = t.split("=")[0]; if (k !== "seed") m.set(`${part}.${k}`, t); }
  for (const h of use.hide) m.set(`${h}.hidden`, "hidden");
  return m;
}
/** The copies placed on slide `ref` itself: Map(copy id → its use line). */
export function copiesOn(deck, ref) {
  const m = new Map(); if (!deck.pictures.has(parseRef(ref)[0])) return m;
  const { pic, ops } = linesAt(deck, ref);
  for (const l of ops ?? pic.items) { const u = useOf(l); if (u) m.set(u.id, u); }
  return m;
}
/** How many other copies would change if the component took `keys` (of ownOf) from this one: the rest say those for themselves. */
export function followers(deck, ref, id, keys) {
  const { pic, ops } = linesAt(deck, ref), me = useLine(pic, ops, id), others = usesOf(deck, me.comp).filter((x) => x.use !== me);
  return { follow: others.filter((x) => { const o = ownOf(x.use); return keys.some((k) => !o.has(k)); }).length, others: others.length };
}
/**
 * When shapes change size or place because a component or a copy did, the arrows joined to them (from=, to=) keep
 * meeting their edges: each joined end goes where it was along the shape, as far from its edge as before. `after` is
 * changed and returned. An arrow that already differs from `before` is left alone: someone has just moved it.
 * `resized`: only for shapes whose size changed.
 */
export function followArrows(before, after, { resized = false } = {}) {
  before._memo = new Map(); after._memo = new Map();
  const near = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) < 0.01, edits = [];
  const shape = (deck, e) => { const R = resolve(e, deck.styles), rel = (t) => (t ? String(t).split(";").map((p) => p.split(",").map(Number)) : []); return { p0: R.p0 ?? "0,0", pts: [...rel(R.p0 || "0,0"), ...rel(R.pts)].map(([x, y]) => [e.x + x, e.y + y]) }; };
  // where a coordinate goes when its span [a, a+n] becomes [b, b+m]: the same share of the way along, or as far outside
  const to = (v, a, n, b, m) => (v < a ? b - (a - v) : v > a + n ? b + m + (v - a - n) : n ? b + ((v - a) / n) * m : b);
  for (const [slug, pic] of after.pictures) for (let k = 1; k <= pic.steps.length + 1; k++) {
    if (!before.pictures.has(slug) || k > before.pictures.get(slug).steps.length + 1) continue;
    const was = new Map(pictureAt(before, slug, k).elements.map((e) => [e.id, e])), now = new Map(pictureAt(after, slug, k).elements.map((e) => [e.id, e]));
    for (const line of k > 1 ? pic.steps[k - 2].ops : pic.items) {
      const it = line.op === "add" ? line.item : line.op ? null : line, id = it?.id ?? line.id, a = was.get(id), b = now.get(id);
      if (!a || !b || (b.kind !== "arrow" && b.kind !== "line") || line.op === "remove" || line.op === "change" && line.f.x === undefined && line.f.p?.pts === undefined) continue;
      const A = shape(before, a), B = shape(after, b), pts = A.pts.map((p) => [...p]);
      if (pts.length < 2 || A.pts.length !== B.pts.length || A.pts.some((p, j) => !near(p[0], B.pts[j][0]) || !near(p[1], B.pts[j][1]))) continue;
      let moved = false;
      for (const [end, i, next] of [["from", 0, 1], ["to", pts.length - 1, pts.length - 2]]) {
        const id2 = String(b.p[end] ?? "").split("@")[0], s = was.get(id2), t = now.get(id2);
        if (!s || !t || s.w == null || t.w == null || (near(s.w, t.w) && near(s.h, t.h) && (resized || near(s.x, t.x) && near(s.y, t.y)))) continue;
        const [x, y] = A.pts[i], p = [to(x, s.x, s.w, t.x, t.w), to(y, s.y, s.h, t.y, t.h)];
        if (near(p[0], x) && near(p[1], y)) continue;
        if (pts.length > 2) for (const c of [0, 1]) if (near(A.pts[next][c], A.pts[i][c]) && !near(A.pts[next][1 - c], A.pts[i][1 - c])) pts[next][c] = p[c]; // a square corner stays square
        pts[i] = p; moved = true;
      }
      if (moved) edits.push([line, it, a, A.p0 !== "0,0", pts]);
    }
  }
  for (const [line, it, a, offset, pts] of edits) {
    const o = it ?? line.f, [x, y] = offset ? [a.x, a.y] : pts[0], rel = ([px, py]) => `${r2(px - x)},${r2(py - y)}`;
    o.x = r2(x); o.y = r2(y); o.p = { ...o.p, pts: pts.slice(1).map(rel).join(";") }; if (offset) o.p.p0 = rel(pts[0]);
    delete o.w; delete o.h;
  }
  before._memo = new Map(); after._memo = new Map();
  compileDeck(after);
  return after;
}
/**
 * Give the component what one copy says for itself (`keys` of ownOf): its size, a colour, its words. The copy then
 * follows it again, and so does every other copy that doesn't say its own. Returns { deck, name }.
 */
export function applyToComponent(deck, ref, id, keys) {
  const d = cloneDeck(deck), { pic, ops } = linesAt(d, ref), u = useLine(pic, ops, id), c = d.components.get(u.comp), want = new Set(keys);
  if (want.has(SIZE) && u.w != null) {
    const [cw, ch] = componentSize(d, u.comp), sx = u.w / cw, sy = u.h / ch;
    for (const it of c.items) {
      if (it.kind === "use") { const [iw, ih] = componentSize(d, it.comp); it.w = r2((it.w ?? iw) * sx); it.h = r2((it.h ?? ih) * sy); }
      else { if (it.w != null) { it.w = r2(it.w * sx); it.h = r2(it.h * sy); } for (const k of ["pts", "p0"]) if (it.p?.[k] != null) it.p[k] = scalePts(it.p[k], sx, sy); }
      it.x = r2(it.x * sx); it.y = r2(it.y * sy);
    }
    c.w = r2(u.w); c.h = r2(u.h); delete u.w; delete u.h;
  }
  for (const [part, toks] of Object.entries(u.over)) {
    const mine = toks.filter((t) => want.has(`${part}.${t.split("=")[0]}`)); if (!mine.length) continue;
    const it = c.items.find((x) => x.id === part && x.kind !== "use"), dot = part.indexOf("."), inner = dot > 0 && c.items.find((x) => x.id === part.slice(0, dot) && x.kind === "use");
    if (it) applyFields(it, overrideFields(mine));
    else if (inner) { const o = (inner.over[part.slice(dot + 1)] ??= []), ks = new Set(mine.map((t) => t.split("=")[0])); inner.over[part.slice(dot + 1)] = [...o.filter((t) => !ks.has(t.split("=")[0])), ...mine]; }
    else continue;
    const rest = toks.filter((t) => !mine.includes(t)); if (rest.length) u.over[part] = rest; else delete u.over[part];
  }
  return { deck: followArrows(deck, d), name: u.comp };
}
/**
 * Turn copy `id` on slide `ref` back into plain shapes, looking the same, ids `<part>` (or `<copy>-<part>` if that's
 * taken). Later steps and from= slides follow. Returns { deck, ids }.
 */
export function detachCopy(deck, ref, id) {
  const d = cloneDeck(deck), [slug] = parseRef(ref), { pic, ops } = linesAt(d, ref);
  const list = ops ?? pic.items, i = list.findIndex((l) => useOf(l)?.id === id);
  if (i < 0) throw new Error(`“${id}” isn't a copy placed on this slide`);
  const u = useOf(list[i]), els = expandUse(u, d).map((e) => { const c = clone(e); delete c.part; delete c.inherited; return c; });
  const taken = new Set([...allIdsOf(d, slug)].filter((x) => x !== id));
  const map = new Map();
  for (const e of els) { const p = e.id.slice(id.length + 1).replace(/\./g, "-"); map.set(e.id, uniq(taken.has(p) ? `${id}-${p}` : p, taken)); }
  for (const e of els) { e.id = map.get(e.id); for (const k of ["from", "to"]) if (e.p[k]) e.p[k] = renameRef(e.p[k], map); }
  const pre = list[i].pre, after = u.after;
  const lines = els.map((e, k) => (ops ? { op: "add", item: { ...e, ...(k === 0 && after !== undefined ? { after } : k > 0 && after !== undefined ? { after: els[k - 1].id } : {}) } } : e));
  if (pre) lines[0].pre = pre;
  list.splice(i, 1, ...lines);
  // later steps that move the whole copy (`~ copy x,y`) move each of its parts instead: there's no copy any more
  for (const ref2 of dependents(d, slug)) {
    const [s, k] = parseRef(ref2), p2 = d.pictures.get(s), lines = k > 1 ? p2.steps[k - 2].ops : p2.items;
    for (let j = lines.length - 1; j >= 0; j--) if (lines[j].op === "change" && lines[j].id === id) {
      const moved = pictureAt(deck, s, k).elements.filter((e) => e.part?.instance === id);
      lines.splice(j, 1, ...moved.map((e) => ({ op: "change", id: e.id, f: { p: {}, x: e.x, y: e.y } })));
    }
  }
  renameShapes(d, slug, map, { lines: false, before: deck });
  for (const ref2 of dependents(d, slug)) { const [s, k] = parseRef(ref2); const p2 = d.pictures.get(s); renameIn(k > 1 ? p2.steps[k - 2].ops : p2.items, map, s !== slug || k > 1 ? true : false); }
  renameIn(pic.items, map, false);
  assertSameLook(deck, d, "detaching the copy");
  return { deck: d, ids: els.map((e) => e.id) };
}
function allIdsOf(d, slug) {
  const ids = new Set(), pic = d.pictures.get(slug);
  const add = (it) => { if (!it) return; if (it.op === "add") add(it.item); else if (!it.op && it.id) ids.add(it.id); };
  pic.items.forEach(add); for (const st of pic.steps) st.ops.forEach(add);
  for (const ref of dependents(d, slug)) { try { const [s, k] = parseRef(ref); for (const e of pictureAt(d, s, k).elements) ids.add(e.id.split(".")[0]); } catch { /* */ } }
  return ids;
}

// ── rename, delete ───────────────────────────────────────────────────────────
export function renameComponent(deck, from, to) {
  to = componentName(to);
  if (to === from) return { deck, name: to };
  if (!deck.components.has(from)) throw new Error(`no component "${from}"`);
  if (deck.components.has(to)) throw new Error(`there's already a component called “${to}”`);
  const d = cloneDeck(deck);
  d.components = new Map([...d.components].map(([k, v]) => (k === from ? [to, { ...v, name: to }] : [k, v])));
  for (const L of lineLists(d)) for (const line of L.list) { const u = useOf(line); if (u && u.comp === from) u.comp = to; }
  return { deck: d, name: to };
}
/** Delete a component. Its copies first become plain shapes (`uses: "detach"`) or go (`"delete"`). */
export function deleteComponent(deck, name, { uses = "detach" } = {}) {
  if (!deck.components.has(name)) throw new Error(`no component "${name}"`);
  const inOthers = usesOf(deck, name).filter((x) => x.comp);
  if (inOthers.length) throw new Error(`it's inside ${[...new Set(inOthers.map((x) => `“${x.comp}”`))].join(", ")}: delete or detach it there first`);
  let d = deck;
  for (;;) {
    const x = usesOf(d, name)[0]; if (!x) break;
    const ref = x.step > 1 ? `${x.slug}:${x.step}` : x.slug;
    if (uses === "detach") d = detachCopy(d, ref, x.use.id).deck;
    else d = removeCopy(d, ref, x.use.id);
  }
  d = cloneDeck(d); d.components.delete(name);
  return { deck: d };
}
function removeCopy(deck, ref, id) {
  const d = cloneDeck(deck), [slug] = parseRef(ref), { pic, ops } = linesAt(d, ref), list = ops ?? pic.items;
  const i = list.findIndex((l) => useOf(l)?.id === id); list.splice(i, 1);
  // later steps that change its parts: those lines go
  for (const ref2 of dependents(d, slug)) { const [s, k] = parseRef(ref2); if (k === 1 && s === slug) continue; const L = k > 1 ? d.pictures.get(s).steps[k - 2].ops : d.pictures.get(s).items; for (let j = L.length - 1; j >= 0; j--) if ((L[j].op === "change" || L[j].op === "remove") && (L[j].id === id || L[j].id.startsWith(id + "."))) L.splice(j, 1); }
  return d;
}

// ── what Excalidraw did to a copy ────────────────────────────────────────────
// On the canvas each copy's parts carry customData.excalideck.use = { i: copy, c: component, p: part, w, h } and a
// shared group (the last of their groupIds), so it selects and moves as one. Before saving, those come off, and:
//   - a copy whose parts all moved by the same amount moves its `use` line;
//   - one whose parts all scaled together about the same corner gets a new size on its `use` line;
//   - parts that came from a paste or a duplicate (new ids, carrying a copy's mark) become a new `use` line.
// Anything else that changed on a part is an override, as before.
export const USE_GROUP = "use:";
/** Mark a copy's parts on a scene being opened: a group per copy, and which part each shape is. */
export function tagCopies(elements, origin, deck, ref) {
  return elements.map((e) => {
    const fid = e.id.endsWith(".t") && !origin[e.id] ? e.id.slice(0, -2) : e.id, o = origin[fid];
    if (o?.from !== "component") return e;
    const u = findUse(deck, ref, o.instance), n = (e.groupIds || []).length;
    const use = { i: o.instance, c: o.comp, p: o.path, n, ...(u?.w != null ? { w: u.w, h: u.h } : {}) };
    return { ...e, groupIds: [...(e.groupIds || []), USE_GROUP + o.instance], customData: { ...(e.customData || {}), excalideck: { ...(e.customData?.excalideck || {}), use } } };
  });
}
/** Copy `id` as slide `ref` has it (its own lines, its steps', or what it starts from=). */
function findUse(deck, ref, id) {
  const name = componentOfRef(ref);
  const lists = name != null ? [deck.components.get(name)?.items ?? []] : (() => { const [s] = parseRef(ref), out = []; const walk = (slug, seen = new Set()) => { const p = deck.pictures.get(slug); if (!p || seen.has(slug)) return; seen.add(slug); out.push(p.items, ...p.steps.map((st) => st.ops)); if (p.from) walk(parseRef(p.from)[0], seen); }; walk(s); return out; })();
  for (const L of lists) for (const l of L) { const u = useOf(l); if (u?.id === id) return u; }
  return null;
}
/** Take the marks off: { elements, tags: Map(id → { i, c, p, w, h, g }) }. g is the copy's group as the canvas has it. */
export function untagCopies(elements) {
  const tags = new Map();
  const out = elements.map((e) => {
    const use = e.customData?.excalideck?.use; if (!use) return e;
    const gs = [...(e.groupIds || [])], at = use.n ?? gs.length - 1, g = gs[at]; // the copy's group, where it was put (you may have grouped it further)
    tags.set(e.id, { ...use, g });
    const x = { ...e.customData.excalideck }; delete x.use;
    const cd = { ...e.customData }; if (Object.keys(x).length) cd.excalideck = x; else delete cd.excalideck;
    if (at >= 0 && at < gs.length) gs.splice(at, 1);
    const n = { ...e, groupIds: gs };
    if (Object.keys(cd).length) n.customData = cd; else delete n.customData;
    return n;
  });
  return { elements: out, tags };
}
/**
 * Before a save: what the canvas did to copies, as changes to their `use` lines. Returns { apply(deck) → deck, ids:
 * Map(canvas id → id it has after apply) } (apply the same to the deck the slide was opened from and, in a merge, to
 * the one on disk; then save as usual against the slide opened again).
 */
export function copyEdits(deck, opened, elements, tags) {
  const ref = opened.ref, name = componentOfRef(ref);
  const origin = opened.origin, was = new Map(opened.elements.map((e) => [e.id, e]));
  const isLabel = (e) => e.type === "text" && e.containerId;
  const moves = [], pastes = [], ids = new Map();
  // copies already here: did all their parts move, or scale, together?
  const byCopy = new Map();
  for (const e of elements) { const t = tags.get(e.id); if (t && (e.id === `${t.i}.${t.p}` || e.id === `${t.i}.${t.p}.t`) && origin[`${t.i}.${t.p}`] && !origin[`${t.i}.${t.p}`].inherited) (byCopy.get(t.i) || byCopy.set(t.i, []).get(t.i)).push(e); }
  for (const [i, now] of byCopy) {
    const shapes = now.filter((e) => !isLabel(e)), before = shapes.map((e) => was.get(e.id));
    const all = opened.elements.filter((e) => origin[e.id]?.from === "component" && origin[e.id].instance === i && !origin[e.id].inherited);
    if (before.some((b) => !b) || shapes.length !== all.length) continue; // some parts deleted: leave it to the overrides
    const A = box(before), B = box(shapes);
    const sx = B[2] / A[2], sy = B[3] / A[3];
    const fits = (k1, k2, dx, dy) => shapes.every((e, j) => { const b = before[j]; return Math.abs(e.x - (B[0] + (b.x - A[0]) * k1)) < 0.6 && Math.abs(e.y - (B[1] + (b.y - A[1]) * k2)) < 0.6 && (k1 === 1 && k2 === 1 ? Math.abs(e.x - b.x - dx) < 0.6 && Math.abs(e.y - b.y - dy) < 0.6 : true); });
    if (Math.abs(sx - 1) < 1e-3 && Math.abs(sy - 1) < 1e-3) {
      const dx = B[0] - A[0], dy = B[1] - A[1];
      if ((Math.abs(dx) > 0.004 || Math.abs(dy) > 0.004) && fits(1, 1, dx, dy)) moves.push({ i, dx, dy });
    } else if (fits(sx, sy) && shapes.every((e, j) => Math.abs(e.width - before[j].width * sx) < 0.6 && Math.abs(e.height - before[j].height * sy) < 0.6)) moves.push({ i, A, B, sx, sy });
  }
  // pasted or duplicated copies: new ids carrying a copy's mark, one new copy per (copy, group)
  const groups = new Map();
  for (const e of elements) { const t = tags.get(e.id); if (!t || was.has(e.id)) continue; const k = `${t.i}|${t.g}`; (groups.get(k) || groups.set(k, { t, els: [] }).get(k)).els.push(e); }
  for (const { t, els } of groups.values()) if (deck.components.has(t.c) && name !== t.c) pastes.push({ t, els });
  const taken = new Set();
  const plan = pastes.map(({ t, els }) => {
    const shapes = els.filter((e) => !isLabel(e));
    const probe = expandUse({ kind: "use", comp: t.c, id: "_", x: 0, y: 0, w: t.w, h: t.h, over: {}, hide: [] }, deck);
    const ref0 = shapes.map((e) => [e, probe.find((p) => p.id === `_.${tags.get(e.id).p}`)]).find(([, p]) => p);
    if (!ref0) return null;
    return { t, els, x: r2(ref0[0].x - ref0[1].x), y: r2(ref0[0].y - ref0[1].y), parts: new Set(shapes.map((e) => tags.get(e.id).p)), all: probe.map((p) => p.id.slice(2)) };
  }).filter(Boolean);
  const apply = (d0) => {
    const d = cloneDeck(d0), [slug, step] = name != null ? [null, 1] : parseRef(ref);
    const pic = name != null ? { items: d.components.get(name).items, steps: [] } : d.pictures.get(slug);
    const ops = name != null ? null : step > 1 ? pic.steps[step - 2].ops : pic.from ? pic.items : null;
    for (const m of moves) {
      let u; try { u = useLine(pic, ops, m.i); } catch { continue; }
      if (ops && !ops.some((l) => useOf(l) === u)) continue; // drawn on an earlier step: its parts get `~` lines instead
      if (m.sx == null) { u.x = r2(u.x + m.dx); u.y = r2(u.y + m.dy); continue; }
      const [cw, ch] = componentSize(d, u.comp), w0 = u.w ?? cw, h0 = u.h ?? ch;
      u.x = r2(m.B[0] - (m.A[0] - u.x) * m.sx); u.y = r2(m.B[1] - (m.A[1] - u.y) * m.sy);
      u.w = r2(w0 * m.sx); u.h = r2(h0 * m.sy);
      if (Math.abs(u.w - cw) < 0.01 && Math.abs(u.h - ch) < 0.01) { delete u.w; delete u.h; }
    }
    const used = name != null ? new Set(pic.items.map((x) => x.id)) : idsOn(d, ref);
    for (const x of plan) {
      const id = x.id ?? (x.id = uniq(x.t.c, new Set([...used, ...taken]))); taken.add(id); used.add(id);
      const u = { kind: "use", comp: x.t.c, id, x: x.x, y: x.y, ...(x.t.w != null ? { w: x.t.w, h: x.t.h } : {}), over: {}, hide: x.all.filter((p) => !x.parts.has(p) && ![...x.parts].some((q) => p.startsWith(q + "."))) };
      if (ops) ops.push({ op: "add", item: u }); else pic.items.push(u);
      for (const e of x.els) ids.set(e.id, `${id}.${tags.get(e.id).p}${isLabel(e) ? ".t" : ""}`);
    }
    return d;
  };
  // the copies that moved, resized or arrived whole (after apply): Excalidraw rebinds their arrows as it moves them,
  // which isn't a change of theirs
  const whole = () => new Set([...moves.map((m) => m.i), ...plan.map((x) => x.id).filter(Boolean)]);
  // any copy whose parts all moved by the same amount, wherever it was placed (on a later step it's `~` lines)
  const rigid = new Set(), shift = new Map();
  for (const e of elements) {
    const t = tags.get(e.id), b = was.get(e.id); if (!t || isLabel(e)) continue;
    const k = t.i, d = b ? [r2(e.x - b.x), r2(e.y - b.y)] : null, cur = shift.get(k);
    shift.set(k, cur === undefined ? d : cur && d && cur[0] === d[0] && cur[1] === d[1] ? cur : null);
  }
  for (const [k, d] of shift) if (d && (d[0] || d[1])) rigid.add(k);
  return { apply, ids, moved: moves.length, pasted: plan.length, whole, rigid };
}
/**
 * A copy moved or resized whole: its parts take their places and sizes from the copy's new `use` line (`opened`,
 * after the move), not from Excalidraw, which also rebinds arrows and scales text as it goes. A colour or a word
 * changed at the same time is still an override.
 */
const WHOLE_KEYS = ["x", "y", "width", "height", "points", "fontSize", "lineHeight", "startBinding", "endBinding", "lastCommittedPoint", "baseline"];
/** Arrows inside a copy whose parts all moved together keep the bindings they had: Excalidraw rebinds as it drags. */
export function keepBindings(elements, opened, rigid) {
  if (!rigid.size) return elements;
  const was = new Map(opened.elements.map((e) => [e.id, e])), inst = (id) => String(id).split(".")[0];
  return elements.map((e) => {
    const o = was.get(e.id);
    if (!o || e.type !== "arrow" || !rigid.has(inst(e.id))) return e;
    const out = { ...e };
    for (const k of ["startBinding", "endBinding"]) if (e[k] && o[k] && e[k].elementId === o[k].elementId) out[k] = o[k];
    return out;
  });
}
export function keepWhole(elements, opened, whole) {
  if (!whole.size) return elements;
  const was = new Map(opened.elements.map((e) => [e.id, e])), inst = (id) => String(id).split(".")[0];
  return elements.map((e) => {
    const o = was.get(e.id);
    if (!o || !whole.has(inst(e.id)) || o.type !== e.type) return e;
    const out = { ...e };
    for (const k of WHOLE_KEYS) if (k in o) out[k] = o[k]; else delete out[k];
    return out;
  });
}
const box = (els) => { const x0 = Math.min(...els.map((e) => e.x)), y0 = Math.min(...els.map((e) => e.y)); return [x0, y0, Math.max(...els.map((e) => e.x + e.width)) - x0 || 1, Math.max(...els.map((e) => e.y + e.height)) - y0 || 1]; };
/** The canvas elements with pasted parts renamed to the ids their new copy gives them (and what points at them). */
export function renameCanvas(elements, ids) {
  if (!ids.size) return elements;
  const r = (id) => ids.get(id) ?? id;
  return elements.map((e) => ({ ...e, id: r(e.id), ...(e.containerId ? { containerId: r(e.containerId) } : {}),
    ...(e.boundElements ? { boundElements: e.boundElements.map((b) => ({ ...b, id: r(b.id) })) } : {}),
    ...(e.startBinding ? { startBinding: { ...e.startBinding, elementId: r(e.startBinding.elementId) } } : {}),
    ...(e.endBinding ? { endBinding: { ...e.endBinding, elementId: r(e.endBinding.elementId) } } : {}) }));
}

// ── find repeats ─────────────────────────────────────────────────────────────
const LOOK_KEYS = ["stroke", "fill", "fillStyle", "sw", "line", "rough", "op", "round", "fs", "font", "align", "valign", "color"];
const SHAPES = new Set(["rect", "oval", "diamond"]);
const INSIDE = new Set(["rect", "oval", "diamond", "text"]);
const KIND_NAME = { rect: "box", oval: "circle", diamond: "diamond", text: "text" };
const normText = (t) => String(t ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const r1 = (v) => Math.round(v * 2) / 2;
/**
 * Things drawn alike across the deck that could be one component, most useful first. Nothing changes. Three kinds:
 *   - the same labelled shape (a box saying "Database"), at any size: each copy keeps its own size
 *   - shapes of one kind and size whose words differ: the words become each copy's own
 *   - a shape with the same things drawn inside it (a card with a title and a note): one component of several parts
 * Bare text isn't suggested, nor shapes carrying details a copy can't say. Only a slide's own lines on its first step.
 * Returns [{ key, kind: "label" | "size" | "group", name, label, w, h, parts: [name], score, uses: [{ ref, slug, id,
 * ids, text, differs: { key: value }, box: [x, y, w, h], size: [w, h] }] }].
 */
export function findRepeats(deck, { min = 3 } = {}) {
  const cands = new Map(), add = (key, kind, slug, members) => (cands.get(key) || cands.set(key, { kind, list: [] }).get(key)).list.push({ slug, members });
  for (const [slug, pic] of deck.pictures) {
    if (pic.from) continue;
    const items = pic.items.filter((it) => !it.op && it.kind !== "use" && !it.extras && !it.lextras);
    const boxes = new Map(items.map((it) => { try { return [it, bbox(deck, [it])]; } catch { return [it, null]; } }));
    items.forEach((it, i) => {
      if (!SHAPES.has(it.kind) || it.w == null) return;
      if (it.text != null && normText(it.text)) add(`label|${it.kind}|${normText(it.text)}`, "label", slug, [it]);
      add(`size|${it.kind}|${Math.round(it.w / 2)}|${Math.round(it.h / 2)}|${it.text != null}`, "size", slug, [it]);
      // what's drawn inside it, on top of it
      const B = boxes.get(it); if (!B) return;
      const inner = items.slice(i + 1).filter((m) => INSIDE.has(m.kind) && boxes.get(m) && (() => { const b = boxes.get(m); return b[0] >= B[0] - 1 && b[1] >= B[1] - 1 && b[0] + b[2] <= B[0] + B[2] + 1 && b[1] + b[3] <= B[1] + B[3] + 1; })());
      if (!inner.length || inner.length > 8) return;
      const sig = inner.map((m) => [m.kind, r1(m.x - it.x), r1(m.y - it.y), m.w != null ? r1(m.w) : "", m.h != null ? r1(m.h) : ""].join(",")).join(";");
      add(`group|${it.kind}|${r1(it.w)}|${r1(it.h)}|${sig}`, "group", slug, [it, ...inner]);
    });
  }
  const out = [], seen = new Map();
  for (const [key, { kind, list }] of cands) {
    if (list.length < min || new Set(list.map((x) => x.slug)).size < Math.min(min, 2)) continue;
    if (kind === "size" && list.every((x) => normText(x.members[0].text) === normText(list[0].members[0].text))) continue; // that's a "label" group
    const first = list[0].members, parts = partNames(first);
    const R = list.map((x) => x.members.map((m) => resolve(m, deck.styles)));
    const common = parts.map((_, j) => Object.fromEntries(LOOK_KEYS.map((k) => [k, majority(R.map((r) => r[j][k] ?? null))])));
    const texts = parts.map((_, j) => majority(list.map((x) => x.members[j].text ?? null)));
    const sizes = majority(list.map((x) => `${x.members[0].w}x${x.members[0].h}`)).split("x").map(Number);
    const uses = list.map((x, u) => {
      const differs = {}, pre = parts.length > 1 ? (j) => `${parts[j]}.` : () => "";
      x.members.forEach((m, j) => {
        for (const k of LOOK_KEYS) if (!same(R[u][j][k] ?? null, common[j][k])) differs[pre(j) + k] = R[u][j][k] ?? null;
        if ((m.text ?? null) !== texts[j]) differs[pre(j) + "text"] = m.text ?? null;
      });
      const c = x.members[0];
      if (Math.abs(c.w - sizes[0]) > 0.004 || Math.abs(c.h - sizes[1]) > 0.004) differs.size = `${c.w}x${c.h}`;
      return { ref: x.slug, slug: x.slug, id: c.id, ids: x.members.map((m) => m.id), text: c.text ?? null, differs, box: bbox(deck, x.members), size: [c.w, c.h] };
    });
    // the same shapes found twice (a labelled box of one size is both "label" and "size"): keep the better
    const who = uses.map((u) => `${u.slug}/${u.ids.join("+")}`).sort().join("|");
    const label = texts[0] != null && normText(texts[0]) ? texts[0] : null;
    const plain = uses.filter((u) => Object.keys(u.differs).every((k) => k === "size" || k === "text" || k.endsWith(".text"))).length / uses.length;
    const score = (uses.length - 1) * (parts.length + (label != null && kind !== "size" ? 1 : 0)) * (0.5 + plain) * (kind === "size" && first[0].text == null ? 0.5 : 1);
    const g = { key, kind, name: null, label, w: sizes[0], h: sizes[1], parts, score, common: common[0], uses };
    if (seen.has(who) && seen.get(who).score >= score) continue;
    if (seen.has(who)) out.splice(out.indexOf(seen.get(who)), 1);
    seen.set(who, g); out.push(g);
  }
  out.sort((a, b) => b.score - a.score || b.uses.length - a.uses.length);
  const taken = new Set(deck.components.keys());
  for (const g of out) { const base = (g.kind !== "size" && g.label != null && componentName(g.label)) || (g.kind === "group" ? "card" : KIND_NAME[g.key.split("|")[1]]); g.name = uniqName(base, taken); }
  return out;
}
/** Turn down what repeats under `key` (a findRepeats key), so it isn't suggested again; or take that back for `keys`. */
export function dismissRepeat(deck, key) {
  if (deck.dismissed?.some((x) => x.key === key)) return { deck };
  const d = cloneDeck(deck); (d.dismissed ??= []).push({ key });
  return { deck: d };
}
export function restoreRepeats(deck, keys) {
  const d = cloneDeck(deck), back = new Set(keys); d.dismissed = (d.dismissed ?? []).filter((x) => !back.has(x.key));
  return { deck: d };
}
const uniqName = (base, taken) => { let n = base, k = 2; while (taken.has(n)) n = `${base}-${k++}`; return n; };
const majority = (vals) => { const c = new Map(); for (const v of vals) { const k = JSON.stringify(v); c.set(k, (c.get(k) || 0) + 1); } return JSON.parse([...c].sort((a, b) => b[1] - a[1])[0][0]); };
/** Part names for a group's members: the shape is "body", the rest by kind ("text", "text-2", "box"). */
function partNames(members) {
  const used = new Set(["body"]);
  return members.map((m, j) => (j === 0 ? "body" : uniq(KIND_NAME[m.kind] ?? m.kind, used)));
}
/**
 * Make one component of a group found by findRepeats, and turn the chosen uses (ids `slug/id`) into copies of it.
 * Each copy is named after its shape (the shape becomes `<id>.body`, what's inside it `<id>.text`…), keeps its place
 * and size, and says what differs (its words, a colour) on its `use` line. Nothing looks different (it's checked).
 * Returns { deck, name, made: n }.
 */
export function applyRepeats(deck, group, chosen, name) {
  name = componentName(name);
  if (deck.components.has(name)) throw new Error(`there's already a component called “${name}”`);
  const pick = group.uses.filter((u) => chosen.includes(`${u.slug}/${u.id}`));
  if (!pick.length) throw new Error("tick at least one");
  const parts = group.parts ?? ["body"];
  const d = cloneDeck(deck);
  const lineOf = (slug, id) => d.pictures.get(slug).items.find((x) => !x.op && x.id === id);
  // the component: the most common size, look and words of each part, placed from the shape's top left
  const [W, H] = [group.w, group.h];
  const all = pick.map((u) => (u.ids ?? [u.id]).map((id) => lineOf(u.slug, id)));
  const items = parts.map((pn, j) => {
    const src = all[0][j], it = clone(src);
    delete it.pre; delete it.after; it.id = pn;
    it.x = j === 0 ? 0 : r2(src.x - all[0][0].x); it.y = j === 0 ? 0 : r2(src.y - all[0][0].y);
    if (j === 0) { it.w = W; it.h = H; }
    const t = majority(all.map((m) => m[j].text ?? null)); if (t != null) it.text = t; else delete it.text;
    for (const k of LOOK_KEYS) { const want = majority(all.map((m) => resolve(m[j], d.styles)[k] ?? null)); if (!same(resolve(it, d.styles)[k] ?? null, want)) it.p[k] = want; }
    for (const k of ["from", "to", "key"]) delete it.p[k]; // a key pairs one shape for a morph: each copy keeps its own
    return it;
  });
  d.components.set(name, { name, w: W, h: H, items, pre: [""] });
  for (const u of pick) {
    const pic = d.pictures.get(u.slug), ids = u.ids ?? [u.id], members = ids.map((id) => lineOf(u.slug, id)), c = members[0];
    const sx = c.w / W, sy = c.h / H;
    const use = { kind: "use", comp: name, id: u.id, x: c.x, y: c.y, over: {}, hide: [], ...(c.pre ? { pre: c.pre } : {}) };
    if (Math.abs(sx - 1) > 1e-9 || Math.abs(sy - 1) > 1e-9) { use.w = c.w; use.h = c.h; }
    members.forEach((m, j) => {
      const R = resolve(m, d.styles), body = items[j], RB = resolve(body, d.styles), toks = [];
      if ((m.text ?? null) !== (body.text ?? null)) toks.push(`text=${JSON.stringify(m.text ?? "")}`);
      if (j > 0 && m.w != null && (Math.abs(m.w - body.w * sx) > 0.004 || Math.abs(m.h - body.h * sy) > 0.004)) toks.push(`w=${m.w}`, `h=${m.h}`);
      for (const k of [...LOOK_KEYS, "angle", "link", "locked", "g", "seed", "key", "order", "delay"]) if (!same(R[k] ?? null, RB[k] ?? null)) toks.push(`${k}=${R[k] == null ? "none" : typeof R[k] === "string" && /[\s"]/.test(R[k]) ? JSON.stringify(R[k]) : R[k]}`);
      if (toks.length) use.over[parts[j]] = toks;
    });
    // the copy draws where the last of its shapes did
    const idx = members.map((m) => pic.items.indexOf(m)), last = Math.max(...idx);
    if (c.after !== undefined && idx.length === 1) use.after = c.after;
    for (const i of [...idx].sort((a, b) => b - a)) pic.items.splice(i, 1);
    pic.items.splice(last - idx.length + 1, 0, use);
    const map = new Map(ids.map((id, j) => [id, `${u.id}.${parts[j]}`]));
    renameShapes(d, u.slug, map, { lines: false, before: deck });
    renameIn(pic.items.filter((x) => x !== use), map, false);
    for (const ref2 of dependents(d, u.slug)) { const [s, k] = parseRef(ref2); if (k === 1 && s === u.slug) continue; renameIn(k > 1 ? d.pictures.get(s).steps[k - 2].ops : d.pictures.get(s).items, map, true); }
  }
  assertSameLook(deck, d, "making these into copies");
  return { deck: d, name, made: pick.length };
}
