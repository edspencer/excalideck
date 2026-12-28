// The deck format's elements: one line of text per element, and the conversion between that and Excalidraw's JSON.
// Pure: no DOM, no Node built-ins, so the player, the CLI and an editor can all use it.
//
//   <kind> <id> ["label or text"] [.style] [x,y] [WxH] [key=value …] [flags …] [{json extras}] [t{label json extras}]
//
// A format element is { kind, id, text, style, x, y, w, h, p: { key: value }, extras, lextras }. `p` holds only
// what differs from the style and the defaults. See FORMAT.md for the whole format.
import { textWidth } from "../scene.js";

export const KIND = { rectangle: "rect", ellipse: "oval", diamond: "diamond", text: "text", arrow: "arrow", line: "line",
  image: "image", freedraw: "draw", embeddable: "embed" };
export const TYPE = Object.fromEntries(Object.entries(KIND).map(([t, k]) => [k, t]));
const SHAPES = new Set(["rect", "oval", "diamond"]);
const LINES = new Set(["arrow", "line"]);
export const isShape = (k) => SHAPES.has(k);
export const isLine = (k) => LINES.has(k);

/** Every property, its default for a kind, and how it's written. Order here is the order on a line. */
export function defaults(kind) {
  const d = { stroke: "#1e1e1e", fill: "transparent", fillStyle: "solid", sw: 2, line: "solid", rough: 1, op: 100,
    round: SHAPES.has(kind) || LINES.has(kind) ? (kind === "rect" ? 3 : 2) : "none", angle: 0, locked: false, link: null, g: "" };
  if (kind === "image") d.stroke = "transparent";
  if (kind === "text") Object.assign(d, { color: "#1e1e1e", fs: 20, font: 5, align: "left", valign: "top", lh: 1.25 });
  else if (SHAPES.has(kind) || LINES.has(kind)) Object.assign(d, { fs: 20, font: 5, align: "center", valign: "middle", color: "#1e1e1e", lh: 1.25, lop: null });
  if (LINES.has(kind)) Object.assign(d, { pts: "", p0: "0,0", from: null, to: null, start: null, end: kind === "arrow" ? "arrow" : null, polygon: false });
  if (kind === "draw") Object.assign(d, { pts: "", p0: "0,0" });
  if (kind === "image") d.file = null;
  Object.assign(d, { key: null, order: null, delay: null, grid: null, gridColor: null, sat: null });
  return d;
}
const ORDER = ["stroke", "fill", "color", "fs", "font", "align", "valign", "lh", "lop", "sw", "rough", "op", "round", "angle",
  "fillStyle", "pts", "p0", "from", "to", "start", "end", "file", "key", "order", "delay", "grid", "gridColor", "sat", "link", "g",
  "section", "only", "seed"];
// properties that aren't Excalidraw's: they belong to the format (agenda boards) and are never compiled into an element
export const FORMAT_ONLY = new Set(["section", "only"]);

// ── numbers ──────────────────────────────────────────────────────────────────
// Numbers are written with 2 decimals. setPrecision(n) changes that (the converter's --precision): used to show that
// what's left of a pixel difference comes from rounding alone.
let P = 100;
export const setPrecision = (d) => { P = 10 ** d; };
export const r2 = (v) => { const n = P > 1e12 ? v : Math.round(v * P) / P; return Object.is(n, -0) ? 0 : n; };
const fmt = (v) => String(r2(v));
const NUM = String.raw`-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?`;
const POS = new RegExp(`^(${NUM}),(${NUM})$`), SIZE = new RegExp(`^(${NUM})x(${NUM})$`);

// ── Excalidraw → format ──────────────────────────────────────────────────────
// Fields Excalidraw regenerates, or that the format holds another way. Everything else not modelled is kept in extras.
export const IGNORED = new Set(["id", "type", "x", "y", "width", "height", "version", "versionNonce", "updated", "index", "isDeleted",
  "boundElements", "frameId", "containerId", "lastCommittedPoint", "seed", "created"]);
const MODELLED = new Set(["angle", "strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness", "opacity",
  "groupIds", "roundness", "link", "locked", "customData", "text", "originalText", "fontSize", "fontFamily", "textAlign", "verticalAlign",
  "lineHeight", "points", "startBinding", "endBinding", "startArrowhead", "endArrowhead", "polygon", "fileId"]);
// fields left out when they hold Excalidraw's usual value
const QUIET = { status: "saved", scale: [1, 1], crop: null, autoResize: true, elbowed: false, labelPosition: null };
const CD = { key: "key", order: "order", delay: "delay", grid: "grid", gridColor: "gridColor", saturation: "sat" };

