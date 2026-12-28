// Build-up steps: adding and deleting them, and choosing which steps an edit reaches. Pure: each takes a deck model
// and returns a new one, leaving the old one untouched.
//
// A slide's steps live in its file (`step` blocks, each "the step above, plus these changes") and in the manifest
// (`slug`, `slug:2`, …, one line per step shown). A step's number is its place, so adding or deleting one renumbers
// the later ones everywhere they're named: the manifest, `from=` on other slides, and seeds.exd.
import { cloneDeck, openSlide, saveSlide, fromScene } from "./edit.js";
import { applyFields, compileDeck, pictureAt, parseRef } from "./compile.js";
import { overrideTokens } from "./edit.js";
import { diffOps } from "./convert.js";

const refOf = (slug, step) => (step > 1 ? `${slug}:${step}` : slug);
/** How many steps a slide has (1 when it has none beyond its picture). */
export const stepCount = (deck, slug) => (deck.pictures.get(slug)?.steps.length ?? 0) + 1;

/** Rename slide keys (manifest refs, from=, seeds) by `map(step) → newStep | null`, for one slide. */
function renumber(d, slug, map) {
  const re = (ref) => {
    const [s, st] = parseRef(ref);
    if (s !== slug) return ref;
    const n = map(st);
    return n == null ? null : refOf(slug, n);
  };
  for (const e of d.order) if (e.ref) e.ref = re(e.ref) ?? e.ref;
  for (const pic of d.pictures.values()) if (pic.from) pic.from = re(pic.from) ?? pic.from;
  const seeds = new Map();
  for (const [k, v] of d.seeds) { const n = k.startsWith("@") ? k : re(k); if (n != null) seeds.set(n, v); }
  d.seeds = seeds;
}

/**
 * Add a step after step `after` of slide `slug`. The new step starts as a copy of that one (no changes of its own),
 * is shown right after it in the manifest, and keeps its seeds, so nothing wobbles when the talk moves onto it.
 * Returns { deck, ref } with the new step's ref.
 */
export function addStep(deck, slug, after) {
  const d = cloneDeck(deck), pic = d.pictures.get(slug);
  if (!pic) throw new Error(`no slide "${slug}"`);
  const n = pic.steps.length + 1;
  if (after < 1 || after > n) throw new Error(`slides/${slug}.exd has no step ${after}`);
  renumber(d, slug, (st) => (st > after ? st + 1 : st));
  pic.steps.splice(after - 1, 0, { title: null, tags: "", ops: [] });
  const ref = refOf(slug, after + 1), prevRef = refOf(slug, after);
  // in the manifest: right after the step it copies (or after the slide's last line, if that step isn't shown)
  let at = d.order.findIndex((e) => e.ref === prevRef);
  if (at < 0) at = d.order.map((e) => e.ref && parseRef(e.ref)[0] === slug).lastIndexOf(true);
  const like = d.order[at] ?? { depth: 1, series: null };
  d.order.splice(at + 1, 0, { depth: like.depth, ref, agenda: null, series: like.series ?? null, tags: null, mark: null, title: null });
  if (d.seeds.has(prevRef)) {
    const seeds = new Map();
    for (const [k, v] of d.seeds) { seeds.set(k, v); if (k === prevRef) seeds.set(ref, new Map(v)); }
    d.seeds = seeds;
  }
  check(d);
  return { deck: d, ref };
}

/**
 * Delete step `step` of slide `slug`. Later steps look exactly as they did: the deleted step's changes move into the
 * next one. Deleting step 1 makes step 2 the slide's picture. Refused (throws, with the reason) if another slide
 * starts from that step, or if it's the slide's only step.
 */
export function deleteStep(deck, slug, step) {
  const d = cloneDeck(deck), pic = d.pictures.get(slug);
  if (!pic) throw new Error(`no slide "${slug}"`);
  const n = pic.steps.length + 1;
  if (n < 2) throw new Error("it's the slide's only step: delete the slide instead");
  if (step < 1 || step > n) throw new Error(`slides/${slug}.exd has no step ${step}`);
  const ref = refOf(slug, step);
  for (const other of d.pictures.values()) if (other.from && refOf(...parseRef(other.from)) === ref)
    throw new Error(`slides/${other.slug}.exd starts from this step (from=${other.from})`);
  if (step === 1) {
    const st = pic.steps.shift();
    if (pic.from) pic.items.push(...st.ops);
    else foldInto(pic.items, st.ops, slug);
  } else {
    const [st] = pic.steps.splice(step - 2, 1);
    if (step - 2 < pic.steps.length) pic.steps[step - 2].ops.unshift(...st.ops); // the next step does them now
  }
  d.order = d.order.filter((e) => e.ref !== ref);
  d.seeds.delete(ref);
  renumber(d, slug, (s) => (s > step ? s - 1 : s));
  check(d);
  return { deck: d };
}

