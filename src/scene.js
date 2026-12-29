// Shared by the browser player and the Node CLI: reading an .excalidraw file into slides,
// and deciding which shapes on one slide correspond to which shapes on the next.
import { ADVANCE } from "./metrics.js";

export const TRANSITIONS = ["morph", "zoom", "camera", "fade", "cut"];
export const APPEARS = ["fade", "pop", "draw", "rise"];
/** Speed words and the duration multiplier each one means. Any positive number also works: `[speed=0.8]`. */
export const SPEED_WORDS = { slow: 1.6, normal: 1, fast: 0.6 };
/** A `speed` option ("slow", "normal", "fast" or a positive number) → its frame-name tag, or null for normal speed. */
export function speedTag(speed) {
  if (speed == null) return null;
  if (typeof speed === "number") {
    if (!(speed > 0 && Number.isFinite(speed))) throw new Error(`speed must be a positive number, not ${speed}`);
    return speed === 1 ? null : `speed=${speed}`;
  }
  if (!Object.hasOwn(SPEED_WORDS, speed)) throw new Error(`unknown speed "${speed}" (use ${Object.keys(SPEED_WORDS).join(", ")} or a number such as 0.8)`);
  return speed === "normal" ? null : speed;
}
export const norm =(s) => String(s).toLowerCase().replace(/\s+/g, " ").trim();

/** Width in px of one line of text, from measured advance widths (no canvas needed). */
export function textWidth(line, fontSize, fontFamily = 5) {
  const table = ADVANCE[fontFamily] || ADVANCE[5];
  let w = 0;
  for (const ch of line) w += table[ch] ?? table["M"] ?? 60;
  return (w * fontSize) / 100;
}

/** "03 Opening the box [zoom pop]" → { num: 3, title, mode: "zoom", appear: "pop", … } */
export function parseFrameName(name = "", idx = 0) {
  const tags = [...name.matchAll(/\[([^\]]*)\]/g)].flatMap((m) => m[1].toLowerCase().split(/[\s,]+/)).filter(Boolean);
  let mode = null, appear = null, speed = 1, stagger = true, drift = false;
  const unknown = [];
  for (const t of tags) {
    if (TRANSITIONS.includes(t) && !mode) mode = t;
    else if (APPEARS.includes(t)) appear = t;
    else if (Object.hasOwn(SPEED_WORDS, t)) speed = SPEED_WORDS[t];
    else if (/^speed=(\d+\.?\d*|\.\d+)$/.test(t) && parseFloat(t.slice(6)) > 0) speed = parseFloat(t.slice(6));
    else if (t === "nostagger") stagger = false;
    else if (t === "drift") drift = true;
    else unknown.push(t);
  }
  const num = name.match(/^\s*(\d+(?:\.\d+)?)/);
  const title = name.replace(/\[[^\]]*\]/g, "").replace(/^\s*\d+(\.\d+)?\s*[.:\-–—)]?\s*/, "").trim();
  return { mode, appear, speed, stagger, drift, unknownTags: unknown, num: num ? parseFloat(num[1]) : null, title: title || `Slide ${idx + 1}` };
}

/**
 * Turn Excalidraw JSON into slides. Each slide: { title, mode, appear, x, y, w, h, items[] }.
 * Item coordinates are relative to their frame. `opts.image(fileId, file)` may return a drawable image.
 */
