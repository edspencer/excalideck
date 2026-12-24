// excalideck builder — write a talk as code, get a normal .excalidraw file.
//
//   import { Deck } from "excalideck";
//   const deck = new Deck();
//   const f = deck.frame("The big picture", { transition: "morph", appear: "draw" });
//   f.title("The big picture");
//   const a = f.box("Web App", { x: 200, y: 400, color: "blue" });
//   const b = f.box("Orders API", { x: 600, y: 400, color: "green" });
//   f.arrow(a, b, { label: "places order" });
//   deck.save("talk.excalidraw");
//
// Every frame is a slide. Shapes with the same label on consecutive frames morph into each other.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname } from "node:path";
import { textWidth, TRANSITIONS, APPEARS, speedTag, okDelay } from "../src/scene.js";

/** Excalidraw's own palette: [stroke, fill]. Suggested meanings are just conventions. */
export const PALETTE = {
  blue:   ["#1971c2", "#a5d8ff"], // services
  green:  ["#2f9e44", "#b2f2bb"], // the thing in focus / new
  violet: ["#6741d9", "#d0bfff"], // databases, storage
  yellow: ["#f08c00", "#ffec99"], // queues, events, messaging
  orange: ["#e8590c", "#ffd8a8"], // people, actors
  red:    ["#e03131", "#ffc9c9"], // caches, problems, highlights
  cyan:   ["#0c8599", "#99e9f2"], // edge, CDN, networking
  teal:   ["#099268", "#96f2d7"], // workers, jobs
  pink:   ["#c2255c", "#fcc2d7"],
  gray:   ["#495057", "#e9ecef"], // external systems
};
const REGION_FILL = { blue: "#e7f5ff", green: "#ebfbee", violet: "#f3f0ff", yellow: "#fff9db", orange: "#fff4e6",
  red: "#fff5f5", cyan: "#e3fafc", teal: "#e6fcf5", pink: "#fff0f6", gray: "#f8f9fa" };

const FONT = { excalifont: 5, virgil: 1, helvetica: 2, mono: 3, lilita: 7 };
const delayOf = (o) => { if (o.delay != null && !okDelay(o.delay)) throw new Error(`delay ${JSON.stringify(o.delay)}: use milliseconds, 0 or more`); return o.delay; };
const fontId = (f, fallback) => { if (f == null) return fallback; const id = FONT[f]; if (!id) throw new Error(`unknown font "${f}" (use ${Object.keys(FONT).join(", ")})`); return id; };
const LINE_HEIGHT = 1.25;

// small deterministic RNG so the same script always produces the same file
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

export class Deck {
  /**
   * @param {object} [o]
   * @param {number} [o.width=1600]  frame width
   * @param {number} [o.height=900]  frame height
   * @param {number} [o.columns=4]   frames per row when auto-placing on the canvas
   * @param {number} [o.seed=1]      change to get different hand-drawn wobble
   * @param {string} [o.font="excalifont"]  excalifont | virgil | helvetica | mono
   * @param {number} [o.roughness=1] 0 = clean lines, 1 = sketchy (default), 2 = very sketchy
   * @param {string} [o.background="#ffffff"]
   */
  constructor(o = {}) {
    this.w = o.width ?? 1600; this.h = o.height ?? 900; this.columns = o.columns ?? 4;
    this.rand = rng(o.seed ?? 1); this.font = fontId(o.font ?? "excalifont");
    this.roughness = o.roughness ?? 1; this.background = o.background ?? "#ffffff";
    this.elements = []; this.frames = []; this.n = 0; this.files = {};
  }
  id() { return "x" + (++this.n).toString(36) + Math.floor(this.rand() * 36 ** 6).toString(36); }
  seed() { return Math.floor(this.rand() * 2 ** 31); }