const roundOf = (r) => (!r ? "none" : r.value != null ? `${r.type}:${r.value}` : r.type);
const roundness = (v) => (v === "none" || v == null ? null : typeof v === "number" ? { type: v } : { type: +String(v).split(":")[0], value: +String(v).split(":")[1] });
const ptsOf = (pts) => pts.slice(1).map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(";");
const parsePts = (s, p0) => [p0 ? p0.split(",").map(Number) : [0, 0], ...(s ? s.split(";").map((q) => q.split(",").map(Number)) : [])];
const bindingOf = (b, idOf) => {
  if (!b) return null;
  const known = Object.keys(b).every((k) => ["elementId", "focus", "gap"].includes(k));
  if (!known) return JSON.stringify({ ...b, elementId: idOf(b.elementId) });
  const id = idOf(b.elementId);
  return (b.focus ?? 0) === 0 && (b.gap ?? 8) === 8 ? id : `${id}@${r2(b.focus ?? 0)},${r2(b.gap ?? 8)}`;
};
const binding = (v, idOf) => {
  if (v == null) return null;
  if (v[0] === "{") { const o = JSON.parse(v); return { ...o, elementId: idOf(o.elementId) }; }
  const [id, rest] = String(v).split("@"), [focus, gap] = rest ? rest.split(",").map(Number) : [0, 8];
  return { elementId: idOf(id), focus, gap };
};

/** Width and height Excalidraw would give a text, from measured glyph widths. */
export function textSize(text, fs, font, lh = 1.25) {
  const lines = String(text).split("\n");
  return [Math.max(...lines.map((l) => textWidth(l, fs, font))), lines.length * fs * lh];
}

/**
 * One Excalidraw element (and its label, if any) as a format element. x,y are made relative to (ox, oy).
 * `idOf` maps an Excalidraw id to a format id (for bindings); `groupOf` does the same for group ids.
 */
export function fromExcalidraw(e, label, ox = 0, oy = 0, idOf = (x) => x, groupOf = (x) => x) {
  const kind = KIND[e.type];
  if (!kind) return { kind: "raw", id: e.id, raw: strip(e, ox, oy), x: r2(e.x - ox), y: r2(e.y - oy) };
  const D = defaults(kind), p = {}, set = (k, v) => { if (!same(v, D[k])) p[k] = v; };
  const el = { kind, id: e.id, x: r2(e.x - ox), y: r2(e.y - oy), w: r2(e.width), h: r2(e.height), p };
  if (kind === "text") { el.text = e.text; set("color", e.strokeColor); } else set("stroke", e.strokeColor);
  set("fill", e.backgroundColor); set("fillStyle", e.fillStyle); set("sw", e.strokeWidth); set("line", e.strokeStyle);
  set("rough", e.roughness); set("op", e.opacity); set("round", roundOf(e.roundness)); set("angle", e.angle);
  set("locked", !!e.locked); set("link", e.link ?? null); set("g", (e.groupIds || []).map(groupOf).join(","));
  if (kind === "text") {
    set("fs", e.fontSize); set("font", e.fontFamily); set("align", e.textAlign); set("valign", e.verticalAlign); set("lh", e.lineHeight);
    const [w, h] = textSize(e.text, r2(e.fontSize), e.fontFamily, r2(e.lineHeight || 1.25));
    if (Math.abs(r2(w) - el.w) < 0.005 && Math.abs(r2(h) - el.h) < 0.005) { delete el.w; delete el.h; }
  }
  if (isLine(kind) || kind === "draw") {
    const pts = e.points || [[0, 0]];
    set("pts", ptsOf(pts)); set("p0", `${fmt(pts[0][0])},${fmt(pts[0][1])}`);
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    if (Math.abs(r2(Math.max(...xs) - Math.min(...xs)) - el.w) < 0.005 && Math.abs(r2(Math.max(...ys) - Math.min(...ys)) - el.h) < 0.005) { delete el.w; delete el.h; }
  }
  if (isLine(kind)) {
    set("from", bindingOf(e.startBinding, idOf)); set("to", bindingOf(e.endBinding, idOf));
    set("start", e.startArrowhead ?? null); set("end", e.endArrowhead ?? null); set("polygon", !!e.polygon);
  }
  if (kind === "image") set("file", e.fileId);
  const cd = e.customData?.excalideck || {};
  for (const [k, f] of Object.entries(CD)) if (cd[k] != null) set(f, cd[k]);
  const extras = extrasOf(e);
  const cdRest = { ...(e.customData || {}) }, xdRest = { ...cd };
  for (const k of Object.keys(CD)) delete xdRest[k];
  if (Object.keys(xdRest).length) cdRest.excalideck = xdRest; else delete cdRest.excalideck;
  if (Object.keys(cdRest).length) extras.customData = cdRest;
  if (Object.keys(extras).length) el.extras = extras;
  if (label) {
    el.text = label.text;
    set("fs", label.fontSize); set("font", label.fontFamily); set("align", label.textAlign); set("valign", label.verticalAlign);
    set("color", label.strokeColor); set("lh", label.lineHeight);
    if ((label.opacity ?? 100) !== (e.opacity ?? 100)) p.lop = label.opacity;
    const lx = extrasOf(label, ["strokeColor", "opacity"]);
    const LD = { backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, roundness: null,
      angle: 0, locked: false, link: null, groupIds: e.groupIds || [] };
    for (const [k, v] of Object.entries(LD)) if (!same(label[k] ?? null, v)) lx[k] = label[k];
    if (label.customData) lx.customData = label.customData;
    if (Object.keys(lx).length) el.lextras = lx;
  }
  return el;
}
function extrasOf(e, skip = []) {
  const x = {};
  for (const [k, v] of Object.entries(e)) {
    if (IGNORED.has(k) || MODELLED.has(k) || skip.includes(k)) continue;
    if (k in QUIET && same(v, QUIET[k])) continue;
    x[k] = v;
  }
  if (e.type === "text" && e.originalText != null && e.originalText !== e.text) x.originalText = e.originalText;
  return x;
}
const strip = (e, ox, oy) => { const o = { ...e }; for (const k of ["id", "version", "versionNonce", "updated", "index", "frameId", "isDeleted"]) delete o[k]; o.x = r2(e.x - ox); o.y = r2(e.y - oy); return o; };
export const same = (a, b) => (a === b) || (a == null && b == null) || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9) ||
  (typeof a === "object" && typeof b === "object" && a && b && JSON.stringify(a) === JSON.stringify(b));

