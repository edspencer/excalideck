// Convert an .excalidraw deck (one frame per slide) into the deck format. Pure.
//
// What it shares, and what it leaves to a person:
// - Build-ups: a slide becomes a `step` of the slide before it when most of it is the same picture. An element is
//   linked to one on the previous slide exactly when the player's own match() pairs them (they morph into each
//   other); the step records only what changed. Lossless.
// - `from=`: a slide that returns to an earlier, non-adjacent one, when most of its elements are exact copies.
// - Styles: only exact repeats of the same look (3 uses or more). Look-alikes that differ are listed, not merged.
// - The agenda: a builder board (cards keyed "board card N") becomes one board picture, sections and cameras, when
//   the generated slides come out the same as the original ones; anything else stays an ordinary slide.
import { GUIDE_LINE } from "../store/rules.js";
import { loadScene, match, parseFrameName } from "../scene.js";
import { fromExcalidraw, printElement, resolve, defaults, same, textSize, r2, isLine, hashSeed } from "./format.js";
import { emptyDeck, printItem } from "./deck.js";
import { compileDeck, agendaView, throughCamera, pictureAt } from "./compile.js";

export const STYLE_PROPS = ["stroke", "fill", "fillStyle", "sw", "line", "rough", "op", "round", "color", "fs", "font", "align", "valign", "lh", "start", "end"];
const RESERVED = new Set(["overview", "focus", "zoom"]);

export function slugify(s, max = 24) {
  const t = String(s).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1), at = cut.lastIndexOf("-");
  return (at > max / 2 ? cut.slice(0, at) : t.slice(0, max)).replace(/-+$/, ""); // whole words when they fit
}
const LETTER = { rect: "r", oval: "o", diamond: "d", text: "t", arrow: "a", line: "l", image: "img", draw: "draw", embed: "embed", raw: "x" };
function uniq(base, used) { let id = base, n = 2; while (used.has(id) || RESERVED.has(id)) id = `${base}-${n++}`; used.add(id); return id; }

/**
 * Convert. opts: { styles, steps, from, agenda } (all true by default; turn one off to measure what it saves).
 * Returns { deck, report } where report.ids[i] maps slide i's Excalidraw ids to format ids.
 */