  /**
   * Add a slide.
   * @param {string} title  shown in the frame name (and the presenter HUD) — not drawn; use f.title() for that
   * @param {object} [o]
   * @param {"morph"|"zoom"|"camera"|"fade"|"cut"} [o.transition]  how to arrive at this slide (default morph)
   * @param {"fade"|"pop"|"draw"|"rise"} [o.appear]  how new shapes appear (default fade)
   * @param {"slow"|"normal"|"fast"|number} [o.speed]  how long the transition takes: slow ×1.6, fast ×0.6, normal ×1,
   *        or a number that multiplies the duration (0.8 is a little quicker). A number is written `[speed=0.8]`.
   * @param {boolean} [o.stagger=true]
   * @param {[number, number]} [o.at]  canvas position; default is a grid. Put a frame far away to make a `camera` flight dramatic.
   * @param {boolean} [o.drift]  slow camera drift while this slide is on screen
   * @param {[number, number, number, number]} [o.view]  show only this part of the slide, [x, y, w, h] in frame
   *        coordinates: everything is scaled up so it fills the frame. Shapes keep their labels, so going from a
   *        slide without a view to one with a view (or between two views) is a camera move.
   * @param {number} [o.depth=0]  how far this slide is indented in the deck overview: a slide's parent is the nearest
   *        slide above it with a smaller depth (say 0 for an agenda, 1 for a section divider, 2 for its slides)
   * @param {string} [o.series]  links consecutive slides with the same id into one series in the overview, such as
   *        the steps that build up one picture
   */
  frame(title, o = {}) {
    if (o.transition && !TRANSITIONS.includes(o.transition)) throw new Error(`unknown transition "${o.transition}" (use ${TRANSITIONS.join(", ")})`);
    if (o.appear && !APPEARS.includes(o.appear)) throw new Error(`unknown appear "${o.appear}" (use ${APPEARS.join(", ")})`);
    const speed = speedTag(o.speed);
    if (o.depth != null && !(Number.isInteger(o.depth) && o.depth >= 0)) throw new Error(`depth must be a whole number, 0 or more, not ${o.depth}`);
    if (o.series != null && !(typeof o.series === "string" && o.series)) throw new Error(`series must be a non-empty string, not ${JSON.stringify(o.series)}`);
    const i = this.frames.length;
    const [x, y] = o.at ?? [(i % this.columns) * (this.w + 200), Math.floor(i / this.columns) * (this.h + 200)];
    const tags = [o.transition, o.appear, speed,o.stagger === false ? "nostagger" : null, o.drift ? "drift" : null].filter(Boolean);
    const name = `${String(i + 1).padStart(2, "0")} ${title}${tags.length ? ` [${tags.join(" ")}]` : ""}`;
    const f = new Frame(this, this.id(), name, x, y);
    if (o.view) f.view = fitView(o.view, this.w, this.h);
    if (o.depth) f.depth = o.depth;
    if (o.series) f.series = o.series;
    this.frames.push(f);
    return f;
  }

  toJSON() {
    const out = [];
    for (const f of this.frames) {
      const els = this.elements.filter((e) => e.frameId === f.id).map((e) => (f.view ? applyView(e, f) : e));
      out.push(...els);
      const cd = { ...(f.view ? { view: f.view } : {}), ...(f.depth ? { depth: f.depth } : {}), ...(f.series ? { series: f.series } : {}) };
      out.push(this.base("frame", null, f.x, f.y, this.w, this.h, { id: f.id, name: f.name, strokeColor: "#bbb", roundness: null,
        ...(Object.keys(cd).length ? { customData: { excalideck: cd } } : {}) }));
    }
    return { type: "excalidraw", version: 2, source: "https://github.com/edspencer/excalideck", elements: out,
      appState: { viewBackgroundColor: this.background, gridSize: 20 }, files: this.files };
  }
  /**
   * A board of topic cards, for a talk's opening agenda and for coming back to between sections: cards start grey
   * and turn to colour once covered, and focus()/zoom() move the camera onto one card. See Board below.
   */
  board(o = {}) { return new Board(this, o); }

  /** Embed an image file (path, URL or data: URL) once; returns its fileId. */
  file(src) {
    let dataURL, mimeType;
    if (String(src).startsWith("data:")) { dataURL = String(src); mimeType = dataURL.slice(5, dataURL.indexOf(";")); }
    else {
      const ext = extname(String(src instanceof URL ? src.pathname : src)).toLowerCase();
      mimeType = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" }[ext];
      if (!mimeType) throw new Error(`image ${src}: use a .png, .jpg, .gif, .webp or .svg file`);
      dataURL = `data:${mimeType};base64,${readFileSync(src).toString("base64")}`;
    }
    const id = createHash("sha1").update(dataURL).digest("hex").slice(0, 20);
    this.files[id] ??= { id, mimeType, dataURL, created: 1, lastRetrieved: 1 };
    return id;
  }

