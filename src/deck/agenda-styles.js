// The built-in agenda styles. A style is a function: the sections and the agenda's settings in, one slide's Excalidraw
// elements out (in a 1600x900 slide). A shape keeps its key from one slide to the next, so the player's morph does the
// motion: there's no per-deck animation config, and nothing the player doesn't already draw.
//
// Every style draws six states:
//   open   the start of the walk-through        walk   item k gets its press (unpicked ones before it arrive too)
//   full   the whole agenda                     back   between sections: going into k next
//   enter  section k's title card               aside  what A shows: you are in k (or nowhere), with how far you've got
// and each card in one of four marks: todo, done, next, here ("you are here": the section you're in).
import { textWidth } from "../scene.js";

export const W = 1600, H = 900;
const LIL = 7, HAND = 5;
const slides = (n) => `${n} slide${n === 1 ? "" : "s"}`;
export function hash(s) { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 2147483646 + 1; }
const sid = (key) => "ag-" + key.replace(/[^a-zA-Z0-9_-]+/g, "-");

// ── drawing helpers: plain Excalidraw elements. `card` says which section a shape stands for (its marks can change
// while presenting); `hit` makes it a link to that section (and a handle in the editor). ─────────────────────────
function el(type, key, x, y, w, h, o = {}) {
  const { order, hit, sat, grid, gridColor, card, ...rest } = o;
  const cd = { key, ...(order != null ? { order } : {}), ...(hit ? { hit } : {}), ...(sat != null ? { saturation: sat } : {}), ...(grid ? { grid, gridColor } : {}) };
  const e = { type, id: sid(key), x, y, width: w, height: h, angle: 0, strokeColor: "transparent", backgroundColor: "transparent", fillStyle: "solid",
    strokeWidth: 2, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: hash(key), version: 1,
    versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false, customData: { excalideck: cd }, ...rest };
  if (card != null) Object.defineProperty(e, "_card", { value: card, enumerable: false, writable: true });
  return e;
}
const rect = (key, x, y, w, h, o) => el("rectangle", key, x, y, w, h, o);
const ellipse = (key, cx, cy, r, o) => el("ellipse", key, cx - r, cy - r, 2 * r, 2 * r, o);
function line(key, pts, o) {
  const [x0, y0] = pts[0], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return el("line", key, x0, y0, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys),
    { points: pts.map(([x, y]) => [x - x0, y - y0]), lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null, ...o });
}
// Text in a box `w` wide. The key includes the text, so a shape only morphs into the same words.
function text(key, str, x, y, w, { fs, fam = LIL, color = "#ffffff", align = "left", op = 100, order, hit, card } = {}) {
  const lines = String(str).split("\n");
  return el("text", `${key} ${hash(str)}`, x, y, w, lines.length * fs * 1.25, { text: str, originalText: str, fontSize: fs, fontFamily: fam, textAlign: align,
    verticalAlign: "top", lineHeight: 1.25, containerId: null, autoResize: true, strokeColor: color, opacity: op, order, hit, card });
}
const measure = (t, fs, fam) => textWidth(t, fs, fam);
function wrap(t, fs, maxW, fam) {
  const lines = [];
  for (const w of String(t).split(/\s+/).filter(Boolean)) { const cur = lines.at(-1); if (cur != null && measure(cur + " " + w, fs, fam) <= maxW) lines[lines.length - 1] = cur + " " + w; else lines.push(w); }
  return lines.length ? lines : [" "];
}
/** Wrap to at most `maxLines`, then shrink, down to half size; past that, cut with an ellipsis. */
export function fit(str, maxW, maxLines, fs0, fam = LIL) {
  const done = (fs, lines) => ({ fs, lines, text: lines.join("\n"), w: Math.max(...lines.map((l) => measure(l, fs, fam))), h: lines.length * fs * 1.25 });
  for (let fs = fs0; fs >= fs0 * 0.5; fs *= 0.94) { const L = wrap(str, fs, maxW, fam); if (L.length <= maxLines && L.every((l) => measure(l, fs, fam) <= maxW)) return done(fs, L); }
  const fs = fs0 * 0.5; let L = wrap(str, fs, maxW, fam);
  if (L.length > maxLines) { L = L.slice(0, maxLines); L[maxLines - 1] += "…"; }
  L = L.map((l) => { let s = l; while (s.length > 1 && measure(s, fs, fam) > maxW) s = s.slice(0, -2) + "…"; return s; });
  return done(fs, L);
}
// P: the style's colours, from colours() below
const bg = (P, grid) => rect("background", 0, 0, W, H, { backgroundColor: P.bg, ...(grid ? { grid, gridColor: P.grid ?? "rgba(255,255,255,0.08)" } : {}) });