export function convert(data, opts = {}) {
  const o = { styles: true, steps: true, from: true, agenda: true, ...opts };
  const deck = emptyDeck();
  const all = (data.elements || []).filter((e) => !e.isDeleted), byId = new Map(all.map((e) => [e.id, e]));
  const zOf = new Map(all.map((e, i) => [e.id, i])), legacy = (e) => (o.legacyZ === false ? e.seed : { seed: e.seed, z: zOf.get(e.id) });
  const labelOf = new Map();
  for (const e of all) if (e.type === "text" && e.containerId && byId.has(e.containerId)) labelOf.set(e.containerId, e);
  const scene = loadScene(data);
  deck.background = scene.bg;
  const S = scene.slides;
  const sizes = new Map();
  for (const s of S) { const k = `${s.w}x${s.h}`; sizes.set(k, (sizes.get(k) || 0) + 1); }
  deck.size = [...sizes].sort((a, b) => b[1] - a[1])[0][0].split("x").map(Number);
  const report = { ids: [], steps: [], froms: [], agenda: [], agendaRejected: [], styles: [], raw: [] };

  // images: short names
  const imgName = new Map();
  for (const [fid, f] of Object.entries(data.files || {})) {
    const ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg" }[f.mimeType] || "bin";
    const name = uniq(`img-${slugify(fid, 8) || "x"}`, new Set(imgName.values())) + "." + ext;
    imgName.set(fid, name);
    deck.images.set(name, { mimeType: f.mimeType, dataURL: f.dataURL });
  }
  const groups = new Map(), groupOf = (g) => groups.get(g) ?? (groups.set(g, `g${groups.size + 1}`), groups.get(g));

  // each slide's raw elements in drawing order (labels travel with their shape)
  const rawOf = S.map((s) => all.filter((e) => e.frameId === s.id && !(e.type === "text" && e.containerId && byId.has(e.containerId))));

  /** Format elements for raw elements, with ids from `ids` (Excalidraw id → format id). */
  const toFormat = (raws, s, ids) => raws.map((e) => {
    const el = fromExcalidraw(e, labelOf.get(e.id), s.x, s.y, (x) => ids.get(x) ?? x, groupOf);
    el.id = ids.get(e.id);
    if (el.p.file) el.p.file = imgName.get(el.p.file) ?? el.p.file;
    if (el.kind === "raw") { el.raw = { ...el.raw }; report.raw.push(el.id); }
    return el;
  });
  const readable = (e) => {
    const lab = labelOf.get(e.id), key = e.customData?.excalideck?.key;
    const k = { rectangle: "rect", ellipse: "oval", diamond: "diamond", text: "text", arrow: "arrow", line: "line", image: "image", freedraw: "draw", embeddable: "embed" }[e.type] || "raw";
    return slugify(lab?.text ?? (e.type === "text" ? e.text : key ?? ""), 20) || LETTER[k];
  };

  // ── the agenda ─────────────────────────────────────────────────────────────
  const agendaIdx = new Set(), entries = new Array(S.length).fill(null);
  if (o.agenda) detectAgenda();
  function detectAgenda() {
    const keyOf = (e) => e.customData?.excalideck?.key;
    const cand = S.map((s, i) => i).filter((i) => rawOf[i].some((e) => /^board card \d+$/.test(keyOf(e) || "")));
    const baseI = cand.find((i) => !S[i].view);
    if (baseI == null) return;
    const s0 = S[baseI], used = new Set(), ids = new Map();
    for (const e of rawOf[baseI]) ids.set(e.id, uniq(readable(e), used));
    const items = toFormat(rawOf[baseI], s0, ids);
    const cardNo = (e) => { const m = /^board card (\d+)/.exec(keyOf(e) || ""); return m ? +m[1] : null; };
    const sections = [];
    rawOf[baseI].forEach((e, j) => {
      const n = cardNo(e); if (n == null) return;
      items[j].p.section = `s${n}`;
      if (keyOf(e) === `board card ${n}`) {
        const title = (labelOf.get(e.id)?.text ?? `Topic ${n}`).replace(/\n/g, " ");
        sections.push({ n, id: null, card: items[j].id, title });
      }
    });
    sections.sort((a, b) => a.n - b.n);
    const sUsed = new Set();
    for (const s of sections) { s.id = uniq(slugify(s.title, 16) || `s${s.n}`, sUsed); for (const it of items) if (it.p.section === `s${s.n}`) it.p.section = s.id; }
    const title = parseFrameName(s0.name, baseI).title;
    const board = { slug: "agenda-board", board: true, title, tags: "", items, steps: [], variants: [] };
    // pair a candidate slide's elements with the board's by (type, key, text)
    const sig = (e) => `${e.type}|${keyOf(e) ?? ""}|${e.text ?? labelOf.get(e.id)?.text ?? ""}`;
    const baseBySig = new Map();
    rawOf[baseI].forEach((e, j) => { (baseBySig.get(sig(e)) || baseBySig.set(sig(e), []).get(sig(e))).push(j); });
    const pairUp = (i) => { const q = new Map([...baseBySig].map(([k, v]) => [k, [...v]])); return rawOf[i].map((e) => q.get(sig(e))?.shift() ?? null); };
    const W = deck.size[0], H = deck.size[1];
    const variants = new Map(); // `${state} ${id}` → props
    const plan = [];
    // first pass: each candidate's kind and section, which cards it shows as covered, and how covered and current
    // cards look. A card counts as covered on a slide when it looks different from the board (and isn't current).
    for (const i of cand) {
      const s = S[i];
      if (s.w !== W || s.h !== H) continue;
      let kind = "overview", sec = null;
      if (s.view) {
        for (const sc of sections) for (const k of ["zoom", "focus"]) {
          const card = items.find((it) => it.id === sc.card), v = agendaView(k, { x: card.x, y: card.y, w: card.w, h: card.h }, W, H);
          if (!sec && v.every((x, t) => Math.abs(x - s.view[t]) < 0.011)) { kind = k; sec = sc; }
        }
        if (!sec) continue;
      }
      const pairs = pairUp(i);
      if (pairs.some((j) => j == null)) continue;
      const fm = toFormat(rawOf[i], s, new Map(rawOf[i].map((e, t) => [e.id, items[pairs[t]].id])));
      const sc = s.view ? W / s.view[2] : 1, lit = new Set(), diffs = [];
      fm.forEach((el, t) => {
        const base = items[pairs[t]], secId = base.p.section;
        if (!secId) return;
        const R = resolve(el), RB = resolve(base), d = {};
        for (const k of [...STYLE_PROPS, "sat", "grid"]) {
          if (el.text == null && ["fs", "font", "align", "valign", "lh", "color"].includes(k)) continue;
          let v = R[k]; if (v != null && sc !== 1 && ["sw", "fs", "grid"].includes(k)) v = r2(v / sc);
          if (!same(v, RB[k]) && !(typeof v === "number" && typeof RB[k] === "number" && Math.abs(v - RB[k]) < 0.006)) d[k] = v;
        }
        if (Object.keys(d).length && secId !== sec?.id) lit.add(secId);
        diffs.push([base.id, secId, d]);
      });
      for (const [id, secId, d] of diffs) {
        const state = sec && secId === sec.id ? "current" : lit.has(secId) ? "visited" : null;
        if (state && !variants.has(`${state} ${id}`)) variants.set(`${state} ${id}`, d);
      }
      plan.push({ i, kind, sec, lit });
    }
    // whether a focus or zoom marks its card as covered: does the next agenda slide show it covered?
    plan.forEach((p, k) => {
      if (!p.sec) return;
      const next = plan[k + 1], marked = next ? next.lit.has(p.sec.id) : p.kind === "zoom";
      if (marked !== (p.kind === "zoom")) p.mark = marked;
    });
    // current = what a current card shows beyond a visited one
    for (const [key, d] of variants) {
      if (!key.startsWith("current ")) continue;
      const v = variants.get("visited " + key.slice(8));
      if (v) for (const k of Object.keys(d)) if (same(v[k], d[k])) delete d[k];
    }
    // `only=overview`: on the whole board but on none of the camera slides (plan entries hold no pairs; work them out)
    for (const it of items) {
      const inViews = plan.some((p) => p.kind !== "overview" && pairUp(p.i).some((j) => j != null && items[j] === it));
      if (plan.some((p) => p.kind !== "overview") && !inViews) it.p.only = "overview";
    }
    for (const [key, d] of variants) {
      if (!Object.keys(d).length) continue;
      const [state, id] = key.split(" ");
      board.variants.push({ state, id, f: { p: d } });
    }
    board.variants.sort((a, b) => (a.state === b.state ? 0 : a.state === "visited" ? -1 : 1) || items.findIndex((x) => x.id === a.id) - items.findIndex((x) => x.id === b.id));
    // second pass: generate them all, in order, and keep each one only if it comes out the same as the original
    const trial = emptyDeck(); Object.assign(trial, { size: deck.size, board, agenda: { board: board.slug, style: "drawing", legacy: true, sections: sections.map(({ id, card, title }) => ({ id, card, title })) } });
    const mk = (p) => { const s = S[p.i]; return { depth: s.depth, ref: null, agenda: { kind: p.kind, section: p.sec?.id ?? null }, series: s.series, tags: tagsOf(s.name), mark: p.mark ?? null, title: null }; };
    trial.order = plan.map(mk);
    const out = plan.length ? compileDeck(trial) : [];
    plan.forEach((p, k) => {
      const s = S[p.i], pairs = pairUp(p.i), ids = new Map(rawOf[p.i].map((e, t) => [e.id, items[pairs[t]].id]));
      const bad = compareSlide(toFormat(rawOf[p.i], s, ids), out[k].elements);
      if (bad.length) { report.agendaRejected.push({ slide: p.i + 1, why: bad.slice(0, 5) }); return; }
      const entry = trial.order[k], own = parseFrameName(s.name, p.i).title;
      if (own !== out[k].title) entry.title = own;
      entries[p.i] = entry; agendaIdx.add(p.i);
      report.agenda.push({ slide: p.i + 1, kind: p.kind, section: p.sec?.id ?? null });
      report.ids[p.i] = ids;
      entry._seeds = new Map(rawOf[p.i].map((e, t) => [items[pairs[t]].id, legacy(e)]));
    });
    if (agendaIdx.size) { deck.board = board; deck.agenda = trial.agenda; }
  }

  // ── pictures and steps ─────────────────────────────────────────────────────
  const state = new Array(S.length).fill(null); // { file, step, els: format elements, ids: Map(excalidraw id → format id) }
  const files = new Map(), fileUsed = new Set(["agenda-board"]);
  for (let i = 0; i < S.length; i++) {
    if (agendaIdx.has(i)) continue;
    const s = S[i], fr = parseFrameName(s.name, i), raws = rawOf[i];
    const head = { title: fr.title, tags: tagsOf(s.name), ...(s.w !== deck.size[0] || s.h !== deck.size[1] ? { size: [r2(s.w), r2(s.h)] } : {}) };
    // standalone
    const standalone = () => {
      const used = new Set(), ids = new Map();
      for (const e of raws) ids.set(e.id, uniq(readable(e), used));
      return { els: toFormat(raws, s, ids), ids, used };
    };
    let best = null;
    const alone = standalone(), aloneCost = alone.els.map(printElement).join("\n").length;
    const tryBase = (j, how) => {
      const b = state[j]; if (!b) return;
      const pairs = pairWith(j, i, how === "step");
      const inherited = pairs.size;
      if (how === "step" && inherited < raws.length * 0.5) return;
      if (how === "from") { const exact = [...pairs].filter(([bi, aj]) => exactSame(byId.get(bi), byId.get(aj), S[i], S[j])).length; if (exact < raws.length * 0.6) return; }
      const used = new Set(how === "step" ? files.get(b.file).used : [...b.els.map((e) => e.id)]);
      for (const e of b.els) used.add(e.id);
      const ids = new Map();
      for (const e of raws) { const a = pairs.get(e.id); ids.set(e.id, a ? b.ids.get(a) : null); }
      for (const e of raws) if (!ids.get(e.id)) ids.set(e.id, uniq(readable(e), used));
      // a kind can't change in place: remove and add instead
      const els = toFormat(raws, s, ids), baseById = new Map(b.els.map((e) => [e.id, e]));
      els.forEach((el) => { const be = baseById.get(el.id); if (be && be.kind !== el.kind) { const nid = uniq(el.id + "-new", used); for (const [k, v] of ids) if (v === el.id) ids.set(k, nid); } });
      const els2 = toFormat(raws, s, ids);
      const ops = diffOps(b.els, els2);
      const cost = ops.map(printItem).join("\n").length + 40;
      if (cost < aloneCost * (how === "step" ? 0.7 : 0.6) && (!best || cost < best.cost)) best = { how, j, ops, els: els2, ids, used, cost };
    };
    const prev = i - 1;
    if (o.steps && prev >= 0 && state[prev]) tryBase(prev, "step");
    if (o.from) for (let j = i - 2; j >= Math.max(0, i - 16); j--) if (state[j]) tryBase(j, "from");
    if (best?.how === "step") {
      const b = state[best.j], f = files.get(b.file);
      f.pic.steps.push({ ...head, ops: best.ops });
      for (const id of best.used) f.used.add(id);
      state[i] = { file: b.file, step: f.pic.steps.length + 1, els: best.els, ids: best.ids };
      report.steps.push({ slide: i + 1, of: best.j + 1, ops: best.ops.length });
    } else {
      const slug = uniq(slugify(fr.title, 28) || `slide-${i + 1}`, fileUsed);
      let pic, used;
      if (best?.how === "from") {
        const b = state[best.j];
        pic = { slug, ...head, from: b.step > 1 ? `${b.file}:${b.step}` : b.file, items: best.ops, steps: [] };
        used = best.used;
        state[i] = { file: slug, step: 1, els: best.els, ids: best.ids };
        report.froms.push({ slide: i + 1, from: best.j + 1, ops: best.ops.length });
      } else {
        pic = { slug, ...head, items: alone.els, steps: [] };
        used = alone.used;
        state[i] = { file: slug, step: 1, els: alone.els, ids: alone.ids };
      }
      files.set(slug, { pic, used });
      deck.pictures.set(slug, pic);
    }
    report.ids[i] = state[i].ids;
  }

  // ── the order, with the outline ────────────────────────────────────────────
  for (let i = 0; i < S.length; i++) {
    const s = S[i];
    if (entries[i]) { const { _seeds, ...e } = entries[i]; deck.order.push(e); deck.seeds.set(seedKey(e, deck.order), _seeds); continue; }
    const st = state[i], ref = st.step > 1 ? `${st.file}:${st.step}` : st.file;
    deck.order.push({ depth: s.depth, ref, agenda: null, series: s.series, tags: null, mark: null });
    deck.seeds.set(ref, new Map(rawOf[i].map((e) => [st.ids.get(e.id), legacy(e)])));
  }
  // drop seeds that equal the id-made default
  for (const m of deck.seeds.values()) for (const [id, sd] of m) if (sd === hashSeed(id)) m.delete(id);
  if (o.seeds === false) deck.seeds.clear();

  if (o.styles) report.styles = extractStyles(deck);
  report.nearMatches = nearMatches(deck);
  deck.pre = { excalideck: [GUIDE_LINE] };
  return { deck, report };

  // ── helpers that need the slides ───────────────────────────────────────────
  function pairWith(j, i, viaMatch) {
    // Excalidraw id on slide i → Excalidraw id on slide j
    const out = new Map(), usedA = new Set();
    if (viaMatch) for (const p of match(S[j], S[i])) if (p.a && p.b && byId.get(p.a.id) && byId.get(p.b.id)) { out.set(p.b.id, p.a.id); usedA.add(p.a.id); }
    for (const e of rawOf[i]) {
      if (out.has(e.id)) continue;
      const a = rawOf[j].find((x) => !usedA.has(x.id) && exactSame(x, e, S[j], S[i]));
      if (a) { out.set(e.id, a.id); usedA.add(a.id); }
    }
    return out;
  }
  function exactSame(a, b, sa, sb) {
    if (!a || !b || a.type !== b.type) return false;
    const fa = fromExcalidraw(a, labelOf.get(a.id), sa.x, sa.y), fb = fromExcalidraw(b, labelOf.get(b.id), sb.x, sb.y);
    fa.id = fb.id = ""; for (const k of ["from", "to"]) { delete fa.p[k]; delete fb.p[k]; }
    return printElement(fa) === printElement(fb);
  }
}

