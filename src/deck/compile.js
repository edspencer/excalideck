// Compile a deck model into slides, and slides into an .excalidraw scene: what the player reads and what `export`
// writes. Pure.
//
// The order of precedence, one property at a time: a step's change > the instance (a line's own keys, or a `use`
// line's part.key=) > an outer component's override of an inner one > the inner component's own line > the style
// chain > the defaults.
import { resolve, toExcalidraw, hashSeed, defaults, FORMAT_ONLY, textSize, isLine } from "./format.js";
import { agendaPlan, agendaStates, renderState, addAlts, sectionBlocks, W as AW, H as AH } from "./agenda.js";
import { overrideFields } from "./deck.js";

const clone = (x) => structuredClone(x);
const AGENDA_SEED_KEY = (kind, section, n) => `@${kind}${section ? "." + section : ""}${n > 1 ? "." + n : ""}`;

// ── components ───────────────────────────────────────────────────────────────
/** A `use` line as plain elements: ids are `<instance>.<part>`, positions are offset and (with WxH) scaled. */
export function expandUse(u, deck, over = u.over, hide = u.hide, depth = 0, root = null) {
  root ??= { id: u.id, comp: u.comp, prefix: "", at: [u.x, u.y] }; // the `use` line on the slide: a nested part's overrides go there
  const comp = deck.components.get(u.comp);
  if (!comp) throw new Error(`no component "${u.comp}" (used by ${u.id})`);
  if (depth > 10) throw new Error(`components nested too deep at ${u.id}`);
  const sx = u.w != null && comp.w ? u.w / comp.w : 1, sy = u.h != null && comp.h ? u.h / comp.h : 1;
  const out = [], partIds = new Set(comp.items.map((it) => it.id));
  const ren = (id) => (partIds.has(String(id).split("@")[0]) ? `${u.id}.${id}` : id);
  for (const it of comp.items) {
    if (hide.includes(it.id)) continue;
    if (it.kind === "use") {
      // the outer component's own overrides of this inner use, then the instance's (which win)
      const mine = {}, myHide = [...it.hide];
      for (const [k, v] of Object.entries(it.over)) mine[k] = [...v];
      for (const [k, v] of Object.entries(over)) {
        if (k.startsWith(it.id + ".")) (mine[k.slice(it.id.length + 1)] ??= []).push(...v);
      }
      for (const h of hide) if (h.startsWith(it.id + ".")) myHide.push(h.slice(it.id.length + 1));
      const inner = { ...it, id: `${u.id}.${it.id}`, x: u.x + it.x * sx, y: u.y + it.y * sy };
      if (sx !== 1 || sy !== 1) { const [iw, ih] = componentSize(deck, it.comp); inner.w = (it.w ?? iw) * sx; inner.h = (it.h ?? ih) * sy; } // a resized copy resizes what's in it
      out.push(...expandUse(inner, deck, mine, myHide, depth + 1, { ...root, prefix: `${root.prefix}${it.id}.` }));
      continue;
    }
    const el = clone(it);
    el.id = `${u.id}.${it.id}`;
    el.x = u.x + it.x * sx; el.y = u.y + it.y * sy;
    if (el.w != null) { el.w *= sx; el.h *= sy; }
    if (sx !== 1 || sy !== 1) for (const k of ["pts", "p0"]) if (el.p[k] != null) el.p[k] = scalePts(el.p[k], sx, sy); // and its lines and arrows
    for (const k of ["from", "to"]) if (el.p[k]) el.p[k] = ren(el.p[k]);
    el.part = { instance: root.id, comp: root.comp, path: root.prefix + it.id, at: root.at }; // at: where the copy is
    if (over[it.id]) applyFields(el, overrideFields(over[it.id]));
    out.push(el);
  }
  return out;
}

const rd = (v) => Math.round(v * 100) / 100;
export function scalePts(pts, sx, sy) { return String(pts).split(";").filter(Boolean).map((q) => { const [x, y] = q.split(",").map(Number); return `${rd(x * sx)},${rd(y * sy)}`; }).join(";"); }

