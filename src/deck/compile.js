// Compile a deck model into slides, and slides into an .excalidraw scene: what the player reads and what `export`
// writes. Pure.
//
// The order of precedence, one property at a time: a step's change > the instance (a line's own keys, or a `use`
// line's part.key=) > an outer component's override of an inner one > the inner component's own line > the style
// chain > the defaults.
import { resolve, toExcalidraw, hashSeed, defaults, FORMAT_ONLY, textSize, isLine } from "./format.js";
import { overrideFields } from "./deck.js";

const clone = (x) => structuredClone(x);
const AGENDA_SEED_KEY = (kind, section, n) => `@${kind}${section ? "." + section : ""}${n > 1 ? "." + n : ""}`;

// ── components ───────────────────────────────────────────────────────────────
/** A `use` line as plain elements: ids are `<instance>.<part>`, positions are offset and (with WxH) scaled. */
export function expandUse(u, deck, over = u.over, hide = u.hide, depth = 0) {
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
      out.push(...expandUse(inner, deck, mine, myHide, depth + 1));
      continue;
    }
    const el = clone(it);
    el.id = `${u.id}.${it.id}`;
    el.x = u.x + it.x * sx; el.y = u.y + it.y * sy;
    if (el.w != null) { el.w *= sx; el.h *= sy; }
    for (const k of ["from", "to"]) if (el.p[k]) el.p[k] = ren(el.p[k]);
    el.part = { instance: u.id, comp: u.comp, path: it.id };
    if (over[it.id]) applyFields(el, overrideFields(over[it.id]));
    out.push(el);
  }
  return out;
}

export function applyFields(el, f) {
  for (const k of ["text", "style", "x", "y", "w", "h", "extras", "lextras"]) if (f[k] !== undefined) el[k] = f[k];
  for (const [k, v] of Object.entries(f.p || {})) { if (v === undefined) delete el.p[k]; else el.p[k] = v; }
  if (f.extras && !Object.keys(f.extras).length) delete el.extras;
  if (f.lextras && !Object.keys(f.lextras).length) delete el.lextras;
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

function agendaSlide(deck, entry, visited, n) {
  const b = deck.board, ag = deck.agenda, { kind, section } = entry.agenda;
  if (!b || !ag) throw new Error(`${kind}: the deck has no agenda board`);
  const W = deck.size[0], H = deck.size[1];
  const sec = section ? ag.sections.find((s) => s.id === section) : null;
  if (section && !sec) throw new Error(`${kind} ${section}: no such section in the agenda`);
  let list = applyOps([], b.items, deck, `slides/${b.slug}.exd`);
  if (kind !== "overview") list = list.filter((e) => e.p.only !== "overview");
  const byState = (state, sid) => b.variants.filter((v) => v.state === state && list.find((e) => e.id === v.id)?.p.section === sid);
  for (const s of ag.sections) {
    const lit = s.id === section || visited.has(s.id);
    if (!lit) continue;
    for (const v of byState("visited", s.id)) applyFields(list.find((e) => e.id === v.id), v.f);
    if (s.id === section) for (const v of byState("current", s.id)) applyFields(list.find((e) => e.id === v.id), v.f);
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
  const visited = new Set(), counts = new Map(), slides = [];
  for (const entry of deck.order) {
    let s;
    if (entry.agenda) {
      const k = AGENDA_SEED_KEY(entry.agenda.kind, entry.agenda.section, 1);
      counts.set(k, (counts.get(k) || 0) + 1);
      const { kind, section } = entry.agenda;
      if (kind === "zoom" && entry.mark !== false) visited.add(section);
      if (kind === "focus" && entry.mark === true) visited.add(section);
      s = agendaSlide(deck, entry, visited, counts.get(k));
    } else {
      const [slug, step] = parseRef(entry.ref), at = pictureAt(deck, slug, step);
      const size = at.head.size ?? deck.size;
      s = { key: entry.ref, title: at.head.title ?? slug, tags: at.head.tags || "", w: size[0], h: size[1], view: null, elements: clone(at.elements) };
      if (at.head.timing) applyTiming(s.elements, at.head.timing);
    }
    for (const e of s.elements) e.r ??= resolve(e, deck.styles);
    s.depth = entry.depth; s.series = entry.series ?? null;
    slides.push(s);
  }
  return slides;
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

/** The whole deck as an .excalidraw scene: one frame per slide, laid out in rows. */
export function toExcalidrawScene(deck, opts = {}) {
  const slides = opts.slides ?? compileDeck(deck), cols = opts.columns ?? 4;
  const cw = Math.max(...slides.map((s) => s.w)) + 200, ch = Math.max(...slides.map((s) => s.h)) + 200;
  const elements = [];
  slides.forEach((s, i) => {
    const fx = (i % cols) * cw, fy = Math.floor(i / cols) * ch, fid = `frame-${i + 1}`;
    elements.push(...slideElements(deck, s, { ox: fx, oy: fy, frameId: fid, idOf: (id) => `${i + 1}/${id}`, seeds: opts.seeds !== false }));
    const cd = { ...(s.depth ? { depth: s.depth } : {}), ...(s.series ? { series: s.series } : {}) };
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