// ── a background of your own: the style's colours, changed only as far as it takes to read them on it ────────────
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
const light = (c) => { const [r, g, b] = rgb(c).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** WCAG contrast of two "#rrggbb" colours, 1 to 21. */
export const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const inkOn = (color) => (contrast("#ffffff", color) >= contrast("#000000", color) ? "#ffffff" : "#000000"); // one of them is always 4.5 or more
function readable(color, on, min) { const to = inkOn(on); let c = color; for (let t = 0.05; contrast(c, on) < min && t <= 1.001; t += 0.05) c = mix(color, to, Math.min(1, t)); return c; }
/**
 * A style's colours on the deck's own background, or just its own if the deck doesn't set one. `more(P, on)` gives
 * the colours only that style has; `on(color, min)` is a colour moved towards black or white until it can be read there.
 * `dim(op, color)` is how faint text is: as asked, but never below 3 to 1 on a background of your own.
 */
function colours(base, own, more = () => ({})) {
  if (!own || own === base.bg) return { ...base, dim: (op) => op };
  const ink = contrast(base.ink, own) >= 4.5 ? base.ink : inkOn(own);
  const P = { ...base, bg: own, ink, grid: inkOn(own) === "#ffffff" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)",
    dim: (op, color = ink) => { while (op < 100 && contrast(mix(own, color, op / 100), own) < 3) op += 5; return Math.min(100, op); } };
  return { ...P, ...more(P, (c, min = 4.5) => readable(c, own, min)) };
}
/** The footer: one line under the whole agenda. */
const footer = (C, P, y = 834) => { if (!C.footer) return []; const f = fit(C.footer, 1400, 1, 32); return [text("ag footer", f.text, 100, y, 1400, { fs: f.fs, align: "center", color: P.ink, op: P.dim(85) })]; };
const hitBox = (key, id, x, y, w, h) => rect(key, x, y, w, h, { hit: id, card: id });
const tick = (key, x, y, s, color, o = {}) => line(key, [[x, y + 0.5 * s], [x + 0.35 * s, y + 0.85 * s], [x + s, y]], { strokeColor: color, strokeWidth: Math.max(3, s / 7), roughness: 1, ...o });
// "You are here": a pill with the words, centred on x, its top at y
function hereTag(key, x, y, { fill, ink, fs = 26, card }) {
  const t = "You are here", w = measure(t, fs, LIL) + 34, h = fs * 1.25 + 14;
  return [rect(`${key} here pill`, x - w / 2, y, w, h, { backgroundColor: fill, strokeColor: fill, roundness: { type: 3 }, card }),
    text(`${key} here`, t, x - w / 2, y + 7, w, { fs, color: ink, align: "center", card })];
}
const nextTag = (key, x, y, { ink, fs = 24, align = "left", w = 200, card }) => text(`${key} next`, "Next", x, y, w, { fs, fam: HAND, color: ink, align, card });

/**
 * A card's picture in a box: the section's chosen image, a slide drawn small, or a plain panel. `c.pic` is
 * { image } (an image file in the deck), { els } (a slide's elements, 1600x900 or its own size) or null.
 */
function picture(key, c, x, y, w, h, { op = 100, sat, hit, order, empty = "#ffffff14", card } = {}) {
  if (c.pic?.image) return [el("image", `${key}`, x, y, w, h, { fileId: c.pic.image, status: "saved", scale: [1, 1], opacity: op, sat, hit, order, card })];
  if (!c.pic?.els) return [rect(`${key}`, x, y, w, h, { backgroundColor: empty, opacity: op, hit, order, card })];
  const [sw, sh] = c.pic.size, s = Math.min(w / sw, h / sh), ox = x + (w - sw * s) / 2, oy = y + (h - sh * s) / 2;
  const out = [rect(`${key}`, x, y, w, h, { backgroundColor: c.pic.bg || "#ffffff", strokeColor: "transparent", opacity: op, hit, order, card })];
  const ids = new Map(c.pic.els.map((e) => [e.id, sid(`${key} ${e.id}`)]));
  for (const e of c.pic.els) {
    const o = { ...e, id: ids.get(e.id), x: ox + e.x * s, y: oy + e.y * s, width: e.width * s, height: e.height * s, strokeWidth: (e.strokeWidth ?? 1) * s,
      opacity: Math.round(((e.opacity ?? 100) * op) / 100), groupIds: [], frameId: null, seed: e.seed, locked: false,
      customData: { excalideck: { key: `${key} ${e.customData?.excalideck?.key ?? e.id}`, ...(order != null ? { order } : {}),
        ...(e.customData?.excalideck?.saturation != null ? { saturation: e.customData.excalideck.saturation } : {}) } } };
    if (e.fontSize) o.fontSize = e.fontSize * s;
    if (e.points) o.points = e.points.map(([px, py]) => [px * s, py * s]);
    if (e.containerId) o.containerId = ids.get(e.containerId) ?? null;
    if (e.boundElements) o.boundElements = e.boundElements.filter((b) => ids.has(b.id)).map((b) => ({ ...b, id: ids.get(b.id) }));
    for (const k of ["startBinding", "endBinding"]) if (e[k]) o[k] = ids.has(e[k].elementId) ? { ...e[k], elementId: ids.get(e[k].elementId) } : null;
    const g = e.customData?.excalideck?.grid; if (g) Object.assign(o.customData.excalideck, { grid: g * s, gridColor: e.customData.excalideck.gridColor });
    if (card != null) Object.defineProperty(o, "_card", { value: card, enumerable: false, writable: true });
    out.push(o);
  }
  return out;
}

/** The player draws shapes where they are; a camera move is the slide scaled to its view. */
export function throughCamera(els, [vx, vy, vw]) {
  const s = W / vw;
  return els.map((e) => {
    const o = { ...e, x: (e.x - vx) * s, y: (e.y - vy) * s, width: e.width * s, height: e.height * s, strokeWidth: e.strokeWidth * s };
    if (e._card != null) Object.defineProperty(o, "_card", { value: e._card, enumerable: false, writable: true });
    if (e.fontSize) o.fontSize = e.fontSize * s;
    if (e.points) o.points = e.points.map(([x, y]) => [x * s, y * s]);
    const g = e.customData?.excalideck?.grid;
    if (g) o.customData = { excalideck: { ...e.customData.excalideck, grid: g * s } };
    return o;
  });
}