export function applyFields(el, f) {
  for (const k of ["text", "style", "x", "y", "w", "h", "extras", "lextras"]) if (f[k] !== undefined) el[k] = f[k];
  for (const [k, v] of Object.entries(f.p || {})) { if (v === undefined) delete el.p[k]; else el.p[k] = v; }
  if (f.extras && !Object.keys(f.extras).length) delete el.extras;
  if (f.lextras && !Object.keys(f.lextras).length) delete el.lextras;
}

/** A component's own shapes, as a slide of their own (for editing it): nested uses expanded, at the component's 0,0. */
export function componentElements(deck, name) {
  const comp = deck.components.get(name);
  if (!comp) throw new Error(`no component "${name}"`);
  return applyOps([], comp.items, deck, `component ${name}`);
}
/** How big a component is: its WxH, or what its shapes cover. */
export function componentSize(deck, name) {
  const comp = deck.components.get(name);
  if (comp?.w != null) return [comp.w, comp.h];
  const els = componentElements(deck, name);
  let w = 1, h = 1;
  for (const e of els) { const [ew, eh] = e.w != null ? [e.w, e.h] : e.kind === "text" ? textSize(e.text, resolve(e, deck.styles).fs, resolve(e, deck.styles).font, resolve(e, deck.styles).lh) : [0, 0]; w = Math.max(w, e.x + ew); h = Math.max(h, e.y + eh); }
  return [Math.ceil(w), Math.ceil(h)];
}

// ── pictures and steps ───────────────────────────────────────────────────────
function place(list, el, after) {
  if (after === undefined) { list.push(el); return; }
  if (after === "") { list.unshift(el); return; }
  const i = list.findIndex((e) => e.id === after);
  if (i < 0) throw new Error(`^${after}: no such element`);
  list.splice(i + 1, 0, el);
}
function expandItem(it, deck) {
  const els = it.kind === "use" ? expandUse(it, deck) : [clone(it)];
  for (const e of els) delete e.after;
  return els;
}
function applyOps(list, ops, deck, where) {
  for (const op of ops) {
    try {
      if (op.op === "remove") {
        const n = list.length;
        for (let i = list.length - 1; i >= 0; i--) if (list[i].id === op.id || list[i].id.startsWith(op.id + ".")) list.splice(i, 1);
        if (list.length === n) throw new Error(`- ${op.id}: no such element`);
      } else if (op.op === "change") {
        const i = list.findIndex((e) => e.id === op.id);
        if (i < 0 && moveCopy(list, op)) continue;
        if (i < 0) throw new Error(`~ ${op.id}: no such element`);
        const el = list[i];
        applyFields(el, op.f);
        if (op.f.after !== undefined) { list.splice(i, 1); place(list, el, op.f.after); }
      } else {
        const it = op.op === "add" ? op.item : op;
        const els = expandItem(it, deck);
        for (const e of els) if (list.some((x) => x.id === e.id)) throw new Error(`${e.id} is already on this slide`);
        if (it.after !== undefined) { let a = it.after; for (const e of els) { place(list, e, a); a = e.id; } }
        else list.push(...els);
      }
    } catch (e) { e.message = `${where}: ${e.message}`; throw e; }
  }
  return list;
}

/**
 * `~ copy x,y` on a later step: the whole copy (every part of that `use`) moves so it sits at x,y, as its `use`
 * line would say. Only a position: anything else about a copy changes part by part (`~ copy.part …`).
 */
function moveCopy(list, op) {
  const parts = list.filter((e) => e.part?.instance === op.id);
  if (!parts.length) return false;
  const { x, y, ...rest } = op.f, other = Object.keys(rest).filter((k) => k !== "p" || Object.keys(rest.p).length);
  if (x === undefined || other.length) throw new Error(`~ ${op.id}: a whole copy can only move (x,y); change its parts as ${op.id}.<part>`);
  const [ax, ay] = parts[0].part.at, dx = x - ax, dy = y - ay;
  for (const e of parts) { e.x += dx; e.y += dy; e.part = { ...e.part, at: [x, y] }; }
  return true;
}