function tagsOf(name) { return [...String(name).matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim()).filter(Boolean).join(" "); }
function seedKey(entry, order) {
  const { kind, section } = entry.agenda, base = `@${kind}${section ? "." + section : ""}`;
  const n = order.filter((e) => e.agenda && e.agenda.kind === kind && e.agenda.section === section).length;
  return n > 1 ? `${base}.${n}` : base;
}

/** The `~`, `+` and `-` lines that turn `base` (format elements) into `next`, keeping drawing order. */
export function diffOps(base, next) {
  const ops = [], nextIds = new Set(next.map((e) => e.id)), baseById = new Map(base.map((e) => [e.id, e]));
  for (const e of base) if (!nextIds.has(e.id)) ops.push({ op: "remove", id: e.id });
  // which inherited elements keep their order: the longest run already in base order
  const inh = next.filter((e) => baseById.has(e.id)), pos = new Map(base.map((e, i) => [e.id, i]));
  const stable = lis(inh.map((e) => pos.get(e.id))).map((k) => inh[k].id);
  const stableSet = new Set(stable);
  const work = base.filter((e) => stableSet.has(e.id)).map((e) => e.id);
  next.forEach((e, k) => {
    const pred = k ? next[k - 1].id : "";
    const be = baseById.get(e.id);
    let after;
    if (!be || !stableSet.has(e.id)) {
      const at = pred === "" ? 0 : work.indexOf(pred) + 1;
      after = at === work.length ? undefined : pred;
      work.splice(at, 0, e.id);
    }
    if (!be) { const item = { ...e }; if (after !== undefined) item.after = after; ops.push({ op: "add", item }); return; }
    const f = fieldDiff(be, e);
    if (after !== undefined) f.after = after;
    if (Object.keys(f).length > 1 || Object.keys(f.p).length) ops.push({ op: "change", id: e.id, f, kind: e.kind });
  });
  return ops;
}
function fieldDiff(a, b) {
  const f = { p: {} };
  if (a.text !== b.text) f.text = b.text;
  if (a.style !== b.style) f.style = b.style;
  if (Math.abs(a.x - b.x) > 0.004 || Math.abs(a.y - b.y) > 0.004) { f.x = b.x; f.y = b.y; }
  const sa = sizeOf(a), sb = sizeOf(b);
  if (sa && sb && (Math.abs(sa[0] - sb[0]) > 0.004 || Math.abs(sa[1] - sb[1]) > 0.004 || (a.w == null) !== (b.w == null))) { if (b.w != null) { f.w = b.w; f.h = b.h; } else { f.w = r2(sb[0]); f.h = r2(sb[1]); } }
  const D = defaults(b.kind);
  for (const k of new Set([...Object.keys(a.p), ...Object.keys(b.p)])) {
    const va = k in a.p ? a.p[k] : D[k], vb = k in b.p ? b.p[k] : D[k];
    if (!same(va, vb)) f.p[k] = vb;
  }
  if (JSON.stringify(a.extras || {}) !== JSON.stringify(b.extras || {})) f.extras = b.extras || {};
  if (JSON.stringify(a.lextras || {}) !== JSON.stringify(b.lextras || {})) f.lextras = b.lextras || {};
  return f;
}
function sizeOf(e) {
  if (e.w != null) return [e.w, e.h];
  const R = resolve(e);
  if (e.kind === "text") return textSize(e.text, R.fs, R.font, R.lh);
  return null; // lines: follows the points
}
function lis(a) { // indices of a longest increasing subsequence
  const tails = [], prev = new Array(a.length);
  a.forEach((v, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (a[tails[m]] < v) lo = m + 1; else hi = m; }
    prev[i] = lo ? tails[lo - 1] : -1; tails[lo] = i;
  });
  const out = []; for (let i = tails.at(-1) ?? -1; i >= 0; i = prev[i]) out.unshift(i);
  return out;
}