  /** Write the .excalidraw file. Returns the path. */
  save(path) { writeFileSync(path, JSON.stringify(this.toJSON(), null, 1)); return path; }

  base(type, frameId, x, y, w, h, extra = {}) {
    return {
      id: extra.id ?? this.id(), type, x, y, width: w, height: h, angle: 0,
      strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2,
      strokeStyle: "solid", roughness: this.roughness, opacity: 100, groupIds: [], frameId,
      roundness: null, seed: this.seed(), version: 1, versionNonce: this.seed(), isDeleted: false,
      boundElements: [], updated: 1, link: null, locked: false, ...extra,
    };
  }
}

class Frame {
  constructor(deck, id, name, x, y) { Object.assign(this, { deck, id, name, x, y }); this.width = deck.w; this.height = deck.h; }

  add(type, x, y, w, h, extra, o = {}) {
    const el = this.deck.base(type, this.id, this.x + x, this.y + y, w, h, extra);
    const cd = { ...(o.key != null ? { key: String(o.key) } : {}), ...(o.order ? { order: o.order } : {}),
      ...(delayOf(o) != null ? { delay: o.delay } : {}), ...(extra?.customData?.excalideck || {}) };
    if (Object.keys(cd).length) el.customData = { excalideck: cd };
    this.deck.elements.push(el);
    return el;
  }
  wrap(el) { // what the user gets back: frame-relative geometry + the element
    return { el, id: el.id, x: el.x - this.x, y: el.y - this.y, w: el.width, h: el.height, frame: this,
      get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
      get right() { return this.x + this.w; }, get bottom() { return this.y + this.h; } };
  }

  /** Measure text: { w, h } in px. */
  measure(text, size = 20, font) {
    const lines = String(text).split("\n"), fam = fontId(font, this.deck.font);
    return { w: Math.max(...lines.map((l) => textWidth(l, size, fam))), h: lines.length * size * LINE_HEIGHT };
  }

  text(str, o = {}) {
    const size = o.size ?? 20, m = this.measure(str, size, o.font), align = o.align ?? "left";
    let x = o.x ?? 64; if (align === "center") x -= m.w / 2; if (align === "right") x -= m.w;
    const el = this.add("text", x, o.y ?? 64, m.w, m.h, {
      strokeColor: o.color ?? "#1e1e1e", opacity: o.opacity ?? 100, roundness: null,
      text: str, originalText: str, fontSize: size, fontFamily: fontId(o.font, this.deck.font), textAlign: align,
      verticalAlign: "top", containerId: null, autoResize: true, lineHeight: LINE_HEIGHT,
    }, o);
    return this.wrap(el);
  }
  /** Slide heading, top-left. Different text per slide is fine — it cross-fades. */
  title(str, o = {}) { return this.text(str, { x: 64, y: 44, size: 48, ...o }); }
  /** Small grey note along the bottom edge. */
  caption(str, o = {}) { return this.text(str, { x: 64, y: this.height - 54, size: 20, color: "#868e96", ...o }); }

  label(container, str, o = {}) {
    const size = o.size ?? 20, m = this.measure(str, size, o.font);
    const align = o.align ?? "center", valign = o.valign ?? "middle";
    let tx, ty;
    if (container.type === "arrow") {
      const p = container.points, mid = p.length % 2 ? p[(p.length - 1) / 2] : [(p[p.length / 2 - 1][0] + p[p.length / 2][0]) / 2, (p[p.length / 2 - 1][1] + p[p.length / 2][1]) / 2];
      tx = container.x + mid[0] - m.w / 2; ty = container.y + mid[1] - m.h / 2;
    } else {
      tx = align === "left" ? container.x + 5 : container.x + (container.width - m.w) / 2;
      ty = valign === "top" ? container.y + 5 : container.y + (container.height - m.h) / 2;
    }
    const t = this.deck.base("text", this.id, tx, ty, m.w, m.h, {
      strokeColor: o.color ?? "#1e1e1e", opacity: container.opacity, roundness: null,
      text: str, originalText: str, fontSize: size, fontFamily: fontId(o.font, this.deck.font), textAlign: align,
      verticalAlign: valign, containerId: container.id, autoResize: true, lineHeight: LINE_HEIGHT,
    });
    this.deck.elements.push(t);
    container.boundElements.push({ type: "text", id: t.id });
    return t;
  }