// Up to 3 in a row; 4 as 2+2, 5 as 3+2, 6 as 3+3, 7 as 4+3, 8 as 4+4; more in rows of 4.
const ROWS = { 1: [1], 2: [2], 3: [3], 4: [2, 2], 5: [3, 2], 6: [3, 3], 7: [4, 3], 8: [4, 4] };
export function layoutCards(n, top = 232, bottom = 806) {
  const rows = ROWS[n] || (n ? Array.from({ length: Math.ceil(n / 4) }, (_, i) => Math.min(4, n - i * 4)) : []);
  if (!rows.length) return [];
  const left = 64, right = 1536, gap = n > 6 ? 16 : 20, cols = Math.max(...rows), nr = rows.length;
  let w = (right - left - gap * (cols - 1)) / cols;
  w = Math.min(w, ((bottom - top - gap * (nr - 1)) / nr) * 16 / 9, 560);
  const h = (w * 9) / 16, out = [];
  let y = top + (bottom - top - (nr * h + gap * (nr - 1))) / 2;
  for (const c of rows) { let x = (W - (c * w + gap * (c - 1))) / 2; for (let i = 0; i < c; i++) { out.push({ x, y, w, h }); x += w + gap; } y += h + gap; }
  return out;
}
const cardView = (r) => [r.x, r.y, r.w, r.h];
function tourView(r) { const w = Math.min(W, r.w * 2.1), h = (w * 9) / 16; return [Math.max(0, Math.min(W - w, r.x + r.w / 2 - w / 2)), Math.max(0, Math.min(H - h, r.y + r.h / 2 - h / 2)), w, h]; }

// ── 1. Camera board: a board of picture cards; the camera flies to each card and back ───────────────────────────
const CB = { bg: "#22303c", ink: "#ffffff", here: "#ffd84d", empty: "#ffffff1a" };
const nextPill = { fill: "#ffffff", ink: CB.bg }; // over the picture, so the same on any background
function nextPillAt(key, right, bottom, fs, card) {
  const w = measure("Next", fs, LIL) + fs * 1.2, h = fs * 1.65, x = right - w, y = bottom - h;
  return [rect(`${key} next pill`, x, y, w, h, { backgroundColor: nextPill.fill, strokeColor: nextPill.ink, strokeWidth: fs / 13, roundness: { type: 3 }, card }),
    text(`${key} next`, "Next", x, y + fs * 0.2, w, { fs, color: nextPill.ink, align: "center", card })];
}
const camera = {
  id: "camera", bg: CB.bg, name: "Camera board", blurb: "One board of picture cards. The camera flies to each card and back.",
  skipped: "Cards you don't tick are just not visited.",
  tags: (s) => ({ open: "rise drift", walk: "drift", full: "drift", back: "fade drift", aside: "fade", enter: s.fromBack ? "drift" : "fade" })[s.phase],
  render(C, s) {
    // a card with no picture keeps the panel it has on the style's own background, since its title is white
    const P = colours(CB, C.background, (p, on) => ({ here: on(CB.here, 3), empty: mix(CB.bg, "#ffffff", 0.1) }));
    const L = layoutCards(C.n), els = [bg(P, 80)];
    const tf = fit(C.title, 1300, 1, 96);
    els.push(text("ag title", tf.text, (W - tf.w) / 2, 70, tf.w, { fs: tf.fs, color: P.ink, hit: "title" }));
    C.cards.forEach((c, i) => {
      const r = L[i], m = s.marks[i], on = s.phase === "walk" && i === s.k, lit = on || m !== "todo", K = `cam ${c.id}`, sc = r.h / 246;
      const f = fit(c.title, r.w * 0.86, 2, r.h * 0.19), bh = Math.max(r.h * 0.45, f.h + r.h * 0.12), by = r.y + (r.h - bh) / 2;
      els.push(...picture(`${K} pic`, c, r.x, r.y, r.w, r.h, { sat: lit ? 1 : 0, order: i + 1, empty: P.empty, card: c.id }),
        rect(`${K} band`, r.x, by, r.w, bh, { backgroundColor: on ? "#00000080" : lit ? "#00000040" : "#00000066", order: i + 1, card: c.id }),
        rect(`${K} card`, r.x, r.y, r.w, r.h, { backgroundColor: m === "done" ? "#0000001a" : lit ? "#00000000" : "#00000033", hit: c.id, card: c.id,
          strokeColor: m === "here" ? P.here : on || m === "next" ? P.ink : m === "done" ? `${P.ink}d9` : `${P.ink}8c`, strokeWidth: m === "here" ? 9 : on || m === "next" ? 6 : 2, order: i + 1 }),
        ...(on ? [rect(`${K} numback`, r.x + 6 * sc, r.y + 6 * sc, (22 + measure(String(i + 1), 36, LIL)) * sc, 48 * sc, { backgroundColor: "#00000080", roundness: { type: 3 }, order: i + 1, card: c.id })] : []),
        text(`${K} title`, f.text, r.x + (r.w - f.w) / 2, r.y + (r.h - f.h) / 2, f.w, { fs: f.fs, color: CB.ink, order: i + 1, card: c.id }),
        text(`${K} num`, String(i + 1), r.x + 14 * sc, r.y + 6 * sc, 40 * sc, { fs: 36 * sc, color: lit ? "#ffffff" : "#ffffffbf", order: i + 1, card: c.id }));
      if (m === "done") els.push(tick(`${K} tick`, r.x + r.w - 52 * sc, r.y + 14 * sc, 36 * sc, "#ffffff", { card: c.id }));
      if (m === "here") els.push(...hereTag(K, r.x + r.w / 2, r.y - 52, { fill: CB.here, ink: "#22303c", card: c.id }));
      // inside the card's bottom corner: below it, the next row's cards would cover it
      if (m === "next") els.push(...nextPillAt(K, r.x + r.w - 14 * sc, r.y + r.h - 14 * sc, 26 * sc, c.id));
    });
    if (s.phase !== "walk" && s.phase !== "enter") els.push(...footer(C, P)); // while the camera is on a card, only a slice of it would show
    if (s.phase === "walk") return { els: throughCamera(els, tourView(L[s.k])), view: tourView(L[s.k]) };
    if (s.phase === "enter") return { els: throughCamera(els, cardView(L[s.k])), view: cardView(L[s.k]) };
    return els;
  },
};