/** Parse a slide reference ("slug" or "slug:2") into [slug, step], step 1 being the picture itself. */
export const parseRef = (ref) => { const m = /^(.+?)(?::(\d+))?$/.exec(ref); return [m[1], m[2] ? +m[2] : 1]; };

/** The elements of a picture at a step (1 = the picture itself), with each step's header. Memoised per deck. */
export function pictureAt(deck, slug, step = 1, seen = new Set()) {
  const memo = (deck._memo ??= new Map()), key = `${slug}:${step}`;
  if (memo.has(key)) return memo.get(key);
  const pic = deck.pictures.get(slug);
  if (!pic) throw new Error(`no slide "${slug}" (slides/${slug}.exd)`);
  if (step < 1 || step > pic.steps.length + 1) throw new Error(`slides/${slug}.exd has no step ${step}`);
  if (seen.has(key)) throw new Error(`slides/${slug}.exd: from= goes round in a circle`);
  seen.add(key);
  let res;
  if (step === 1) {
    let list;
    if (pic.from) {
      const [fs, fstep] = parseRef(pic.from);
      list = clone(pictureAt(deck, fs, fstep, seen).elements);
      for (const e of list) e.inherited = true;
      applyOps(list, pic.items.map((it) => (it.op ? it : { op: "add", item: it })), deck, `slides/${slug}.exd`);
    } else list = applyOps([], pic.items, deck, `slides/${slug}.exd`);
    res = { elements: list, head: pic };
  } else {
    const prev = pictureAt(deck, slug, step - 1, seen), st = pic.steps[step - 2];
    const list = clone(prev.elements);
    for (const e of list) e.inherited = true;
    applyOps(list, st.ops, deck, `slides/${slug}.exd step ${step}`);
    res = { elements: list, head: { ...st, size: st.size ?? prev.head.size } };
  }
  memo.set(key, res);
  return res;
}

// ── the agenda ───────────────────────────────────────────────────────────────
/** Force a view to the slide's aspect ratio (growing it round its centre) and keep it inside: as the builder does. */
export function fitView([x, y, w, h], W, H) {
  const cx = x + w / 2, cy = y + h / 2;
  if (w / h > W / H) h = (w * H) / W; else w = (h * W) / H;
  if (w > W) { w = W; h = H; }
  x = Math.min(Math.max(cx - w / 2, 0), W - w); y = Math.min(Math.max(cy - h / 2, 0), H - h);
  return [x, y, w, h].map((v) => Math.round(v * 100) / 100);
}
/** The camera for an agenda slide: none for the overview, towards a card for focus, the card itself for zoom. */
export function agendaView(kind, r, W, H) {
  if (kind === "zoom") return fitView([r.x, r.y, r.w, r.h], W, H);
  const s = Math.max(1.2, Math.min(2.2, (W * 0.44) / r.w));
  const cx = (r.x + r.w / 2) * 0.8 + (W / 2) * 0.2, cy = (r.y + r.h / 2) * 0.8 + (H / 2) * 0.2;
  return fitView([cx - W / s / 2, cy - H / s / 2, W / s, H / s], W, H);
}
const scaleBinding = (v, s) => {
  if (v == null) return v;
  if (v[0] === "{") { const o = JSON.parse(v); if (o.gap != null) o.gap *= s; return JSON.stringify(o); }
  const [id, rest] = String(v).split("@"), [f, g] = rest ? rest.split(",").map(Number) : [0, 8];
  return `${id}@${f},${g * s}`;
};
/** Look through a camera: everything in the view is scaled up to fill the slide (positions, sizes, strokes, fonts). */
export function throughCamera(el, view, W, styles) {
  const [vx, vy, vw] = view, s = W / vw, R = resolve(el, styles), out = clone(el);
  out.x = (el.x - vx) * s; out.y = (el.y - vy) * s;
  if (el.kind === "text" && el.w == null) { const [w, h] = textSize(el.text, R.fs, R.font, R.lh); out.w = w; out.h = h; }
  if (out.w != null) { out.w *= s; out.h *= s; }
  const Rs = { ...R, sw: R.sw * s, fs: el.text != null ? R.fs * s : R.fs };
  if (R.grid != null) Rs.grid = R.grid * s;
  if (isLine(el.kind) || el.kind === "draw") {
    const sc = (str) => str.split(";").map((q) => q.split(",").map((v) => String(Number(v) * s)).join(",")).join(";");
    if (R.pts) Rs.pts = sc(R.pts);
    if (R.p0 && R.p0 !== "0,0") Rs.p0 = sc(R.p0);
    if (out.w == null && el.kind !== "draw") { /* size follows the points */ }
  }
  if (isLine(el.kind)) { Rs.from = scaleBinding(R.from, s); Rs.to = scaleBinding(R.to, s); }
  out.r = Rs;
  return out;
}