  /**
   * A labelled shape. Omit w/h to size it to the label. Use "\n" to break lines (keep labels to ~4 words).
   * @param {string} label
   * @param {object} o  x, y (top-left) or cx, cy (centre); w, h; color (PALETTE key); shape rectangle|ellipse|diamond;
   *                    size (font px, default 20); dashed; opacity (0-100); strokeWidth; stroke/fill (override colours); textColor;
   *                    round: false for square corners; roughness (0 clean … 2 sketchy). "" for no label (then give it a key)
   */
  box(label, o = {}) {
    const [stroke, fill] = PALETTE[o.color ?? "blue"] ?? PALETTE.blue;
    const shape = o.shape ?? "rectangle", size = o.size ?? 20, m = this.measure(label, size, o.font);
    const k = shape === "rectangle" ? 1 : shape === "ellipse" ? 1.42 : 1.9; // ellipses/diamonds need more room
    const w = o.w ?? Math.max(shape === "rectangle" ? 160 : 150, Math.ceil((m.w * k + 48) / 10) * 10);
    const h = o.h ?? Math.max(shape === "rectangle" ? 80 : 90, Math.ceil((m.h * (shape === "rectangle" ? 1 : k) + 36) / 10) * 10);
    const x = o.x ?? (o.cx ?? 0) - w / 2, y = o.y ?? (o.cy ?? 0) - h / 2;
    const el = this.add(shape, x, y, w, h, {
      strokeColor: o.stroke ?? stroke, backgroundColor: o.fill ?? fill, strokeStyle: o.dashed ? "dashed" : "solid",
      opacity: o.opacity ?? 100, strokeWidth: o.strokeWidth ?? 2,
      roundness: shape === "ellipse" ? { type: 2 } : o.round === false ? null : { type: 3 },
      ...(o.roughness != null ? { roughness: o.roughness } : {}),
    }, o);
    if (label !== "") this.label(el, label, { size, color: o.textColor ?? "#1e1e1e", font: o.font });
    return this.wrap(el);
  }

  /**
   * A dashed grouping box with its label in the top-left corner (a service boundary, a VPC, a team…).
   * Give x/y/w/h, or `around: [boxes]` (+ `pad`) to fit it to its contents.
   * A region whose label matches a box on the previous slide grows out of that box — that's the drill-down.
   */
  region(label, o = {}) {
    let { x, y, w, h } = o;
    if (o.around?.length) {
      const pad = o.pad ?? 40, top = o.top ?? 50;
      x = Math.min(...o.around.map((b) => b.x)) - pad; y = Math.min(...o.around.map((b) => b.y)) - top;
      w = Math.max(...o.around.map((b) => b.right)) + pad - x; h = Math.max(...o.around.map((b) => b.bottom)) + pad - y;
    }
    const c = o.color ?? "blue", [stroke] = PALETTE[c] ?? PALETTE.blue;
    const el = this.add("rectangle", x, y, w, h, {
      strokeColor: stroke, backgroundColor: o.fill ?? REGION_FILL[c] ?? "transparent", strokeStyle: o.solid ? "solid" : "dashed",
      opacity: o.opacity ?? 100, roundness: { type: 3 },
    });
    // a region goes just behind the first shape it contains (so nested regions stack correctly)
    const els = this.deck.elements; els.splice(els.indexOf(el), 1);
    const inside = (e) => e.frameId === this.id && e.type !== "text" && e.x >= el.x && e.y >= el.y &&
      e.x + e.width <= el.x + el.width && e.y + e.height <= el.y + el.height;
    const first = els.findIndex(inside);
    els.splice(first < 0 ? els.length : first, 0, el);
    this.label(el, label, { size: o.size ?? 24, color: stroke, align: "left", valign: "top" });
    return this.wrap(el);
  }