// ── 2. One by one: title first; each press brings the next item in large, and earlier ones settle into a list ───
const OBO = { bg: "#173d35", ink: "#f4f6f2", accent: "#8ee6c9", here: "#ffd84d", shade: "#0c2621", shadeOp: 80, empty: "#ffffff14" };
const oneByOne = {
  id: "one-by-one", bg: OBO.bg, name: "One by one", blurb: "Starts with the title. Each press brings the next section in large; earlier ones settle into a list.",
  skipped: "Items you don't tick arrive with the next ticked one, in the list.",
  tags: (s) => ({ open: "rise", walk: "", full: "", back: "", aside: "fade", enter: "drift" })[s.phase],
  render(C, s) {
    const P = colours(OBO, C.background, (p, on) => ({ accent: on(OBO.accent), here: on(OBO.here), shade: p.bg, shadeOp: 92, empty: `${p.ink}14` }));
    const els = [bg(P, 80)], n = C.n, ph = s.phase;
    if (ph === "open") { const tf = fit(C.title, 1400, 2, 112); els.push(text("ag title", tf.text, 100, (H - tf.h) / 2, 1400, { fs: tf.fs, align: "center", color: P.ink, hit: "title" })); }
    else if (ph !== "enter") { const tf = fit(C.title, 1200, 1, 58); els.push(text("ag title", tf.text, 80, 56, 1200, { fs: tf.fs, color: P.ink, hit: "title" })); }
    const featured = ph === "walk" ? s.k : ph === "back" ? s.k : ph === "aside" ? s.k : null;
    const compact = (i) => {
      const top = 196, rowH = Math.min(100, (836 - top) / n), y = top + i * rowH, c = C.cards[i], m = s.marks[i], done = m === "done", o = { card: c.id };
      const nf = Math.min(46, rowH * 0.5), tf = fit(c.title, 400, rowH >= 88 ? 2 : 1, Math.min(42, rowH * 0.44));
      const out = [hitBox(`obo ${c.id} hit`, c.id, 70, y + 2, 500, rowH - 4),
        text(`obo ${c.id} num`, String(i + 1), 84, y + (rowH - nf * 1.25) / 2, 60, { fs: nf, color: P.accent, op: done ? P.dim(45, P.accent) : 100, order: i, ...o }),
        text(`obo ${c.id} title`, tf.text, 152, y + (rowH - tf.h) / 2, 420, { fs: tf.fs, color: P.ink, op: done ? P.dim(45) : 92, order: i, ...o })];
      if (done) out.push(tick(`obo ${c.id} tick`, 40, y + rowH / 2 - 12, 26, P.accent, o));
      if (m === "next") out.push(nextTag(`obo ${c.id}`, 470, y + (rowH - 30) / 2, { ink: P.accent, w: 100, align: "right", ...o }));
      return out;
    };
    const full = (i) => {
      const cols = n <= 4 ? 1 : 2, rows = Math.ceil(n / cols), colW = cols === 1 ? 1040 : 700, x0 = (W - (cols * colW + (cols - 1) * 50)) / 2;
      const rowH = Math.min(cols === 1 ? 160 : 190, 620 / rows), top = 200 + (620 - rows * rowH) / 2, c = C.cards[i], x = x0 + Math.floor(i / rows) * (colW + 50), y = top + (i % rows) * rowH;
      const th = rowH * 0.8, tw = (th * 16) / 9, nf = Math.min(64, rowH * 0.4), m = s.marks[i], done = m === "done", o = { card: c.id };
      const tf = fit(c.title, colW - tw - 110, 2, Math.min(56, rowH * 0.32));
      return [hitBox(`obo ${c.id} hit`, c.id, x, y, colW, rowH),
        ...picture(`obo ${c.id} pic`, c, x, y + (rowH - th) / 2, tw, th, { op: done ? 50 : 100, order: i, empty: P.empty, ...o }),
        text(`obo ${c.id} num`, String(i + 1), x + tw + 24, y + (rowH - nf * 1.25) / 2, 70, { fs: nf, color: P.accent, op: done ? P.dim(45, P.accent) : 100, order: i, ...o }),
        text(`obo ${c.id} title`, tf.text, x + tw + 92, y + (rowH - tf.h) / 2, colW - tw - 92, { fs: tf.fs, color: P.ink, op: done ? P.dim(45) : 100, order: i, ...o }),
        ...(done ? [tick(`obo ${c.id} tick`, x + tw - 44, y + rowH / 2 - 18, 36, P.accent, o)] : [])];
    };
    const feature = (i) => {
      const c = C.cards[i], tf = fit(c.title, 760, 2, 64), x = 640, y = 150, here = ph === "aside";
      return [hitBox(`obo ${c.id} hit`, c.id, x, y, 880, 495 + 40 + tf.h),
        ...picture(`obo ${c.id} pic`, c, x, y, 880, 495, { empty: P.empty }),
        ...(here ? [rect(`obo ${c.id} ring`, x - 8, y - 8, 896, 511, { strokeColor: P.here, strokeWidth: 8 }), ...hereTag(`obo ${c.id}`, x + 440, y - 64, { fill: P.here, ink: P.bg })] : []),
        text(`obo ${c.id} num`, String(i + 1), x, y + 515, 90, { fs: 64, color: here ? P.here : P.accent }),
        text(`obo ${c.id} title`, tf.text, x + 92, y + 515 + (80 - tf.fs * 1.25) / 2, 790, { fs: tf.fs, color: P.ink }),
        text(`obo ${c.id} count`, (ph === "back" ? "Next · " : "") + slides(c.n), x + 94, y + 515 + 80 + tf.h - tf.fs * 1.25 + 4, 400, { fs: 26, fam: HAND, color: P.ink, op: P.dim(70) })];
    };
    if (ph === "enter") {
      const c = C.cards[s.k], tf = fit(c.title, 1360, 2, 124), y = (H - (150 + tf.h + 60)) / 2;
      els.push(...picture(`obo ${c.id} pic`, c, 0, 0, W, H),
        rect("obo shade", 0, 0, W, H, { backgroundColor: P.shade, opacity: P.shadeOp }),
        text(`obo ${c.id} num`, String(s.k + 1), 0, y, W, { fs: 120, color: P.accent, align: "center" }),
        text(`obo ${c.id} title`, tf.text, 120, y + 150, 1360, { fs: tf.fs, color: P.ink, align: "center" }),
        text(`obo ${c.id} count`, slides(c.n), 0, y + 160 + tf.h, W, { fs: 32, fam: HAND, color: P.ink, align: "center", op: 80 }));
      return els;
    }
    if (ph === "full" || (ph === "aside" && featured == null)) C.cards.forEach((c, i) => els.push(...full(i)));
    else if (ph !== "open") {
      C.cards.forEach((c, i) => { if (s.shown.has(i) && i !== featured) els.push(...compact(i)); });
      if (featured != null && ph !== "walk") {
        const top = 196, rowH = Math.min(100, (836 - top) / n);
        els.push(rect("obo slot", 66, top + featured * rowH + 4, 510, rowH - 8, { strokeColor: ph === "aside" ? P.here : P.accent, strokeStyle: "dashed", strokeWidth: 2, roundness: { type: 3 } }));
      }
      if (featured != null) els.push(...feature(featured));
    }
    if (ph === "full" || ph === "back" || ph === "aside") els.push(...footer(C, P, 846));
    return els;
  },
};