function agendaSlide(deck, entry, visited, n, marks = null) {
  const b = deck.board, ag = deck.agenda, { kind, section } = entry.agenda;
  if (!b || !ag) throw new Error(`${kind}: the deck has no agenda board`);
  const W = deck.size[0], H = deck.size[1];
  const sec = section ? ag.sections.find((s) => s.id === section) : null;
  if (section && !sec) throw new Error(`${kind} ${section}: no such section in the agenda`);
  let list = applyOps([], b.items, deck, `slides/${b.slug}.exd`);
  if (kind !== "overview") list = list.filter((e) => e.p.only !== "overview");
  const byState = (state, sid) => b.variants.filter((v) => v.state === state && list.find((e) => e.id === v.id)?.p.section === sid);
  for (const s of ag.sections) {
    const m = marks?.get(s.id), lit = marks ? m === "done" || m === "here" : s.id === section || visited.has(s.id);
    if (lit) for (const v of byState("visited", s.id)) applyFields(list.find((e) => e.id === v.id), v.f);
    if (!marks && s.id === section) for (const v of byState("current", s.id)) applyFields(list.find((e) => e.id === v.id), v.f);
    const card = (m === "next" || m === "here") && list.find((e) => e.id === s.card);
    if (card) applyFields(card, { p: m === "here" ? { stroke: "#ffd84d", sw: 9 } : { stroke: "#ffffff", sw: 6 } });
  }
  let view = entry.view ?? null;
  if (!view && sec) {
    const card = list.find((e) => e.id === sec.card) || b.items.find((e) => e.id === sec.card);
    if (!card) throw new Error(`section ${sec.id}: no card "${sec.card}" on the board`);
    view = agendaView(kind, { x: card.x, y: card.y, w: card.w, h: card.h }, W, H);
  }
  const els = view ? list.map((e) => throughCamera(e, view, W, deck.styles)) : list;
  return { key: AGENDA_SEED_KEY(kind, section, n), title: entry.title ?? (sec ? sec.title : b.title), tags: entry.tags || "", w: W, h: H, view, elements: els };
}

// ── the whole deck ───────────────────────────────────────────────────────────
/**
 * Every slide in order: { key, title, tags, depth, series, w, h, view, elements } where elements are format
 * elements in slide coordinates, each with `r` (its resolved properties).
 */