/** Compare two slides' format elements by id and resolved property. Returns what differs (empty when the same). */
export function compareSlide(want, got, styles) {
  const bad = [], gotById = new Map(got.map((e) => [e.id, e]));
  if (want.length !== got.length) bad.push(`count ${want.length} vs ${got.length}`);
  want.forEach((w, i) => {
    const g = gotById.get(w.id);
    if (!g) { bad.push(`missing ${w.id}`); return; }
    if (got[i]?.id !== w.id) bad.push(`order at ${i}: ${w.id} vs ${got[i]?.id}`);
    const Rw = resolve(w, styles), Rg = g.r || resolve(g, styles);
    const pointy = isLine(w.kind) || w.kind === "draw";
    if (pointy) { // where the points are, however they're written
      const pa = absPts(w, Rw), pb = absPts(g, Rg);
      if (pa.length !== pb.length || pa.some((q, t) => Math.abs(q[0] - pb[t][0]) > 0.02 || Math.abs(q[1] - pb[t][1]) > 0.02)) bad.push(`${w.id}.points`);
    }
    for (const k of Object.keys(Rw)) {
      if (pointy && (k === "pts" || k === "p0")) continue;
      if (k === "section" || k === "only") continue;
      const a = Rw[k], b = Rg[k];
      if (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) > 0.02 : !same(a, b) && !(k === "from" || k === "to" || k === "pts" || k === "p0") ) bad.push(`${w.id}.${k} ${a} vs ${b}`);
      if ((k === "pts" || k === "p0") && !samePts(a, b)) bad.push(`${w.id}.${k}`);
    }
    if (!pointy) for (const k of ["x", "y"]) if (Math.abs(w[k] - g[k]) > 0.02) bad.push(`${w.id}.${k} ${w[k]} vs ${g[k]}`);
    const sw = sizeOf(w), sg = g.w != null ? [g.w, g.h] : sizeOf(g);
    if (sw && sg && (Math.abs(sw[0] - sg[0]) > 0.03 || Math.abs(sw[1] - sg[1]) > 0.03)) bad.push(`${w.id}.size ${sw} vs ${sg}`);
    if (w.text !== g.text) bad.push(`${w.id}.text`);
  });
  return bad;
}
const absPts = (e, R) => { const p = String(R.p0 || "0,0").split(",").map(Number), rest = String(R.pts || "").split(";").filter(Boolean).map((q) => q.split(",").map(Number)); return [p, ...rest].map(([x, y]) => [e.x + x, e.y + y]); };
const samePts = (a, b) => { const p = (s) => String(s || "").split(/[;,]/).filter(Boolean).map(Number); const x = p(a), y = p(b); return x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < 0.03); };