  /** Small numbered circle, e.g. to number the steps of a flow. */
  badge(text, o = {}) {
    return this.box(String(text), { shape: "ellipse", w: 46, h: 46, size: 22, color: "red", ...o });
  }

  /**
   * Arrow from one shape to another, bound at both ends (it stays attached when shapes move).
   * @param {object} from  a value returned by box()/region()
   * @param {object} to
   * @param {object} [o]  label; dashed; color (stroke colour, e.g. "#e03131"); strokeWidth; opacity;
   *                      via: [[x,y],…] bend points (frame coords; sharp corners, or curved: true); both (arrowheads both ends); none (plain line);
   *                      delay (ms; it still waits for both shapes)
   */
  arrow(from, to, o = {}) {
    const gap = 8, via = (o.via ?? []).map(([vx, vy]) => [this.x + vx, this.y + vy]);
    const A = from.el, B = to.el;
    const ca = [A.x + A.width / 2, A.y + A.height / 2], cb = [B.x + B.width / 2, B.y + B.height / 2];
    let p0 = edgePoint(A, via[0] ?? cb), p1 = edgePoint(B, via.at(-1) ?? ca);
    const nudge = (p, q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [p[0] + ((q[0] - p[0]) / d) * gap, p[1] + ((q[1] - p[1]) / d) * gap]; };
    p0 = nudge(p0, via[0] ?? p1); p1 = nudge(p1, via.at(-1) ?? p0);
    const pts = [p0, ...via, p1], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const el = this.deck.base("arrow", this.id, p0[0], p0[1], Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), {
      strokeColor: o.color ?? "#1e1e1e", strokeStyle: o.dashed ? "dashed" : "solid", strokeWidth: o.strokeWidth ?? 2,
      opacity: o.opacity ?? 100, roundness: via.length && !o.curved ? null : { type: 2 }, // bends are sharp unless curved: true
      points: pts.map((p) => [p[0] - p0[0], p[1] - p0[1]]), lastCommittedPoint: null,
      startBinding: { elementId: A.id, focus: 0, gap }, endBinding: { elementId: B.id, focus: 0, gap },
      startArrowhead: o.both ? "arrow" : null, endArrowhead: o.none ? null : "arrow", elbowed: false,
      ...(delayOf(o) != null ? { customData: { excalideck: { delay: o.delay } } } : {}),
    });
    this.deck.elements.push(el);
    A.boundElements.push({ type: "arrow", id: el.id });
    B.boundElements.push({ type: "arrow", id: el.id });
    if (o.label) this.label(el, o.label, { size: o.labelSize ?? 18, color: "#495057" });
    return { el, id: el.id };
  }

  /**
   * Fill the whole slide with a colour, behind everything else on it, optionally with a fine grid.
   * It's matched across slides by its key ("background"), so it recolours smoothly and moves with a `view`.
   * @param {string} color
   * @param {object} [o]  grid (cell size in px, e.g. 80); gridColor; key
   */
  background(color, o = {}) {
    const extra = { strokeColor: color, backgroundColor: color, roughness: 0, strokeWidth: 1, locked: true };
    if (o.grid) extra.customData = { excalideck: { grid: o.grid, ...(o.gridColor ? { gridColor: o.gridColor } : {}) } };
    const el = this.add("rectangle", 0, 0, this.width, this.height, extra, { key: o.key ?? "background" });
    const els = this.deck.elements; els.splice(els.indexOf(el), 1);
    const first = els.findIndex((e) => e.frameId === this.id);
    els.splice(first < 0 ? els.length : first, 0, el);
    return this.wrap(el);
  }

  /**
   * A picture: a path (relative to the current directory, or a file URL), or a data: URL.
   * Give it a `key` so it morphs to the same picture on the next slide; `saturation: 0` shows it in greyscale.
   * @param {string|URL} src
   * @param {object} o  x, y, w, h; key; saturation (0-1); opacity
   */
  image(src, o = {}) {
    const extra = { fileId: this.deck.file(src), status: "saved", scale: [1, 1], crop: null, opacity: o.opacity ?? 100,
      strokeColor: "transparent" };
    if (o.saturation != null) extra.customData = { excalideck: { saturation: o.saturation } };
    return this.wrap(this.add("image", o.x ?? 0, o.y ?? 0, o.w ?? 480, o.h ?? 270, extra, o));
  }

  /** Lay out boxes in a row: row(["A", "B"], { x, y, gap, ...boxOptions }) → boxes */
  row(labels, o = {}) {
    const out = []; let x = o.x ?? 0;
    for (const l of labels) { const b = this.box(l, { ...o, x, y: o.y ?? 0 }); out.push(b); x += b.w + (o.gap ?? 60); }
    return out;
  }
  /** Lay out boxes in a column: column(["A", "B"], { x, y, gap, ...boxOptions }) → boxes */
  column(labels, o = {}) {
    const out = []; let y = o.y ?? 0;
    for (const l of labels) { const b = this.box(l, { ...o, x: o.x ?? 0, y }); out.push(b); y += b.h + (o.gap ?? 40); }
    return out;
  }
}