export function compileDeck(deck) {
  deck._memo = new Map();
  if (deck.agenda && !deck.agenda.legacy) return compileWithAgenda(deck);
  const visited = new Set(), counts = new Map(), slides = [];
  deck.order.forEach((entry, i) => {
    let s;
    if (entry.agenda) {
      const k = AGENDA_SEED_KEY(entry.agenda.kind, entry.agenda.section, 1);
      counts.set(k, (counts.get(k) || 0) + 1);
      const { kind, section } = entry.agenda;
      if (kind === "zoom" && entry.mark !== false) visited.add(section);
      if (kind === "focus" && entry.mark === true) visited.add(section);
      s = agendaSlide(deck, entry, visited, counts.get(k));
      s.generated = true; if (kind === "zoom") s.enter = true;
      if (kind === "overview") drawnMarks(deck, s, entry, counts.get(k));
    } else s = pictureSlide(deck, entry);
    s.depth = entry.depth; s.series = entry.series ?? null; s.entry = i;
    slides.push(s);
  });
  if (deck.agenda) { // a hand-made agenda: which section each slide is in, and where A goes (the whole board)
    for (const b of sectionBlocks(deck.order)) markSection(slides.filter((s) => s.entry >= b.start && s.entry < b.end), b.id, slides.find((s) => s.entry === b.start));
    const firstSec = deck.order.findIndex((e) => e.agenda?.kind === "zoom");
    let at = -1; deck.order.forEach((e, i) => { if (e.agenda?.kind === "overview" && e.depth === 0 && (firstSec < 0 || i < firstSec)) at = i; });
    if (at < 0) at = deck.order.findIndex((e) => e.agenda?.kind === "overview");
    const target = slides.findIndex((s) => s.entry === at);
    if (target >= 0) slides.forEach((s, i) => { if (i !== target) s.agendaAt = target; });
    slides.targets = targetsOf(slides);
  }
  return slides;
}

function pictureSlide(deck, entry) {
  const [slug, step] = parseRef(entry.ref), at = pictureAt(deck, slug, step);
  const size = at.head.size ?? deck.size;
  const s = { key: entry.ref, title: at.head.title ?? slug, tags: at.head.tags || "", w: size[0], h: size[1], view: null, elements: clone(at.elements) };
  if (at.head.timing) applyTiming(s.elements, at.head.timing);
  for (const e of s.elements) e.r ??= resolve(e, deck.styles);
  return s;
}
function markSection(list, id, enter) {
  const pics = list.filter((s) => !s.agendaKind && s !== enter && s.elements && !s.generated);
  for (const s of list) s.section = id;
  const last = pics.at(-1) ?? enter; if (last) last.last = true;
}
/** Where a click on a section's card goes: its first slide, or its title card if it has none. */
function targetsOf(slides) {
  const t = {};
  slides.forEach((s, i) => { if (s.section && !(s.section in t) && !s.generated) t[s.section] = i; });
  slides.forEach((s, i) => { if (s.enter && t[s.section] == null) t[s.section] = i; });
  slides.forEach((s, i) => { if (s.enter && !slides.some((x) => x.section === s.section && !x.generated)) t[s.section] = i; });
  return t;
}
/** A hand-made board's overview: how each card looks done, to do, next and "you are here", and which shapes link
 * to which section, so the player can show what this run has really covered. Doesn't change what it draws. */
function drawnMarks(deck, s, entry, n) {
  const ag = deck.agenda, b = deck.board;
  const secOf = new Map(b.items.filter((e) => e.p?.section).map((e) => [e.id, e.p.section]));
  const cardOf = (e) => secOf.get(e.id) ?? secOf.get(e.id.replace(/\.[^.]*$/, "")) ?? null;
  const draw = (X) => { const v = agendaSlide(deck, entry, new Set(), n, new Map(ag.sections.map((x) => [x.id, X]))); for (const e of v.elements) e.r ??= resolve(e, deck.styles); return slideElements(deck, v); };
  for (const e of s.elements) e.r ??= resolve(e, deck.styles);
  const base = slideElements(deck, s);
  addAlts(base, draw, cardOf, ["done", "todo", "next", "here"]);
  s.altById = new Map(base.filter((e) => e.customData?.excalideck?.alt).map((e) => [e.id, e.customData.excalideck.alt]));
  s.ghosts = base.filter((e) => e.opacity === 0 && !s.elements.some((f) => f.id === e.id || e.id.startsWith(f.id + ".")));
  s.hitById = new Map(ag.sections.flatMap((x) => [[x.card, x.id], ...b.items.filter((e) => e.kind === "image" && e.p?.section === x.id).map((e) => [e.id, x.id])]));
  s.agendaKind = "overview";
}