/** Exact repeats of a look become styles. Returns what it made. */
function extractStyles(deck) {
  const els = [];
  for (const pic of deck.pictures.values()) {
    for (const it of pic.items) els.push(it.op === "add" ? it.item : it.op ? null : it);
    for (const st of pic.steps) for (const op of st.ops) if (op.op === "add") els.push(op.item);
  }
  if (deck.board) els.push(...deck.board.items);
  const keyOf = (el) => {
    if (!el || el.kind === "raw" || !el.p) return null;
    const p = {}; for (const k of STYLE_PROPS) if (k in el.p) p[k] = el.p[k];
    if (Object.keys(p).length < 2) return null;
    return el.kind + " " + JSON.stringify(p);
  };
  const counts = new Map();
  for (const el of els) { const k = keyOf(el); if (k) counts.set(k, (counts.get(k) || 0) + 1); }
  const names = new Set(), made = [];
  for (const [k, n] of [...counts].sort((a, b) => b[1] - a[1])) {
    if (n < 3) continue;
    const sp = k.indexOf(" "), kind = k.slice(0, sp), p = JSON.parse(k.slice(sp + 1));
    const name = uniqName(styleName(kind, p), names);
    deck.styles.set(name, { name, kind, base: null, p });
    made.push({ name, uses: n });
    for (const el of els) if (keyOf(el) === k) { el.style = name; for (const pk of Object.keys(p)) delete el.p[pk]; }
  }
  return made;
}
function uniqName(base, used) { let n = base, i = 2; while (used.has(n)) n = `${base}-${i++}`; used.add(n); return n; }
const COLOURS = { "#1971c2": "blue", "#a5d8ff": "blue", "#e7f5ff": "blue", "#2f9e44": "green", "#b2f2bb": "green", "#ebfbee": "green", "#d3f9d8": "green",
  "#6741d9": "violet", "#d0bfff": "violet", "#9c36b5": "grape", "#f08c00": "yellow", "#ffec99": "yellow", "#e8590c": "orange", "#ffd8a8": "orange",
  "#e03131": "red", "#ffc9c9": "red", "#0c8599": "cyan", "#99e9f2": "cyan", "#099268": "teal", "#96f2d7": "teal", "#c2255c": "pink",
  "#495057": "grey", "#868e96": "grey", "#e9ecef": "grey", "#1e1e1e": "black", "#ffffff": "white" };