function edgePoint(el, toward) {
  const cx = el.x + el.width / 2, cy = el.y + el.height / 2, dx = toward[0] - cx, dy = toward[1] - cy;
  if (el.type === "ellipse") {
    const a = el.width / 2, b = el.height / 2, t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b) || 1);
    return [cx + dx * t, cy + dy * t];
  }
  if (el.type === "diamond") {
    const t = 1 / ((Math.abs(dx) / (el.width / 2) + Math.abs(dy) / (el.height / 2)) || 1);
    return [cx + dx * t, cy + dy * t];
  }
  const t = Math.min(el.width / 2 / Math.abs(dx || 1e-9), el.height / 2 / Math.abs(dy || 1e-9));
  return [cx + dx * t, cy + dy * t];
}

// ── views: a camera inside one slide ─────────────────────────────────────────
// Force the view to the frame's aspect ratio (growing it around its centre) and keep it inside the frame.
function fitView([x, y, w, h], W, H) {
  const cx = x + w / 2, cy = y + h / 2;
  if (w / h > W / H) h = (w * H) / W; else w = (h * W) / H;
  if (w > W) { w = W; h = H; }
  x = Math.min(Math.max(cx - w / 2, 0), W - w); y = Math.min(Math.max(cy - h / 2, 0), H - h);
  return [x, y, w, h].map((v) => Math.round(v * 100) / 100);
}
function applyView(e, f) {
  const [vx, vy, vw] = f.view, s = f.width / vw;
  const X = (v) => f.x + (v - f.x - vx) * s, Y = (v) => f.y + (v - f.y - vy) * s;
  const out = { ...e, x: X(e.x), y: Y(e.y), width: e.width * s, height: e.height * s, strokeWidth: e.strokeWidth * s };
  if (e.fontSize) out.fontSize = e.fontSize * s;
  if (e.points) out.points = e.points.map(([px, py]) => [px * s, py * s]);
  for (const b of ["startBinding", "endBinding"]) if (e[b]) out[b] = { ...e[b], gap: e[b].gap * s };
  const g = e.customData?.excalideck?.grid;
  if (g) out.customData = { excalideck: { ...e.customData.excalideck, grid: g * s } };
  return out;
}

// ── Board: the topic-card overview ───────────────────────────────────────────
const CARD_COLORS = ["blue", "orange", "violet", "green", "red", "cyan", "pink", "yellow", "teal"];

/**
 * A board of topic cards, the classic "here's what we'll cover" opener. Every call adds one slide:
 *
 *   const board = deck.board({ title: "The Big Picture", subtitle: "Five ideas", topics: [
 *     { title: "Where We Are" }, { title: "What's Driving It", color: "orange" }, { title: "Risks", image: "risks.jpg" } ] });
 *   board.tour();          // overview → each card in turn → overview
 *   // or by hand: board.overview(); board.focus(0); board.zoom(0); …your section's slides…; board.overview();
 *
 * Cards are grey until they've been covered (focused or zoomed), then stay in colour. Consecutive board slides share
 * every shape, so moving between them is a smooth camera move with cards colouring in.
 */