/** Apply a step's operations to a picture's own lines, so step 2 can become the picture. */
function foldInto(items, ops, slug) {
  const lineAt = (id) => items.findIndex((x) => !x.op && x.id === id);
  const useOf = (id) => { const i = id.indexOf("."); return i > 0 ? [items.find((x) => x.kind === "use" && x.id === id.slice(0, i)), id.slice(i + 1)] : []; };
  const placeAt = (after) => (after === undefined ? items.length : after === "" ? 0 : (() => {
    const i = items.findIndex((x) => !x.op && (x.id === after || String(after).startsWith(x.id + ".")));
    if (i < 0) throw new Error(`slides/${slug}.exd: ^${after}: no such element`);
    return i + 1;
  })());
  for (const op of structuredClone(ops)) {
    if (op.op === "add") { const it = op.item, after = it.after; delete it.after; items.splice(placeAt(after), 0, it); continue; }
    if (op.op === "remove") {
      const i = lineAt(op.id);
      if (i >= 0) { items.splice(i, 1); continue; }
      const [u, part] = useOf(op.id);
      if (u) { u.hide.push(part); continue; }
      throw new Error(`slides/${slug}.exd: - ${op.id}: no such element`);
    }
    const i = lineAt(op.id), { after, ...f } = op.f;
    if (i >= 0) {
      const el = items[i];
      applyFields(el, f);
      if (after !== undefined) { items.splice(i, 1); items.splice(placeAt(after), 0, el); }
      continue;
    }
    const [u, part] = useOf(op.id);
    if (!u || after !== undefined || f.style !== undefined) throw new Error(`can't make step 2 the picture: it changes ${op.id} in a way only a step can`);
    (u.over[part] ??= []).push(...overrideTokens({ ...f, p: f.p || {} }));
  }
}

function check(d) { d._memo = new Map(); compileDeck(d); }

// ── which steps an edit reaches ──────────────────────────────────────────────
const plain = (els) => els.map(({ inherited, part, r, ...e }) => structuredClone(e));
const KEYS = ["x", "y", "width", "height", "angle", "strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness",
  "opacity", "roundness", "text", "originalText", "fontSize", "fontFamily", "textAlign", "verticalAlign", "lineHeight", "points", "startBinding",
  "endBinding", "startArrowhead", "endArrowhead", "customData", "groupIds", "link", "locked", "fileId", "polygon"];
const J = JSON.stringify;

/**
 * Save an edit made on one step of a build-up, reaching the steps `scope` says:
 *   "later" (the default): this step and the ones after it. That's what a step's `~` lines mean already.
 *   "only":  this step alone. The next step gets lines that put back what was there.
 *   "all":   every step. The change goes into the slide's first picture, and stays on this step.
 * `opened` is openSlide(deck, ref); `elements` what Excalidraw has now. Options pass through to saveSlide.
 * Returns saveSlide's { deck, report, saved }.
 */
export function saveScoped(deck, opened, elements, scope = "later", opts = {}) {
  const [slug, step] = parseRef(opened.ref), pic = deck.pictures.get(slug), n = pic ? pic.steps.length + 1 : 1;
  if (!pic || scope === "later" || (scope === "only" && step === n) || (scope === "all" && step === 1)) return saveSlide(deck, opened, elements, opts);
  if (scope === "only") {
    const res = saveSlide(deck, opened, elements, opts);
    if (!res.saved) return res;
    const base = opts.current ?? deck;
    base._memo = new Map(); res.deck._memo = new Map();
    const was = plain(pictureAt(base, slug, step).elements), now = plain(pictureAt(res.deck, slug, step).elements);
    const back = diffOps(now, was);
    if (back.length) {
      const d = cloneDeck(res.deck);
      d.pictures.get(slug).steps[step - 1].ops.unshift(...back);
      check(d);
      res.deck = d;
    }
    return res;
  }
  // "all": make the same change on the first picture, then save this step on top (where an earlier step changed the
  // same property, this step still needs its own line to show the edit)
  const before = new Map(opened.elements.map((e) => [e.id, e])), now = new Map(elements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const base = opts.current ?? deck, first = openSlide(base, slug);
  const els = first.elements.filter((e) => !(before.has(e.id) && !now.has(e.id))).map((e) => {
    const was = before.get(e.id), is = now.get(e.id);
    if (!was || !is) return e;
    const out = { ...e };
    for (const k of KEYS) if (J(was[k]) !== J(is[k])) out[k] = structuredClone(is[k]);
    return out;
  });
  const firstIds = new Set(first.elements.map((e) => e.id));
  for (const e of elements) if (!e.isDeleted && !before.has(e.id) && !firstIds.has(e.id)) els.push(structuredClone(e));
  const one = saveSlide(base, first, els, {});
  if (!one.saved) return one;
  const ren = one.report.renamed, R = (id) => ren[id] ?? id;
  const mine = elements.map((e) => ({ ...e, id: R(e.id), containerId: e.containerId && R(e.containerId),
    startBinding: e.startBinding && { ...e.startBinding, elementId: R(e.startBinding.elementId) },
    endBinding: e.endBinding && { ...e.endBinding, elementId: R(e.endBinding.elementId) },
    boundElements: e.boundElements && e.boundElements.map((b) => ({ ...b, id: R(b.id) })) }));
  const again = openSlide(one.deck, opened.ref);
  const two = saveSlide(one.deck, again, mine, {});
  two.report.renamed = { ...ren, ...two.report.renamed };
  two.report.changed = [...one.report.changed, ...two.report.changed];
  two.report.added = [...one.report.added, ...two.report.added];
  two.report.removed = [...one.report.removed, ...two.report.removed];
  return two;
}

export { fromScene };