export function loadScene(data, opts = {}) {
  const all = (data.elements || []).filter((e) => !e.isDeleted);
  const byId = new Map(all.map((e) => [e.id, e]));
  const zOf = new Map(all.map((e, i) => [e.id, i]));
  const files = data.files || {};
  const labelOf = new Map();
  for (const e of all) if (e.type === "text" && e.containerId && byId.has(e.containerId)) labelOf.set(e.containerId, e);

  let frames = all.filter((e) => e.type === "frame" || e.type === "magicframe").map((el, idx) => ({ el, idx, name: el.name || "", ...parseFrameName(el.name || "", idx) }));
  frames.sort((a, b) => (a.num ?? 1e9) - (b.num ?? 1e9) || a.idx - b.idx);
  if (!frames.length && all.length) { // no frames: the whole drawing is one slide
    const xs = all.flatMap((e) => [e.x, e.x + e.width]), ys = all.flatMap((e) => [e.y, e.y + e.height]);
    const x = Math.min(...xs) - 60, y = Math.min(...ys) - 60;
    frames = [{ el: { id: null, x, y, width: Math.max(...xs) - x + 60, height: Math.max(...ys) - y + 60 }, idx: 0, name: "", ...parseFrameName("", 0), all: true }];
  }

  const slides = frames.map((fr) => {
    const fx = fr.el.x, fy = fr.el.y;
    const members = all.filter((e) => (fr.all ? e.type !== "frame" : e.frameId === fr.el.id) &&
      !(e.type === "text" && e.containerId && byId.has(e.containerId)));
    const items = members.map((e) => {
      const lab = labelOf.get(e.id), it = makeItem(e, fx, fy, lab, zOf.get(e.id), files, opts);
      const alt = e.customData?.excalideck?.alt, lalt = lab?.customData?.excalideck?.alt;
      if (it && (alt || lalt)) { // how this card's shape looks in each mark: the player picks one while presenting
        it.alt = { card: (alt || lalt).card };
        for (const X of ["done", "todo", "next", "here"]) if (alt?.[X] || lalt?.[X]) it.alt[X] = makeItem(withAlt(e, alt?.[X]), fx, fy, lab && withAlt(lab, lalt?.[X]), zOf.get(e.id), files, opts);
      }
      return it;
    }).filter(Boolean);
    const itemById = new Map(items.map((i) => [i.id, i]));
    for (const it of items) if (it.pts && it.type !== "freedraw") {
      it.startAttach = attachInfo(it, itemById.get(it.startId), 0);
      it.endAttach = attachInfo(it, itemById.get(it.endId), it.pts.length - 1);
      const s = itemById.get(it.startId)?.key || hitKey(items, it.pts[0]);
      const t = itemById.get(it.endId)?.key || hitKey(items, it.pts.at(-1));
      it.startKey = s; it.endKey = t;
      it.key = s || t ? `A:${s || "?"}>${t || "?"}` : null;
    }
    const cd = fr.el.customData?.excalideck || {};
    const okDepth = Number.isInteger(cd.depth) && cd.depth >= 0, okSeries = typeof cd.series === "string" && cd.series !== "";
    const bad = { ...(cd.depth != null && !okDepth ? { depth: cd.depth } : {}), ...(cd.series != null && !okSeries ? { series: cd.series } : {}) };
    // section: the one it's in (last: its last slide). aside: only A or a link reach it. skip: arrows pass it (unless
    // you're already in that section). agenda: the frame A goes to from here.
    const flow = { ...(typeof cd.section === "string" ? { section: cd.section } : {}), ...(cd.last === true ? { last: true } : {}), ...(cd.aside === true ? { aside: true } : {}),
      ...(typeof cd.skip === "string" ? { skip: cd.skip } : {}), ...(typeof cd.agenda === "string" ? { agenda: cd.agenda } : {}),
      ...(cd.zoomed === true ? { zoomed: true } : {}), ...(typeof cd.slide === "string" ? { ref: cd.slide } : {}) };
    return { ...fr, ...flow, id: fr.el.id, x: fx, y: fy, w: fr.el.width, h: fr.el.height, view: cd.view || null,
      depth: okDepth ? cd.depth : 0, series: okSeries ? cd.series : null, ...(Object.keys(bad).length ? { badMeta: bad } : {}), items };
  });
  return { slides, bg: data.appState?.viewBackgroundColor || "#ffffff" };
}

/**
 * Where each slide of `A` is in `B`, a later version of the same deck: an index per slide, -1 for one that's gone.
 * `ref` (its file and step, in a deck folder) says it best. A drawing's frames have ids of their own, but a compiled
 * deck's are only positions, and a script's shift when something is added before them, so titles come before those.
 */