// ── 3. Spotlight list: a big typographic list; the highlight moves and the picture swaps ───────────────────────
const SP = { bg: "#f6f3ec", ink: "#1f2d2a", muted: "#a3aba7", accent: "#2fa58a", cap: "#5d6965", here: "#e8a33d", on: "#ffffff", onHere: "#ffffff", edge: "#cfc8b8", empty: "#e4e0d6" };
const spotlight = {
  id: "spotlight", bg: SP.bg, name: "Spotlight list", blurb: "A big list on the left, a large picture on the right. Each press moves the highlight and swaps the picture.",
  skipped: "The highlight jumps over items you don't tick.",
  tags: (s) => ({ open: "rise", walk: "", full: "", back: "", aside: "fade", enter: "" })[s.phase],
  render(C, s) {
    const P = colours(SP, C.background, (p, on) => { const accent = on(SP.accent), here = on(SP.here, 3);
      return { muted: mix(p.bg, p.ink, p.dim(45) / 100), accent, cap: mix(p.bg, p.ink, p.dim(75) / 100), here, on: inkOn(accent), onHere: inkOn(here), edge: mix(p.bg, p.ink, 0.25), empty: mix(p.bg, p.ink, 0.12) }; });
    const els = [bg(P)], n = C.n, ph = s.phase;
    if (ph === "enter") {
      const c = C.cards[s.k], tf = fit(c.title, 470, 3, 96);
      els.push(...picture(`spot ${c.id} pic`, c, 0, 0, W, H, { empty: P.empty }),
        rect("spot panel", 0, 0, 620, H, { backgroundColor: P.bg, opacity: 95 }),
        text(`spot ${c.id} num`, String(s.k + 1), 90, 300 - (tf.h - 120) / 2, 200, { fs: 72, color: P.accent }),
        text(`spot ${c.id} title`, tf.text, 90, 400 - (tf.h - 120) / 2, 470, { fs: tf.fs, color: P.ink }),
        text(`spot ${c.id} cap`, slides(c.n), 92, 420 + tf.h - (tf.h - 120) / 2, 400, { fs: 30, fam: HAND, color: P.cap }));
      return els;
    }
    const spot = ph === "walk" || ph === "back" || ph === "aside" ? s.k : null, here = ph === "aside" && spot != null;
    if (ph === "open") { const tf = fit(C.title, 680, 3, 112); els.push(text("ag title", tf.text, 800, (H - tf.h) / 2, 700, { fs: tf.fs, color: P.accent, hit: "title" })); }
    else { const tf = fit(C.title, 1000, 1, 50); els.push(text("ag title", tf.text, 96, 70, 1000, { fs: tf.fs, color: P.accent, hit: "title" })); }
    const rowH = Math.min(108, 650 / Math.max(1, n)), top = 190 + (650 - n * rowH) / 2;
    if (spot != null) els.push(rect("spot bar", 72, top + spot * rowH + 5, 650, rowH - 10, { backgroundColor: here ? P.here : P.accent, roundness: { type: 3 } }));
    C.cards.forEach((c, i) => {
      const y = top + i * rowH, on = i === spot, m = s.marks[i], done = m === "done", o = { card: c.id }, nf = Math.min(44, rowH * 0.42), tf = fit(c.title, 520, rowH >= 100 ? 2 : 1, Math.min(58, rowH * 0.52));
      els.push(hitBox(`spot ${c.id} hit`, c.id, 72, y + 5, 650, rowH - 10),
        text(`spot ${c.id} num`, String(i + 1), 100, y + (rowH - nf * 1.25) / 2, 60, { fs: nf, color: on ? here ? P.onHere : P.on : P.muted, order: i, ...o }),
        text(`spot ${c.id} title`, tf.text, 168, y + (rowH - tf.h) / 2, 530, { fs: tf.fs, color: on ? here ? P.onHere : P.on : done ? P.muted : P.ink, order: i, ...o }));
      if (done) els.push(tick(`spot ${c.id} tick`, 30, y + rowH / 2 - 13, 26, P.accent, o));
      if (m === "next") els.push(rect(`spot ${c.id} nextbar`, 72, y + 5, 650, rowH - 10, { strokeColor: P.accent, strokeWidth: 3, strokeStyle: "dashed", roundness: { type: 3 }, ...o }),
        nextTag(`spot ${c.id}`, 600, y + (rowH - 30) / 2, { ink: P.accent, w: 110, align: "right", ...o }));
    });
    if (spot != null) {
      const c = C.cards[spot], x = 790, y = 196, w = 740, h = 416;
      els.push(rect(`spot ${c.id} shadow`, x + 14, y + 14, w, h, { backgroundColor: "#00000012" }),
        ...picture(`spot ${c.id} pic`, c, x, y, w, h, { hit: c.id, empty: P.empty }),
        rect(`spot ${c.id} edge`, x, y, w, h, { strokeColor: here ? P.here : P.edge, strokeWidth: here ? 8 : 2 }),
        ...(here ? hereTag(`spot ${c.id}`, x + w / 2, y - 66, { fill: P.here, ink: P.onHere }) : []),
        text(`spot ${c.id} cap`, (ph === "back" ? "Next · " : "") + slides(c.n), x, y + h + 26, w, { fs: 30, fam: HAND, color: P.cap }));
    } else if (ph === "full" || ph === "aside") {
      const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), g = 16;
      const tw = Math.min((740 - (cols - 1) * g) / cols, ((640 - (rows - 1) * g) / rows) * 16 / 9), th = (tw * 9) / 16;
      const x0 = 790 + (740 - (cols * tw + (cols - 1) * g)) / 2, y0 = 190 + (650 - (rows * th + (rows - 1) * g)) / 2;
      C.cards.forEach((c, i) => {
        const x = x0 + (i % cols) * (tw + g), y = y0 + Math.floor(i / cols) * (th + g);
        els.push(...picture(`spot ${c.id} pic`, c, x, y, tw, th, { hit: c.id, order: i, op: s.marks[i] === "done" ? 45 : 100, empty: P.empty, card: c.id }),
          rect(`spot ${c.id} edge`, x, y, tw, th, { strokeColor: P.edge, strokeWidth: 2 }));
      });
    }
    if (ph === "full" || ph === "back" || ph === "aside") els.push(...footer(C, P, 850));
    return els;
  },
};