// ── a deck whose agenda is made from its settings (agenda.js): the style's slides, around the sections' own ──
function compileWithAgenda(deck) {
  const ag = deck.agenda, plan = agendaPlan(deck), S = agendaStates(plan), drawing = ag.style === "drawing";
  const [DW, DH] = deck.size, C = drawing ? null : agendaContext(deck, plan);
  const out = [], counts = new Map();
  const blockOf = (i) => plan.sections.find((b) => i > b.start && i < b.end);
  const drawn = (kind, section, tags, extra) => { // the hand-made board, as its own overview, focus and zoom slides
    const key = AGENDA_SEED_KEY(kind, section, 1); counts.set(key, (counts.get(key) || 0) + 1);
    const entry = { agenda: { kind, section }, tags, title: null }, s = agendaSlide(deck, entry, new Set(extra.covered || []), counts.get(key));
    if (kind === "overview") drawnMarks(deck, s, entry, counts.get(key));
    delete extra.covered;
    return Object.assign(s, { generated: true }, extra);
  };
  const built = (state, title, extra) => {
    const r = renderState(C, state, ag.style), els = DW === AW && DH === AH ? r.els : scaleTo(r.els, DW / AW);
    return { key: `@${state.phase}${state.k != null ? "." + plan.cards[state.k].id : ""}`, title, tags: r.tags, w: DW, h: DH, view: r.view, raw: els, generated: true, phase: state.phase, ...extra };
  };
  const gen = (state, extra = {}) => {
    const c = state.k != null ? plan.cards[state.k] : null, title = state.phase === "enter" || state.phase === "walk" ? c.title : ag.title ?? "Agenda";
    if (!drawing) return built(state, title, extra);
    const covered = plan.cards.filter((x, i) => state.marks[i] === "done" || (state.phase === "enter" && i === state.k)).map((x) => x.id);
    const tags = { open: "rise drift", walk: "drift", full: "drift", back: "fade drift", enter: state.fromBack ? "drift" : "fade" }[state.phase];
    const kind = state.phase === "walk" ? "focus" : state.phase === "enter" ? "zoom" : "overview";
    return drawn(kind, kind === "overview" ? null : c.id, tags, { ...extra, covered, phase: state.phase });
  };
  const firstCard = plan.cards[0]?.start ?? -1;
  deck.order.forEach((entry, i) => {
    if (i === firstCard) for (const st of S.opening) out.push(gen(st, { depth: 0, series: "agenda" }));
    if (entry.agenda) {
      const c = plan.cards.find((x) => x.start === i);
      if (!c) return; // off the agenda: no card, no title card; its slides just play
      if (c.k > 0 && plan.returnsAfter(c.k - 1)) out.push(gen(S.back(c.k), { depth: 1, series: null }));
      out.push(gen(S.enter(c.k), { depth: 0, series: null, entry: i, enter: true, section: c.id, skip: c.skip || undefined, last: c.n === 0 || undefined })); // an empty section is done once its title card is shown
      return;
    }
    const s = pictureSlide(deck, entry), b = blockOf(i);
    Object.assign(s, { depth: entry.depth, series: entry.series ?? null, entry: i });
    if (b) { s.section = b.id; if (b.skip) s.skip = true; if (b.refs.at(-1) === i) s.last = true; }
    out.push(s);
  });
  // A: the agenda with how far the talk has got. One per section (you are in it) and one for anywhere else
  const asideAt = {};
  if (plan.cards.length) {
    if (drawing) {
      const full = out.findIndex((s) => s.phase === "full");
      out.forEach((s, i) => { if (i !== full) s.agendaAt = full; });
    } else {
      for (const c of plan.cards) { asideAt[c.id] = out.length; out.push(gen(S.aside(c.k), { depth: 0, series: null, aside: true })); }
      asideAt[""] = out.length; out.push(gen(S.aside(null), { depth: 0, series: null, aside: true }));
      out.forEach((s) => { if (!s.aside) s.agendaAt = asideAt[s.section && plan.cards.some((c) => c.id === s.section) ? s.section : ""]; });
    }
  }
  for (const s of out) if (s.elements) for (const e of s.elements) e.r ??= resolve(e, deck.styles);
  out.targets = targetsOf(out);
  return out;
}
const scaleTo = (els, k) => els.map((e) => ({ ...e, x: e.x * k, y: e.y * k, width: e.width * k, height: e.height * k, strokeWidth: e.strokeWidth * k,
  ...(e.fontSize ? { fontSize: e.fontSize * k } : {}), ...(e.points ? { points: e.points.map(([x, y]) => [x * k, y * k]) } : {}) }));

