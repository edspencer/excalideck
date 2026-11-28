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
import { writeFileSync } from "node:fs";
import { textWidth, TRANSITIONS, APPEARS } from "../src/scene.js";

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

const FONT = { excalifont: 5, virgil: 1, helvetica: 2, mono: 3 };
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
    this.rand = rng(o.seed ?? 1); this.font = FONT[o.font ?? "excalifont"] ?? 5;
    this.roughness = o.roughness ?? 1; this.background = o.background ?? "#ffffff";
    this.elements = []; this.frames = []; this.n = 0;
  }
  id() { return "x" + (++this.n).toString(36) + Math.floor(this.rand() * 36 ** 6).toString(36); }
  seed() { return Math.floor(this.rand() * 2 ** 31); }

  /**
   * Add a slide.
   * @param {string} title  shown in the frame name (and the presenter HUD) — not drawn; use f.title() for that
   * @param {object} [o]
   * @param {"morph"|"zoom"|"camera"|"fade"|"cut"} [o.transition]  how to arrive at this slide (default morph)
   * @param {"fade"|"pop"|"draw"|"rise"} [o.appear]  how new shapes appear (default fade)
   * @param {"slow"|"fast"} [o.speed]
   * @param {boolean} [o.stagger=true]
   * @param {[number, number]} [o.at]  canvas position; default is a grid. Put a frame far away to make a `camera` flight dramatic.
   */
  frame(title, o = {}) {
    if (o.transition && !TRANSITIONS.includes(o.transition)) throw new Error(`unknown transition "${o.transition}" (use ${TRANSITIONS.join(", ")})`);
    if (o.appear && !APPEARS.includes(o.appear)) throw new Error(`unknown appear "${o.appear}" (use ${APPEARS.join(", ")})`);
    const i = this.frames.length;
    const [x, y] = o.at ?? [(i % this.columns) * (this.w + 200), Math.floor(i / this.columns) * (this.h + 200)];
    const tags = [o.transition, o.appear, o.speed, o.stagger === false ? "nostagger" : null].filter(Boolean);
    const name = `${String(i + 1).padStart(2, "0")} ${title}${tags.length ? ` [${tags.join(" ")}]` : ""}`;
    const f = new Frame(this, this.id(), name, x, y);
    this.frames.push(f);
    return f;
  }

  toJSON() {
    const out = [];
    for (const f of this.frames) {
      out.push(...this.elements.filter((e) => e.frameId === f.id));
      out.push(this.base("frame", null, f.x, f.y, this.w, this.h, { id: f.id, name: f.name, strokeColor: "#bbb", roundness: null }));
    }
    return { type: "excalidraw", version: 2, source: "https://github.com/edspencer/excalideck", elements: out,
      appState: { viewBackgroundColor: this.background, gridSize: 20 }, files: {} };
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

  add(type, x, y, w, h, extra) {
    const el = this.deck.base(type, this.id, this.x + x, this.y + y, w, h, extra);
    this.deck.elements.push(el);
    return el;
  }
  wrap(el) { // what the user gets back: frame-relative geometry + the element
    return { el, id: el.id, x: el.x - this.x, y: el.y - this.y, w: el.width, h: el.height, frame: this,
      get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
      get right() { return this.x + this.w; }, get bottom() { return this.y + this.h; } };
  }

  /** Measure text: { w, h } in px. */
  measure(text, size = 20) {
    const lines = String(text).split("\n");
    return { w: Math.max(...lines.map((l) => textWidth(l, size, this.deck.font))), h: lines.length * size * LINE_HEIGHT };
  }

  text(str, o = {}) {
    const size = o.size ?? 20, m = this.measure(str, size), align = o.align ?? "left";
    let x = o.x ?? 64; if (align === "center") x -= m.w / 2; if (align === "right") x -= m.w;
    const el = this.add("text", x, o.y ?? 64, m.w, m.h, {
      strokeColor: o.color ?? "#1e1e1e", opacity: o.opacity ?? 100, roundness: null,
      text: str, originalText: str, fontSize: size, fontFamily: this.deck.font, textAlign: align,
      verticalAlign: "top", containerId: null, autoResize: true, lineHeight: LINE_HEIGHT,
    });
    return this.wrap(el);
  }
  /** Slide heading, top-left. Different text per slide is fine — it cross-fades. */
  title(str, o = {}) { return this.text(str, { x: 64, y: 44, size: 48, ...o }); }
  /** Small grey note along the bottom edge. */
  caption(str, o = {}) { return this.text(str, { x: 64, y: this.height - 54, size: 20, color: "#868e96", ...o }); }

  label(container, str, o = {}) {
    const size = o.size ?? 20, m = this.measure(str, size);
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
      text: str, originalText: str, fontSize: size, fontFamily: this.deck.font, textAlign: align,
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
   *                    size (font px, default 20); dashed; opacity (0-100); strokeWidth; stroke/fill (override colours); textColor
   */
  box(label, o = {}) {
    const [stroke, fill] = PALETTE[o.color ?? "blue"] ?? PALETTE.blue;
    const shape = o.shape ?? "rectangle", size = o.size ?? 20, m = this.measure(label, size);
    const k = shape === "rectangle" ? 1 : shape === "ellipse" ? 1.42 : 1.9; // ellipses/diamonds need more room
    const w = o.w ?? Math.max(shape === "rectangle" ? 160 : 150, Math.ceil((m.w * k + 48) / 10) * 10);
    const h = o.h ?? Math.max(shape === "rectangle" ? 80 : 90, Math.ceil((m.h * (shape === "rectangle" ? 1 : k) + 36) / 10) * 10);
    const x = o.x ?? (o.cx ?? 0) - w / 2, y = o.y ?? (o.cy ?? 0) - h / 2;
    const el = this.add(shape, x, y, w, h, {
      strokeColor: o.stroke ?? stroke, backgroundColor: o.fill ?? fill, strokeStyle: o.dashed ? "dashed" : "solid",
      opacity: o.opacity ?? 100, strokeWidth: o.strokeWidth ?? 2, roundness: shape === "ellipse" ? { type: 2 } : { type: 3 },
    });
    this.label(el, label, { size, color: o.textColor ?? "#1e1e1e" });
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
   *                      via: [[x,y],…] bend points (frame coords; sharp corners, or curved: true); both (arrowheads both ends); none (plain line)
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
    });
    this.deck.elements.push(el);
    A.boundElements.push({ type: "arrow", id: el.id });
    B.boundElements.push({ type: "arrow", id: el.id });
    if (o.label) this.label(el, o.label, { size: o.labelSize ?? 18, color: "#495057" });
    return { el, id: el.id };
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