// ── 4. Route: a line with a stop per section; a marker travels it, and returns fill it in ──────────────────────
const RT = { bg: "#2fa58a", ink: "#ffffff", ring: "#ffd84d" };
function routeGeo(C) {
  const x0 = 130, x1 = 1470, byLen = C.opt !== false, n = C.n, raw = C.cards.map((c) => (byLen ? 1 + Math.sqrt(c.n) : 1));
  const avg = raw.reduce((a, b) => a + b, 0) / Math.max(1, n), wts = raw.map((w) => Math.max(w, avg * 0.8)), tot = wts.reduce((a, b) => a + b, 0) || 1;
  let acc = 0; const xs = wts.map((w) => { const x = x0 + ((acc + w / 2) / tot) * (x1 - x0); acc += w; return x; });
  const yOf = (x) => 530 + 46 * Math.sin(((x - x0) / (x1 - x0)) * Math.PI * 2.2);
  const maxN = Math.max(1, ...C.cards.map((c) => c.n)), big = n <= 5 ? 1 : 0.8;
  const rs = C.cards.map((c) => (24 + 30 * Math.sqrt(c.n / maxN)) * big);
  const path = (xa, xb, k = 32) => Array.from({ length: k }, (_, i) => { const x = xa + ((xb - xa) * i) / (k - 1); return [x, yOf(x)]; });
  const labels = C.cards.map((c, i) => {
    const x = xs[i], y = yOf(x), r = rs[i], up = i % 2 === 0;
    const lw = Math.max(210, Math.min(400, ...[xs[i + 2] - x, x - xs[i - 2]].filter((d) => d > 0).map((d) => d - 30)));
    const tf = fit(c.title, lw, 2, 56 * big), cx = Math.max(30 + lw / 2, Math.min(W - 30 - lw / 2, x)), ch = 26 * 1.25;
    const cy = up ? y - r - 20 - ch : y + r + 16, ty = up ? cy - 4 - tf.h : cy + ch + 4;
    return { x, y, r, up, lw, tf, cx, cy, ty, top: Math.min(ty, y - r), bottom: Math.max(ty + tf.h, y + r) };
  });
  return { x0, x1, xs, yOf, rs, path, labels };
}
const route = {
  id: "route", bg: RT.bg, name: "Route", blurb: "A line with a stop per section, sized by its length. A marker travels it; finished stops are filled in.",
  skipped: "The marker passes stops you don't tick.",
  option: { key: "even", label: "Space stops by section length", def: true },
  tags: (s) => ({ open: "draw", walk: "", full: "", back: "draw", aside: "fade", enter: "" })[s.phase],
  render(C, s) {
    const P = colours(RT, C.background, (p, on) => ({ ring: on(RT.ring) }));
    const G = routeGeo(C), ph = s.phase, at = ph === "walk" || ph === "enter" || ph === "back" || ph === "aside" ? s.k : null;
    const tf = fit(C.title, 1400, 1, 84);
    const els = [bg(P, 80), text("ag title", tf.text, 100, 64, 1400, { fs: tf.fs, align: "center", color: P.ink, hit: "title" }),
      line("route path", G.path(G.x0, G.x1, 48), { strokeColor: P.ink, opacity: 45, strokeWidth: 6, roughness: 1.5 }),
      ellipse("route start", G.x0, G.yOf(G.x0), 10, { backgroundColor: P.ink, strokeColor: P.ink, opacity: 80 })];
    C.cards.forEach((c, i) => { // each finished stop fills in the line up to it
      if (s.marks[i] === "done") els.push(line(`route ${c.id} done`, G.path(i ? G.xs[i - 1] : G.x0, G.xs[i], 16), { strokeColor: P.ink, strokeWidth: 10, roughness: 1, card: c.id }));
    });
    C.cards.forEach((c, i) => {
      const g = G.labels[i], m = s.marks[i], done = m === "done", o = { card: c.id };
      const dim = ph === "enter" && i !== s.k ? 0 : (ph === "walk" && i !== s.k) || (done && ph !== "enter") ? 62 : 100;
      els.push(ellipse(`route ${c.id} stop`, g.x, g.y, g.r, { backgroundColor: done ? P.ink : P.bg, strokeColor: P.ink, strokeWidth: 5, roughness: 0, order: i, ...o }),
        text(`route ${c.id} num`, String(i + 1), g.x - g.r, g.y - g.r * 0.64, 2 * g.r, { fs: g.r * 1.05, align: "center", color: done ? P.bg : P.ink, order: i, ...o }),
        text(`route ${c.id} count`, m === "next" ? "Next" : slides(c.n), g.cx - g.lw / 2, g.cy, g.lw, { fs: 26, fam: HAND, align: "center", color: m === "next" ? P.ring : P.ink, op: ph === "aside" && i === at ? 0 : P.dim(dim * 0.85), order: i, ...o }),
        text(`route ${c.id} title`, g.tf.text, g.cx - g.lw / 2, g.ty, g.lw, { fs: g.tf.fs, align: "center", color: P.ink, op: P.dim(dim), order: i, ...o }),
        hitBox(`route ${c.id} hit`, c.id, g.cx - g.lw / 2, g.top, g.lw, g.bottom - g.top));
    });
    if (at != null) els.push(ellipse("route marker", G.xs[at], G.yOf(G.xs[at]), G.rs[at] + 15, { strokeColor: P.ring, strokeWidth: 7, roughness: 1 }));
    else { const x = G.x0; els.push(ellipse("route marker", x, G.yOf(x), 18, { strokeColor: P.ring, strokeWidth: 7, roughness: 1 })); }
    if (ph === "aside" && at != null) { const g = G.labels[at]; els.push(...hereTag("route", g.cx, g.cy - 4, { fill: P.ring, ink: P.bg, fs: 22 })); } // in place of its slide count, so it never meets a neighbour's label
    if (ph === "full" || ph === "back" || ph === "aside") els.push(...footer(C, P, 846));
    if (ph !== "enter") return els;
    const g = G.labels[s.k], vw = Math.max(640, (g.bottom - g.top + 120) * 16 / 9, g.lw + 160), vh = (vw * 9) / 16;
    const v = [Math.max(0, Math.min(W - vw, g.cx - vw / 2)), Math.max(0, Math.min(H - vh, (g.top + g.bottom) / 2 - vh / 2)), vw, vh];
    return { els: throughCamera(els, v), view: v };
  },
};