/** What the built-in styles draw from: the agenda's title, and each card's title, length and picture. */
export function agendaContext(deck, plan) {
  const ag = deck.agenda;
  return { title: ag.title ?? "Agenda", n: plan.cards.length, opt: !ag.even, background: ag.background, footer: ag.footer,
    cards: plan.cards.map((c) => ({ id: c.id, k: c.k, title: c.title, n: c.n, pic: cardPicture(deck, c) })) };
}
function cardPicture(deck, c) {
  const want = c.def.picture;
  if (want === "none") return null;
  if (want && deck.images.has(want)) return { image: want };
  const ref = want ?? (c.refs.length ? deck.order[c.refs[0]].ref : null);
  if (!ref) return null;
  try {
    const [slug, step] = parseRef(ref), at = pictureAt(deck, slug, step), size = at.head.size ?? deck.size;
    const s = { key: ref, elements: clone(at.elements) };
    for (const e of s.elements) e.r ??= resolve(e, deck.styles);
    return { els: slideElements(deck, s), size, bg: deck.background };
  } catch { return null; }
}

/** A slide's or step's `timing` line as each listed shape's delay (ms from when its entrances begin). A shape listed
 * by a component instance's id times all its parts; ids that aren't there are skipped. */
export function applyTiming(elements, t) {
  let at = 0, first = true;
  for (const g of t.groups) {
    let opens = true; // the first shape found in a group is a gap of `between` after the last group
    for (const id of g) {
      const hit = elements.filter((e) => e.id === id || e.id.startsWith(id + "."));
      if (!hit.length) continue;
      if (!first) at += opens ? t.between : t.within;
      first = false; opens = false;
      for (const e of hit) { e.p = { ...e.p, delay: Math.round(at * 1000) }; delete e.r; }
    }
  }
  return elements;
}

/** One compiled slide as Excalidraw elements (no frame). `idOf` maps a format id to the Excalidraw id. */
export function slideElements(deck, s, { ox = 0, oy = 0, frameId = null, idOf = (x) => x, seeds = true } = {}) {
  if (s.raw) return s.raw.map((e) => remap({ ...structuredClone(e), x: e.x + ox, y: e.y + oy, frameId }, idOf));
  const own = seeds ? deck.seeds.get(s.key) : null;
  const leg = (id) => own?.get(id), seedOf = (id) => { const v = leg(id); return (typeof v === "object" ? v?.seed : v) ?? hashSeed(id); };
  const out = [];
  for (const el of s.elements) {
    const r = { ...el.r };
    for (const k of FORMAT_ONLY) delete r[k];
    const z = leg(el.id)?.z;
    const els = toExcalidraw({ ...el, r }, { ox, oy, frameId, idOf, seedOf, styles: deck.styles });
    if (z != null) els.forEach((e, k) => Object.defineProperty(e, "_z", { value: z + k * 0.001, enumerable: false }));
    out.push(...els);
  }
  return out;
}

function remap(e, idOf) {
  e.id = idOf(e.id);
  if (e.containerId) e.containerId = idOf(e.containerId);
  if (e.boundElements) e.boundElements = e.boundElements.map((b) => ({ ...b, id: idOf(b.id) }));
  for (const k of ["startBinding", "endBinding"]) if (e[k]) e[k] = { ...e[k], elementId: idOf(e[k].elementId) };
  return e;
}