export function followSlides(A, B) {
  const to = A.map(() => -1), taken = new Set();
  const pass = (key) => {
    const left = new Map();
    B.forEach((s, j) => { const k = key(s); if (k == null || taken.has(j)) return; if (!left.has(k)) left.set(k, []); left.get(k).push(j); });
    A.forEach((s, i) => {
      const k = to[i] < 0 ? key(s) : null, j = k == null ? undefined : left.get(k)?.shift();
      if (j !== undefined) { to[i] = j; taken.add(j); }
    });
  };
  const title = (s) => (s.title === `Slide ${s.idx + 1}` ? null : s.title); // that's what one without a title is called
  pass((s) => s.ref);
  pass((s) => (s.id && !/^frame-\d+$/.test(s.id) ? `${s.id} ${title(s)}` : null));
  pass(title);
  pass((s) => s.id);
  return to;
}
/**
 * The slide of `B` to show someone who was on slide `i` of `A`: the same one (`to` is from followSlides). If it's gone,
 * the step before it in the same picture, or else the slide that has taken its place.
 */
export function placeAfter(A, B, to, i) {
  if (to[i] >= 0) return to[i];
  let p = i - 1;
  while (p >= 0 && to[p] < 0) p--;
  if (p < 0) return 0;
  const picture = (s) => s.ref?.replace(/:\d+$/, ""), next = to[p] + 1;
  const same = (A[i].ref && picture(A[p]) === picture(A[i])) || (A[i].series && A[p].series === A[i].series);
  return same || !B[next] || B[next].aside || B[next].skip ? to[p] : next;
}

/**
 * The deck's outline, from each frame's `customData.excalideck` { depth, series }. Nothing is inferred.
 * - `depth` (0 if left out) indents a slide: its parent is the nearest slide above it with a smaller depth.
 * - `series` links a run of consecutive slides with the same id into one node, such as the steps that build one
 *   picture. The node takes its first slide's depth; its slides are `steps`.
 * Returns { roots, nodes, split }: nodes in deck order, each { depth, level, series, steps: [slide index], kids },
 * where `level` is how deep it actually sits in the tree; `split` lists the series ids that appear in two runs.
 */
export function outline(slides) {
  const nodes = [], runs = new Map();
  slides.forEach((s, i) => {
    const last = nodes.at(-1);
    if (s.series && last?.series === s.series) { last.steps.push(i); return; }
    nodes.push({ depth: s.depth || 0, level: 0, series: s.series || null, steps: [i], kids: [] });
    if (s.series) runs.set(s.series, (runs.get(s.series) || 0) + 1);
  });
  const roots = [], stack = [];
  for (const n of nodes) {
    while (stack.length && stack.at(-1).depth >= n.depth) stack.pop();
    n.level = stack.length;
    (stack.at(-1)?.kids ?? roots).push(n);
    stack.push(n);
  }
  return { roots, nodes, split: [...runs].filter(([, c]) => c > 1).map(([id]) => id) };
}

/** A usable `delay`: milliseconds, 0 or more. */
export const okDelay = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