// ── styles: what a line means once its style and the defaults are filled in ───
/** Full properties of an element: defaults, then its style chain, then its own. */
export function resolve(el, styles) {
  const D = defaults(el.kind);
  const chain = [];
  for (let s = el.style, guard = 0; s && guard < 20; guard++) { const st = styles?.get(s); if (!st) throw new Error(`no style "${s}" (used by ${el.id})`); chain.unshift(st); s = st.base; }
  const out = { ...D };
  for (const st of chain) Object.assign(out, st.p);
  Object.assign(out, el.p);
  return out;
}

// ── format → Excalidraw ──────────────────────────────────────────────────────
/**
 * The Excalidraw element(s) for one format element: [shape, label?]. `ctx`: { ox, oy (where the slide is on the
 * canvas), frameId, idOf (format id → Excalidraw id), seedOf (format id → seed), groupOf, styles }.
 */
export function toExcalidraw(el, ctx) {
  const { ox = 0, oy = 0, frameId = null, idOf = (x) => x, seedOf = hashSeed, groupOf = (x) => x } = ctx;
  if (el.kind === "raw") return [{ ...el.raw, id: idOf(el.id), x: el.raw.x + ox, y: el.raw.y + oy, frameId, version: 1, versionNonce: 1, isDeleted: false, updated: 1 }];
  const R = el.r || resolve(el, ctx.styles), id = idOf(el.id), kind = el.kind, type = TYPE[kind];
  const e = { id, type, x: ox + el.x, y: oy + el.y, width: el.w ?? 0, height: el.h ?? 0, angle: R.angle,
    strokeColor: kind === "text" ? R.color : R.stroke, backgroundColor: R.fill, fillStyle: R.fillStyle, strokeWidth: R.sw,
    strokeStyle: R.line, roughness: R.rough, opacity: R.op, groupIds: R.g ? String(R.g).split(",").map(groupOf) : [], frameId,
    roundness: roundness(R.round), seed: seedOf(el.id), version: 1, versionNonce: 1, isDeleted: false, boundElements: [],
    updated: 1, link: R.link ?? null, locked: !!R.locked };
  if (kind === "text") {
    const [w, h] = textSize(el.text, R.fs, R.font, R.lh);
    Object.assign(e, { width: el.w ?? w, height: el.h ?? h, text: el.text, originalText: el.text, fontSize: R.fs, fontFamily: R.font,
      textAlign: R.align, verticalAlign: R.valign, containerId: null, autoResize: true, lineHeight: R.lh });
  }
  if (isLine(kind) || kind === "draw") {
    const pts = parsePts(R.pts, R.p0 === "0,0" ? null : R.p0), xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    Object.assign(e, { points: pts, width: el.w ?? Math.max(...xs) - Math.min(...xs), height: el.h ?? Math.max(...ys) - Math.min(...ys), lastCommittedPoint: null });
  }
  if (isLine(kind)) Object.assign(e, { startBinding: binding(R.from, idOf), endBinding: binding(R.to, idOf), startArrowhead: R.start ?? null,
    endArrowhead: R.end ?? null, ...(kind === "arrow" ? { elbowed: false } : {}), ...(R.polygon ? { polygon: true } : {}) });
  if (kind === "image") Object.assign(e, { fileId: R.file, status: "saved", scale: [1, 1], crop: null });
  const cd = {};
  for (const [k, f] of Object.entries(CD)) if (R[f] != null) cd[k] = R[f];
  const x = el.extras ? structuredClone(el.extras) : {};
  if (x.customData || Object.keys(cd).length) {
    const c = x.customData || {};
    if (Object.keys(cd).length) c.excalideck = { ...(c.excalideck || {}), ...cd };
    e.customData = c; delete x.customData;
  }
  Object.assign(e, x);
  if (R.seed != null) e.seed = R.seed;
  const out = [e];
  if (el.text != null && kind !== "text") {
    const [w, h] = textSize(el.text, R.fs, R.font, R.lh);
    const t = { id: id + ".t", type: "text", x: 0, y: 0, width: w, height: h, angle: 0, strokeColor: R.color, backgroundColor: "transparent",
      fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: R.lop ?? R.op, groupIds: e.groupIds, frameId,
      roundness: null, seed: seedOf(el.id + ".t"), version: 1, versionNonce: 1, isDeleted: false, boundElements: [], updated: 1, link: null,
      locked: false, text: el.text, originalText: el.text, fontSize: R.fs, fontFamily: R.font, textAlign: R.align, verticalAlign: R.valign,
      containerId: id, autoResize: true, lineHeight: R.lh, ...(el.lextras ? structuredClone(el.lextras) : {}) };
    placeLabel(e, t);
    e.boundElements.push({ type: "text", id: t.id });
    out.push(t);
  }
  return out;
}
/** Where Excalidraw puts a label in its shape, or on its arrow (5 px padding, as Excalidraw's BOUND_TEXT_PADDING). */
export function placeLabel(c, t) {
  if (c.points) {
    const p = c.points, k = p.length, m = k % 2 ? p[(k - 1) / 2] : [(p[k / 2 - 1][0] + p[k / 2][0]) / 2, (p[k / 2 - 1][1] + p[k / 2][1]) / 2];
    t.x = c.x + m[0] - t.width / 2; t.y = c.y + m[1] - t.height / 2; return;
  }
  t.x = t.textAlign === "left" ? c.x + 5 : t.textAlign === "right" ? c.x + c.width - t.width - 5 : c.x + (c.width - t.width) / 2;
  t.y = t.verticalAlign === "top" ? c.y + 5 : t.verticalAlign === "bottom" ? c.y + c.height - t.height - 5 : c.y + (c.height - t.height) / 2;
}
/** A seed for an element that doesn't have one of its own: the same id always wobbles the same way. */
export function hashSeed(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 2147483647 || 1; }