class Board {
  constructor(deck, o) {
    this.deck = deck;
    const bg = o.background === undefined ? "#2fa58a" : o.background;
    const none = !bg || bg === "none" || bg === "transparent";
    const light = isLight(none ? deck.background : bg);
    this.topics = (o.topics || []).map((t, i) => (typeof t === "string" ? { title: t } : { ...t }))
      .map((t, i) => ({ ...t, title: t.title ?? "", color: t.color ?? CARD_COLORS[i % CARD_COLORS.length] }));
    for (const [i, t] of this.topics.entries()) if (!t.title && !t.image) throw new Error(`board: topic ${i + 1} needs a title, an image, or both`);
    this.o = { grid: none ? 0 : 80, keepColor: true, drift: true, grey: "#5c676b",
      textColor: light ? "#1e1e1e" : "#f4f6f2", outline: light ? "#1e1e1e" : "#ffffff",
      cards: this.topics.some((t) => t.image) ? "clean" : "sketch", ...o, background: none ? null : bg };
    if (!["clean", "sketch"].includes(this.o.cards)) throw new Error(`board: cards is "clean" or "sketch", not "${this.o.cards}"`);
    if (!this.topics.length) throw new Error("board: give it some topics, e.g. topics: [\"Where we are\", \"What's next\"]");
    if (this.topics.length > 9) throw new Error("board: 9 topics at most (it gets hard to read beyond that)");
    this.visited = new Set();
    this.rects = this.layout();
  }