function withAlt(e, o) {
  if (!o) return e;
  const { saturation, ...rest } = o, out = { ...e, ...rest };
  if (saturation != null) out.customData = { ...e.customData, excalideck: { ...e.customData?.excalideck, saturation } };
  return out;
}
function makeItem(e, fx, fy, label, z, files, opts) {
  const it = {
    id: e.id, type: e.type, z, x: e.x - fx, y: e.y - fy, w: e.width, h: e.height, angle: e.angle || 0,
    stroke: e.strokeColor, bg: e.backgroundColor, fillStyle: e.fillStyle || "solid", sw: e.strokeWidth ?? 2,
    strokeStyle: e.strokeStyle || "solid", rough: e.roughness ?? 1, op: (e.opacity ?? 100) / 100,
    seed: e.seed || 1, round: !!e.roundness, roundValue: e.roundness?.value, key: null,
  };
  // excalideck extras, kept in Excalidraw's customData so the file still opens anywhere:
  //   key        match this element by name across slides (backgrounds, images, anything unlabelled)
  //   grid       draw a grid of this cell size inside a rectangle (gridColor: its line colour)
  //   saturation 0 = greyscale … 1 = full colour, for images
  //   order      arrive earlier (lower) or later (higher) than reading order; default 0
  //   delay      arrive this many ms after the slide's entrances begin (scaled by its speed), in place of the
  //              automatic stagger. Arrows still wait for the shapes they join; in a zoom, the shape waits for the
  //              camera to stop and then appears where it is
  const cd = e.customData?.excalideck || {};
  if (cd.grid > 0) { it.grid = cd.grid; it.gridColor = cd.gridColor || "rgba(255,255,255,0.08)"; }
  if (cd.saturation != null) it.sat = clamp01(cd.saturation);
  if (Number.isFinite(cd.order)) it.order = cd.order;
  if (typeof cd.goto === "string") it.goto = cd.goto; // a click on it while presenting goes to the frame with this id
  if (cd.delay != null) { if (okDelay(cd.delay)) it.delay = cd.delay; else it.badDelay = cd.delay; } // check warns
  if (label) it.label = { id: label.id, text: label.text, fs: label.fontSize, fam: label.fontFamily, align: label.textAlign,
    valign: label.verticalAlign, color: label.strokeColor, lh: label.lineHeight || 1.25, op: (label.opacity ?? 100) / 100 };
  switch (e.type) {
    case "rectangle": case "ellipse": case "diamond":
      if (label) it.key = "L:" + norm(label.text);
      break;
    case "text":
      it.text = { text: e.text, fs: e.fontSize, fam: e.fontFamily, align: e.textAlign || "left", lh: e.lineHeight || 1.25 };
      it.key = "T:" + norm(e.text);
      break;
    case "arrow": case "line":
      it.pts = (e.points || []).map(([px, py]) => [it.x + px, it.y + py]);
      it.startId = e.startBinding?.elementId; it.endId = e.endBinding?.elementId;
      it.heads = [e.startArrowhead, e.endArrowhead];
      it.closed = e.type === "line" && it.pts.length > 2 && Math.hypot(it.pts[0][0] - it.pts.at(-1)[0], it.pts[0][1] - it.pts.at(-1)[1]) < 2;
      break;
    case "freedraw":
      it.pts = (e.points || []).map(([px, py]) => [it.x + px, it.y + py]);
      break;
    case "image":
      it.img = opts.image ? opts.image(e.fileId, files[e.fileId]) : null;
      break;
    default:
      return null; // frames, embeds — not drawn
  }
  if (cd.key != null && cd.key !== "") it.key = "K:" + norm(cd.key);
  return it;
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

// remember where on its shape's outline an arrow end attaches, so it can stay glued while the shape moves
function attachInfo(arrow, target, i) {
  if (!target || target.pts) return null;
  const p = arrow.pts[i], cx = target.x + target.w / 2, cy = target.y + target.h / 2;
  const rx = target.w / 2 || 1, ry = target.h / 2 || 1;
  const nx = (p[0] - cx) / rx, ny = (p[1] - cy) / ry;
  const d = target.type === "ellipse" ? Math.hypot(nx, ny) : target.type === "diamond" ? Math.abs(nx) + Math.abs(ny) : Math.max(Math.abs(nx), Math.abs(ny));
  const q = d ? [nx / d, ny / d] : [0, 0];
  return { id: target.id, q, off: [p[0] - (cx + q[0] * rx), p[1] - (cy + q[1] * ry)] };
}
export const attachPos = (a, st) => [st.x + st.w / 2 + (a.q[0] * st.w) / 2 + a.off[0], st.y + st.h / 2 + (a.q[1] * st.h) / 2 + a.off[1]];

function hitKey(items, p) {
  let best = null, area = Infinity;
  for (const it of items) {
    if (it.pts || !it.key || it.type === "text") continue;
    if (p[0] >= it.x - 14 && p[0] <= it.x + it.w + 14 && p[1] >= it.y - 14 && p[1] <= it.y + it.h + 14 && it.w * it.h < area) { best = it; area = it.w * it.h; }
  }
  return best?.key || null;
}

/**
 * Pair up items of slide A with items of slide B.
 * Returns [{a, b}] (morph), [{a, b:null}] (exit), [{a:null, b}] (enter), [{a:null, b, spawn}] (clone).
 */
export function match(A, B) {
  const pairs = [], usedA = new Set(), usedB = new Set();
  const dist = (a, b) => Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2);
  const take = (a, b, how) => { usedA.add(a.id); usedB.add(b.id); pairs.push({ a, b, how }); };
  const group = (items) => { const g = new Map(); for (const i of items) if (i.key) (g.get(i.key) || g.set(i.key, []).get(i.key)).push(i); return g; };
  const ga = group(A.items), gb = group(B.items);
  // 1. same label / same text / same arrow endpoints — nearest first
  for (const [k, bs] of gb) {
    const as = ga.get(k); if (!as) continue;
    const cand = []; for (const a of as) for (const b of bs) cand.push([dist(a, b), a, b]);
    cand.sort((x, y) => x[0] - y[0]);
    for (const [, a, b] of cand) if (!usedA.has(a.id) && !usedB.has(b.id)) take(a, b, "key");
    for (const b of bs) if (!usedB.has(b.id)) { // extra copies clone out of the nearest original
      const src = as.slice().sort((x, y) => dist(x, b) - dist(y, b))[0];
      usedB.add(b.id); pairs.push({ a: null, b, spawn: src, how: "clone" });
    }
  }
  // 2. arrows that kept one end (e.g. "→ Snapline" becomes "→ API Gateway")
  const ua = A.items.filter((i) => i.pts && i.type !== "freedraw" && !usedA.has(i.id));
  const ub = B.items.filter((i) => i.pts && i.type !== "freedraw" && !usedB.has(i.id));
  const cand = [];
  for (const a of ua) for (const b of ub) {
    const score = (a.startKey && a.startKey === b.startKey ? 1 : 0) + (a.endKey && a.endKey === b.endKey ? 1 : 0);
    if (score) cand.push([-score * 1e6 + dist(a, b), a, b]);
  }
  cand.sort((x, y) => x[0] - y[0]);
  for (const [, a, b] of cand) if (!usedA.has(a.id) && !usedB.has(b.id)) take(a, b, "reattach");
  // 3. unlabeled shapes left exactly where they were
  for (const a of A.items) if (!usedA.has(a.id) && !a.key) for (const b of B.items)
    if (!usedB.has(b.id) && !b.key && a.type === b.type && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 12) { take(a, b, "position"); break; }
  for (const a of A.items) if (!usedA.has(a.id)) pairs.push({ a, b: null });
  for (const b of B.items) if (!usedB.has(b.id)) pairs.push({ a: null, b });
  return pairs;
}

/** For zoom transitions: the matched shape whose size changes the most (ratio > 1.8), or null. */
export function zoomAnchor(pairs) {
  let best = 1.8, anchor = null;
  for (const p of pairs) if (p.a && p.b && !p.a.pts && p.a.type !== "text") {
    const r = (p.b.w * p.b.h) / Math.max(1, p.a.w * p.a.h), ratio = Math.max(r, 1 / r);
    if (ratio > best) { best = ratio; anchor = p; }
  }
  return anchor;
}

/** Human-readable name for an item, for reports. */
export function describe(it) {
  if (!it) return "?";
  if (it.label) return `${it.type} "${it.label.text.replace(/\n/g, " ")}"`;
  if (it.key?.startsWith("K:") && !it.label) return `${it.type} "${it.key.slice(2)}"`;
  if (it.text) return `text "${it.text.text.replace(/\n/g, " ").slice(0, 40)}"`;
  if (it.pts && it.type !== "freedraw") return `${it.type} ${pretty(it.startKey)} → ${pretty(it.endKey)}`;
  return `${it.type} at ${Math.round(it.x)},${Math.round(it.y)}`;
}
const pretty = (k) => (k ? `"${k.slice(2)}"` : "(unattached)");