/** The whole deck as an .excalidraw scene: one frame per slide, laid out in rows. */
export function toExcalidrawScene(deck, opts = {}) {
  const slides = opts.slides ?? compileDeck(deck), cols = opts.columns ?? 4;
  const cw = Math.max(...slides.map((s) => s.w)) + 200, ch = Math.max(...slides.map((s) => s.h)) + 200;
  const elements = [];
  slides.forEach((s, i) => {
    const fx = (i % cols) * cw, fy = Math.floor(i / cols) * ch, fid = `frame-${i + 1}`;
    const idOf = (id) => `${i + 1}/${id}`, frameOf = (k) => `frame-${k + 1}`;
    const els = slideElements(deck, s, { ox: fx, oy: fy, frameId: fid, idOf, seeds: opts.seeds !== false });
    if (s.ghosts) els.push(...s.ghosts.map((g) => remap({ ...structuredClone(g), x: g.x + fx, y: g.y + fy, frameId: fid }, idOf)));
    for (const e of els) { // links to sections, and how a card looks in each mark
      const local = e.id.slice(String(i + 1).length + 1), x = e.customData?.excalideck;
      const alt = s.altById?.get(local) ?? x?.alt, hit = s.hitById?.get(local) ?? x?.hit, to = hit && slides.targets?.[hit];
      if (alt || to != null) e.customData = { ...e.customData, excalideck: { ...x, ...(alt ? { alt } : {}), ...(to != null ? { goto: frameOf(to) } : {}) } };
    }
    elements.push(...els);
    const cd = { ...(s.key ? { slide: s.key } : {}), ...(s.depth ? { depth: s.depth } : {}), ...(s.series ? { series: s.series } : {}), ...(s.view && s.raw ? { view: s.view } : {}),
      ...(s.view && !s.raw ? { zoomed: true } : {}), // drawn through the camera already: the frame crops it, on purpose
      ...(s.section ? { section: s.section } : {}), ...(s.last ? { last: true } : {}), ...(s.aside ? { aside: true } : {}), ...(s.skip ? { skip: s.section } : {}),
      ...(s.agendaAt != null ? { agenda: frameOf(s.agendaAt) } : {}) };
    elements.push({ id: fid, type: "frame", x: fx, y: fy, width: s.w, height: s.h, angle: 0, strokeColor: "#bbb", backgroundColor: "transparent",
      fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null,
      seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: [], updated: 1, link: null, locked: false,
      name: `${String(i + 1).padStart(2, "0")} ${s.title}${s.tags ? ` [${s.tags}]` : ""}`, ...(Object.keys(cd).length ? { customData: { excalideck: cd } } : {}) });
  });
  // a converted deck can keep where each element sat in the old file (seeds.exd), which the player uses to stack
  // shapes leaving a slide against shapes arriving; without it, elements are in deck order
  if (elements.some((e) => e._z != null)) {
    const seq = new Map(elements.map((e, k) => [e, k]));
    const frames = elements.filter((e) => e.type === "frame"), rest = elements.filter((e) => e.type !== "frame");
    let last = -1; const zOf = new Map();
    for (const e of rest) { const z = e._z ?? last + 1e-6; zOf.set(e, z); last = z; }
    rest.sort((a, b) => zOf.get(a) - zOf.get(b) || seq.get(a) - seq.get(b));
    elements.length = 0; elements.push(...rest, ...frames);
  }
  const files = {};
  for (const [name, img] of deck.images) files[name] = { id: name, mimeType: img.mimeType, dataURL: img.dataURL, created: 1, lastRetrieved: 1 };
  return { type: "excalidraw", version: 2, source: "https://github.com/edspencer/excalideck", elements,
    appState: { viewBackgroundColor: deck.background, gridSize: 20 }, files };
}
export { defaults };