  layout() {
    const { w: W, h: H } = this.deck, n = this.topics.length;
    const perRow = n <= 3 ? n : n === 4 ? 2 : Math.ceil(n / 2), rows = Math.ceil(n / perRow);
    const gap = 16, areaW = W * 0.84, areaTop = H * (this.o.title ? 0.35 : 0.16), areaH = H * (this.o.title ? 0.58 : 0.74);
    const cw = Math.min((areaW - gap * (perRow - 1)) / perRow, ((areaH - gap * (rows - 1)) / rows) * 16 / 9), ch = (cw * 9) / 16;
    const top = areaTop + (areaH - (rows * ch + (rows - 1) * gap)) / 2, out = [];
    for (let r = 0; r < rows; r++) {
      const count = Math.min(perRow, n - r * perRow), rowW = count * cw + (count - 1) * gap;
      for (let c = 0; c < count; c++) out.push({ x: (W - rowW) / 2 + c * (cw + gap), y: top + r * (ch + gap), w: cw, h: ch });
    }
    return out.map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }));
  }

  /** The whole board. o: name, transition, appear, speed, drift, depth, series */
  overview(o = {}) { return this.slide(o.name ?? this.o.title ?? "Overview", null, null, o); }

  /** Move the camera towards card i (0-based) and colour it in. `mark: false`: in colour on this slide only. */
  focus(i, o = {}) {
    const r = this.card(i), { w: W, h: H } = this.deck;
    const s = Math.max(1.2, Math.min(2.2, (W * 0.44) / r.w));
    const cx = (r.x + r.w / 2) * 0.8 + (W / 2) * 0.2, cy = (r.y + r.h / 2) * 0.8 + (H / 2) * 0.2;
    return this.slide(o.name ?? this.topicName(i), i, [cx - W / s / 2, cy - H / s / 2, W / s, H / s], o);
  }

  /** Fill the screen with card i: a section title, or a jumping-off point into that section's slides. */
  zoom(i, o = {}) {
    const r = this.card(i);
    return this.slide(o.name ?? this.topicName(i), i, [r.x, r.y, r.w, r.h], o);
  }

  /**
   * overview → focus on each card in turn → overview. Returns the frames.
   * `mark: false` makes it a preview: each card is in colour only while the camera is on it, and none count as covered.
   * `zoom: true` fills the screen with each card instead of focusing on it. The slide options (transition, appear,
   * speed, drift, mark, depth, series) apply to every slide; `name` and `at` only to the first. `series` links them
   * as one series in the deck overview.
   */
  tour(o = {}) {
    const { name, at, zoom, ...each } = o;
    const out = [this.overview(o)];
    this.topics.forEach((_, i) => out.push(zoom ? this.zoom(i, each) : this.focus(i, each)));
    out.push(this.overview(each));
    return out;
  }

  topicName(i) { return (this.topics[i].title || this.topics[i].name || `Topic ${i + 1}`).replace(/\n/g, " "); }

  card(i) { if (!this.rects[i]) throw new Error(`board: no card ${i} (cards are numbered from 0)`); return this.rects[i]; }

  slide(name, current, view, o) {
    const deck = this.deck, prev = deck.frames.at(-1), first = !prev;
    if (current != null && o.mark !== false) this.visited.add(current);
    const fromBoard = prev && prev.board === this;
    const f = deck.frame(name, {
      transition: o.transition ?? (first || fromBoard ? undefined : "fade"),
      appear: o.appear ?? (first ? "rise" : undefined),
      speed: o.speed ?? (fromBoard ? "slow" : undefined),
      drift: o.drift ?? this.o.drift, view: view ?? undefined, at: o.at, depth: o.depth, series: o.series,
    });
    f.board = this;
    this.paint(f, current, !view);
    return f;
  }

  paint(f, current, whole) {
    const o = this.o, { w: W, h: H } = this.deck;
    if (o.background) f.background(o.background, { grid: o.grid });
    if (o.title) {
      let size = o.titleSize ?? 96; while (size > 40 && f.measure(o.title, size, o.font).w > W - 120) size -= 4;
      const t = f.text(o.title, { x: W / 2, y: H * 0.07, size, align: "center", color: o.textColor, order: -2, font: o.font });
      if (o.subtitle) f.text(o.subtitle, { x: W / 2, y: t.bottom + 8, size: o.subtitleSize ?? 40, align: "center", color: o.textColor, opacity: 85, order: -1 });
    }
    const clean = o.cards === "clean";
    this.topics.forEach((t, i) => {
      const r = this.rects[i], lit = i === current || (o.keepColor && this.visited.has(i)), cur = i === current;
      const strong = PALETTE[t.color]?.[0] ?? t.color, order = i + 1;
      if (t.image) f.image(t.image, { ...r, key: `board card ${i + 1} image`, saturation: lit ? 1 : 0, order });
      // the label, sized to fit the card
      let size = Math.round(r.w / 10.5); const lines = t.title.split("\n");
      while (size > 18 && (Math.max(...lines.map((l) => f.measure(l, size, o.font).w)) > r.w - 56 || lines.length * size * 1.25 > r.h - 70)) size -= 2;
      // on a photo, a soft dark band behind the words keeps them readable on busy pictures
      if (t.image && t.title) {
        const bh = Math.min(r.h, lines.length * size * 1.25 + size * 1.4);
        f.box("", { x: r.x, y: r.y + (r.h - bh) / 2, w: r.w, h: bh, fill: lit ? "#00000040" : "#00000059", stroke: "transparent",
          roughness: 0, round: false, key: `board card ${i + 1} band`, order });
      }
      f.box(t.title, { ...r, size, roughness: clean ? 0 : 1, round: !clean, order, key: `board card ${i + 1}`, font: o.font,
        fill: t.image ? (lit ? "#0000001a" : "#00000033") : lit ? strong : o.grey,
        stroke: withAlpha(o.outline, cur ? 1 : lit ? 0.85 : 0.55), strokeWidth: cur ? 4 : 2,
        textColor: lit ? "#ffffff" : "#ffffffc7" });
      f.text(String(i + 1), { x: r.x + 14, y: r.y + 6, size: Math.round(r.w / 12), color: lit ? "#ffffff" : "#ffffffbf", key: `board card ${i + 1} number`, order });
    });
    if (o.corner && whole) f.text(o.corner, { x: 48, y: H - 40 - f.measure(o.corner, 24).h, size: 24, color: o.textColor, opacity: 90, order: 99 });
  }
}

function hexRGB(c) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(c || ""));
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
}
/** Is this a light colour (so text and outlines on it should be dark)? Non-hex colours count as light. */
function isLight(c) { const v = hexRGB(c); return !v || (0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2]) / 255 > 0.6; }
/** "#ffffff", 0.5 → "#ffffff80" (hex colours only; others are returned as they are) */
function withAlpha(c, a) { const v = hexRGB(c); return !v || a >= 1 ? c : "#" + v.map((x) => x.toString(16).padStart(2, "0")).join("") + Math.round(a * 255).toString(16).padStart(2, "0"); }