function styleName(kind, p) {
  const word = { rect: "box", oval: "oval", diamond: "diamond", text: "text", arrow: "arrow", line: "line", image: "image" }[kind] || kind;
  const c = COLOURS[String(p.stroke ?? p.color ?? "").toLowerCase()] ?? COLOURS[String(p.fill ?? "").toLowerCase()] ?? "plain";
  const bits = [c, word];
  if (p.line && p.line !== "solid") bits.push(p.line);
  if (p.font === 3) bits.push("mono");
  if (p.fs) bits.push(String(Math.round(p.fs)));
  return bits.join("-");
}

/** Look-alikes worth a person's decision: shapes with the same label drawn in different looks or sizes. Counted on
 *  the converted deck, so a shape a build-up inherits, or the agenda's camera, counts once. */
function nearMatches(deck) {
  const groups = new Map();
  const visit = (el, where) => {
    if (!el || el.op || !el.text || !["rect", "oval", "diamond"].includes(el.kind)) return;
    const R = resolve(el, deck.styles), text = el.text.replace(/\s+/g, " ").trim();
    const look = JSON.stringify([el.kind, R.stroke, R.fill, R.line, R.sw, R.rough, R.op, R.fs, R.color, R.align, R.valign]);
    const g = groups.get(text) || groups.set(text, { text, uses: 0, looks: new Map(), sizes: new Set(), where: new Set() }).get(text);
    g.uses++; g.looks.set(look, (g.looks.get(look) || 0) + 1); g.sizes.add(`${Math.round(el.w)}x${Math.round(el.h)}`); g.where.add(where);
  };
  for (const pic of deck.pictures.values()) {
    for (const it of pic.items) visit(it.op === "add" ? it.item : it, pic.slug);
    for (const st of pic.steps) for (const op of st.ops) if (op.op === "add") visit(op.item, pic.slug);
  }
  if (deck.board) for (const it of deck.board.items) visit(it, deck.board.slug);
  return [...groups.values()].filter((g) => g.uses >= 3 && (g.looks.size > 1 || g.sizes.size > 1))
    .map((g) => ({ text: g.text, uses: g.uses, looks: [...g.looks].map(([k, n]) => ({ look: JSON.parse(k), n })), sizes: [...g.sizes], files: [...g.where] }))
    .sort((a, b) => b.looks.length - a.looks.length || b.uses - a.uses);
}
export { pictureAt, throughCamera, isLine };