// ── 5. Cards on the table: a face-down pile; each press deals a card face up. A return ticks off the done ones ──
const TB = { bg: "#ece4d3", card: "#fffdf6", back: "#2fa58a", edge: "#3a3833", rule: "#e07a6f", ink: "#2b2a27", tick: "#2fa58a", here: "#e07a6f" };
function indexCard(c, i, [x, y, w, h], angle, { lifted = false, mark = "todo", face = true, order, dyn = false } = {}) {
  const K = `tb ${c.id}`, done = mark === "done", o = dyn ? { card: c.id } : {};
  const rot = ([px, py]) => { const cx = x + w / 2, cy = y + h / 2, dx = px - cx, dy = py - cy; return [cx + dx * Math.cos(angle) - dy * Math.sin(angle), cy + dx * Math.sin(angle) + dy * Math.cos(angle)]; };
  const sh = lifted ? 0.06 * h : 0.02 * h;
  const out = [rect(`${K} shadow`, x + sh, y + sh * 1.4, w, h, { backgroundColor: lifted ? "#00000030" : "#0000001e", angle, order, ...o }),
    rect(`${K} card`, x, y, w, h, face ? { backgroundColor: TB.card, strokeColor: mark === "next" ? TB.tick : TB.edge, strokeWidth: mark === "next" ? 5 : 2, roughness: 1, angle, opacity: done ? 82 : 100, hit: c.id, order, ...o }
      : { backgroundColor: TB.back, fillStyle: "cross-hatch", strokeColor: TB.edge, strokeWidth: 2, roughness: 1, angle, order })];
  if (!face) return out;
  const nf = h * 0.17, tf = fit(c.title, w * 0.86, 3, h * 0.16, HAND), body = h * 0.62;
  out.push(line(`${K} rule`, [rot([x + w * 0.05, y + h * 0.27]), rot([x + w * 0.95, y + h * 0.27])], { strokeColor: TB.rule, strokeWidth: Math.max(1.5, h / 150), roughness: 0.6, opacity: 80, order, ...o }),
    text(`${K} num`, String(i + 1), x + w * 0.06, y + h * 0.04, w * 0.3, { fs: nf, color: TB.ink, op: done ? 50 : 100, order, ...o }),
    text(`${K} title`, tf.text, x + w * 0.07, y + h * 0.3 + (body - tf.h) / 2, w * 0.86, { fs: tf.fs, fam: HAND, color: TB.ink, op: done ? 50 : 100, order, ...o }),
    text(`${K} count`, mark === "next" ? "Next" : slides(c.n), x + w * 0.5, y + h * 0.05, w * 0.44, { fs: h * 0.075, fam: HAND, align: "right", color: mark === "next" ? TB.tick : TB.ink, op: done ? 35 : 60, order, ...o }));
  if (done) out.push(tick(`${K} tick`, x + w * 0.68, y + h * 0.36, w * 0.24, TB.tick, { strokeWidth: Math.max(4, w / 50), ...o }));
  return out;
}
const table = {
  id: "cards", bg: TB.bg, name: "Cards on the table", blurb: "Hand-drawn index cards, dealt one per press from a face-down pile. A return ticks off the done ones and lifts the next.",
  skipped: "Cards you don't tick are dealt with the next ticked one.",
  tags: (s) => ({ open: "pop", walk: "", full: "", back: "", aside: "fade", enter: "" })[s.phase],
  render(C, s) {
    // the cards are paper on any table; only what's written on the table itself changes
    const P = colours(TB, C.background);
    const els = [bg(P)], n = C.n, ph = s.phase, L = layoutCards(n, 232, C.footer ? 760 : 806); // room for a lifted card above the footer
    const tilt = (c) => ((hash(c.id) % 5) - 2) * 0.012;
    const spot = (i) => { const r = L[i], w = r.w * 0.92, h = Math.min(r.h, w * 0.6); return [r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h]; };
    const grow = ([x, y, w, h], k) => [x - (w * (k - 1)) / 2, y - (h * (k - 1)) / 2, w * k, h * k];
    if (ph === "enter") return [...els, ...indexCard(C.cards[s.k], s.k, [90, 80, 1420, 740], 0, { lifted: true })];
    const tf = fit(C.title, ph === "open" ? 1400 : 1200, 1, ph === "open" ? 100 : 64);
    els.push(ph === "open" ? text("ag title", tf.text, 100, 90, 1400, { fs: tf.fs, align: "center", color: P.ink, hit: "title" }) : text("ag title", tf.text, 70, 60, 1200, { fs: tf.fs, color: P.ink, hit: "title" }));
    const lifted = ph === "walk" || ph === "back" || ph === "aside" ? s.k : null;
    if (ph === "open") {
      for (let i = n - 1; i >= 0; i--) els.push(...indexCard(C.cards[i], i, [560 + i * 4, 360 - i * 5, 480, 288], i % 2 ? 0.045 : -0.035, { face: false, order: n - i }));
      return els;
    }
    const pile = C.cards.map((c, i) => i).filter((i) => !s.shown.has(i));
    for (let j = pile.length - 1; j >= 0; j--) els.push(...indexCard(C.cards[pile[j]], pile[j], [1400 + j * 5, 690 - j * 5, 300, 180], j % 2 ? 0.08 : -0.06, { face: false }));
    C.cards.forEach((c, i) => { if (s.shown.has(i) && i !== lifted) els.push(...indexCard(c, i, spot(i), tilt(c), { mark: s.marks[i], order: i, dyn: true })); });
    if (ph !== "walk") els.push(...footer(C, P, 846));
    if (lifted != null) {
      const box = grow(spot(lifted), n > 4 ? 1.3 : 1.15);
      els.push(...indexCard(C.cards[lifted], lifted, box, 0, { lifted: true }));
      if (ph === "aside") els.push(...hereTag("tb", box[0] + box[2] / 2, box[1] - 58, { fill: TB.here, ink: "#ffffff" }));
    }
    return els;
  },
};

export const STYLE_LIST = [camera, oneByOne, spotlight, route, table];
export const STYLES = Object.fromEntries(STYLE_LIST.map((s) => [s.id, s]));
export const DEFAULT_STYLE = "spotlight";