// ── text: tokens ─────────────────────────────────────────────────────────────
/** Split a line into tokens: words, "json strings", {json}, t{json}, [tags]; a lone # starts a comment. */
export function tokenize(line) {
  const out = []; let i = 0;
  while (i < line.length) {
    while (line[i] === " " || line[i] === "\t") i++;
    if (i >= line.length) break;
    let start = i, depth = 0, inStr = false;
    if (line[i] === "#" && (line[i + 1] === undefined || line[i + 1] === " ")) break;
    if (line[i] === "[") { const j = line.indexOf("]", i); if (j < 0) throw new Error(`unclosed [ in: ${line}`); out.push(line.slice(i, j + 1)); i = j + 1; continue; }
    for (; i < line.length; i++) {
      const c = line[i];
      if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if ((c === " " || c === "\t") && depth === 0) break;
    }
    if (inStr || depth) throw new Error(`unbalanced quote or brace in: ${line}`);
    out.push(line.slice(start, i));
  }
  return out;
}
const needsQuote = (s) => s === "" || /[\s"{}[\]#]/.test(s) || /^[.^+~-]/.test(s);
const val = (v) => (typeof v === "number" ? fmt(v) : typeof v === "boolean" ? String(v) : v == null ? "none" : needsQuote(String(v)) ? JSON.stringify(String(v)) : String(v));
const unval = (s) => (s[0] === '"' ? JSON.parse(s) : s === "" ? null : s === "true" ? true : s === "false" ? false : new RegExp(`^${NUM}$`).test(s) ? Number(s) : s);
// keys where `none` means no value (an arrow without a head, an unbound end…)
const NULLABLE = new Set(["start", "end", "from", "to", "link", "lop", "key", "order", "delay", "grid", "gridColor", "sat", "file"]);
// keys whose values stay strings even when they look like numbers
const STRINGY = new Set(["key", "link", "g", "file", "from", "to", "pts", "p0", "section", "only", "gridColor", "stroke", "fill", "color", "start", "end"]);

/** Tokens for a set of properties, in a fixed order. With `explicit`, flags are written as key=value (for `~` lines). */
export function propTokens(kind, p, explicit = false) {
  const D = defaults(kind), out = [], flags = [];
  const keys = Object.keys(p).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
  for (const k of keys) {
    const v = p[k];
    if (!explicit) {
      if (k === "line" && (v === "dashed" || v === "dotted")) { flags.push(v); continue; }
      if (k === "round" && v === "none" && D.round !== "none") { flags.push("sharp"); continue; }
      if ((k === "locked" || k === "polygon") && v === true) { flags.push(k); continue; }
    }
    out.push(`${k}=${v === undefined ? "" : val(v)}`);
  }
  return [...out, ...flags];
}

/** One element as a line. */
export function printElement(el) {
  if (el.kind === "raw") return `raw ${el.id} ${JSON.stringify(el.raw)}`;
  const t = [el.kind, el.id];
  if (el.text != null) t.push(JSON.stringify(el.text));
  if (el.style) t.push("." + el.style);
  t.push(`${fmt(el.x)},${fmt(el.y)}`);
  if (el.w != null) t.push(`${fmt(el.w)}x${fmt(el.h)}`);
  t.push(...propTokens(el.kind, el.p));
  if (el.extras) t.push(JSON.stringify(el.extras));
  if (el.lextras) t.push("t" + JSON.stringify(el.lextras));
  return t.join(" ");
}

/** Parse the tokens of an element line (or the change part of a `~` line) into fields. */
export function parseTokens(tokens, kind) {
  const f = { p: {} };
  for (const tk of tokens) {
    let m;
    if (tk[0] === '"') f.text = JSON.parse(tk);
    else if (tk[0] === "{") f.extras = JSON.parse(tk);
    else if (tk.startsWith("t{")) f.lextras = JSON.parse(tk.slice(1));
    else if (tk[0] === "." && tk.length > 1) f.style = tk.slice(1);
    else if (tk[0] === "^") f.after = tk.slice(1);
    else if ((m = POS.exec(tk))) { f.x = +m[1]; f.y = +m[2]; }
    else if ((m = SIZE.exec(tk))) { f.w = +m[1]; f.h = +m[2]; }
    else if ((m = /^([A-Za-z][\w-]*)=(.*)$/.exec(tk))) {
      const [, k, raw] = m;
      f.p[k] = raw === "" ? undefined : raw === "none" && NULLABLE.has(k) ? null : STRINGY.has(k) ? (raw[0] === '"' ? JSON.parse(raw) : raw) : unval(raw);
    }
    else if (tk === "dashed" || tk === "dotted") f.p.line = tk;
    else if (tk === "sharp") f.p.round = "none";
    else if (tk === "locked" || tk === "polygon") f.p[tk] = true;
    else throw new Error(`don't understand "${tk}"${kind ? ` on a ${kind}` : ""}`);
  }
  return f;
}

/** Parse one element line (`rect id …`) into a format element. */
export function parseElement(line) {
  const tk = tokenize(line);
  const [kind, id, ...rest] = tk;
  if (kind === "raw") { const raw = JSON.parse(rest.join(" ")); return { kind, id, raw, x: raw.x, y: raw.y }; }
  if (!TYPE[kind]) throw new Error(`unknown element kind "${kind}" in: ${line}`);
  if (!id) throw new Error(`element without an id: ${line}`);
  const f = parseTokens(rest, kind);
  const el = { kind, id, x: f.x ?? 0, y: f.y ?? 0, p: f.p };
  for (const k of ["text", "style", "extras", "lextras"]) if (f[k] !== undefined) el[k] = f[k];
  if (f.w != null) { el.w = f.w; el.h = f.h; }
  if (f.after !== undefined) el.after = f.after;
  for (const k of Object.keys(el.p)) if (el.p[k] === undefined) delete el.p[k];
  return el;
}
