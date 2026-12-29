// Lint an excalideck file: layout problems on each slide, and what each transition will do.
// Pure Node — no browser needed. Used by `excalideck check`.
import { loadScene, match, zoomAnchor, describe, textWidth, outline } from "./scene.js";
import { formatSince } from "./check-diff.js";

const isShape = (it) => ["rectangle", "ellipse", "diamond"].includes(it.type);
const rect = (it) => ({ x: it.x, y: it.y, w: it.w, h: it.h });
const contains = (o, i, slack = 2) => i.x >= o.x - slack && i.y >= o.y - slack && i.x + i.w <= o.x + o.w + slack && i.y + i.h <= o.y + o.h + slack;
const intersects = (a, b, m = 0) => a.x < b.x + b.w - m && b.x < a.x + a.w - m && a.y < b.y + b.h - m && b.y < a.y + a.h - m;

function segHitsRect(p, q, r) { // does segment pq pass through rect r (shrunk slightly)?
  const s = 6, x0 = r.x + s, y0 = r.y + s, x1 = r.x + r.w - s, y1 = r.y + r.h - s;
  if (x1 <= x0 || y1 <= y0) return false;
  let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [pp, qq] of [[-dx, p[0] - x0], [dx, x1 - p[0]], [-dy, p[1] - y0], [dy, y1 - p[1]]]) {
    if (pp === 0) { if (qq < 0) return false; continue; }
    const t = qq / pp;
    if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t1 - t0 > 0.02;
}

/**
 * `about`, for a deck folder, says where each slide comes from (cli/deck-source.mjs): { key, file, step }, or
 * { key, made: true } for an agenda slide excalideck draws itself. Nobody can fix one of those, so it isn't linted.
 * @returns {{ slides: object[], transitions: object[], errors: number, warnings: number }}
 */
export function check(data, { about = null } = {}) {
  const scene = loadScene(data), seen = new Map();
  /** A slide's name for comparing two reports: the file and step it's from, or its title, and which of those it is. */
  const keyOf = (s, i) => { const k = about?.[i].key ?? s.title, n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return n > 1 ? `${k} #${n}` : k; };
  const report = { slides: [], transitions: [], errors: 0, warnings: 0 };
  const push = (list, level, msg) => { list.push({ level, msg }); if (level === "error") report.errors++; if (level === "warn") report.warnings++; };

  const { split } = outline(scene.slides);
  scene.slides.forEach((s, si) => {
    const issues = [], from = about?.[si];
    const head = { index: si + 1, key: keyOf(s, si), name: s.name, title: s.title, ...(from?.file ? { file: from.file, step: from.step } : {}),
      mode: s.mode || "morph", appear: s.appear || "fade", speed: s.speed, items: s.items.length };
    if (from?.made) { report.slides.push({ ...head, agenda: true, boxes: 0, issues }); return; }
    const shapes = s.items.filter(isShape);
    // a "region" is a shape that contains other shapes; arrows may cross region borders freely
    const regions = new Set(shapes.filter((a) => shapes.some((b) => b !== a && contains(rect(a), rect(b)))));
    const leaves = shapes.filter((x) => !regions.has(x));
    const marker = (it) => it.w <= 60 && it.h <= 60; // numbered badges etc. may sit on lines and edges on purpose

    for (const t of s.unknownTags) {
      if (t.startsWith("speed=")) push(issues, "warn", `[${t}] in frame name "${s.name}": speed takes a positive number, like [speed=0.8]`);
      else push(issues, "warn", `unknown tag [${t}] in frame name "${s.name}"`);
    }

    if (s.badMeta && "depth" in s.badMeta) push(issues, "warn", `customData.excalideck.depth is ${JSON.stringify(s.badMeta.depth)} on "${s.name}": use a whole number, 0 or more`);
    if (s.badMeta && "series" in s.badMeta) push(issues, "warn", `customData.excalideck.series is ${JSON.stringify(s.badMeta.series)} on "${s.name}": use a non-empty string`);
    for (const id of split) if (s.series === id && scene.slides[si - 1]?.series !== id && scene.slides.findIndex((x) => x.series === id) !== si) {
      push(issues, "warn", `series "${id}" starts again here: a series is one run of consecutive slides, so this is a second one`);
    }

    for (const it of s.items) {
      if ("badDelay" in it) push(issues, "warn", `${describe(it)}: customData.excalideck.delay is ${JSON.stringify(it.badDelay)}, so it's ignored: use milliseconds, 0 or more`);
      // inside the frame?
      const r = it.pts ? bboxPts(it.pts) : rect(it);
      // (not on a slide that's a zoomed-in view: a view, or a generated agenda slide drawn through the camera)
      if (!s.view && !s.zoomed && (r.x < -2 || r.y < -2 || r.x + r.w > s.w + 2 || r.y + r.h > s.h + 2)) push(issues, "warn", `${describe(it)} sticks out of the frame`);
      // labels that don't fit
      if (it.label && isShape(it)) {
        const lines = it.label.text.split("\n"), fs = it.label.fs;
        const tw = Math.max(...lines.map((l) => textWidth(l, fs, it.label.fam))), th = lines.length * fs * it.label.lh;
        // do the corners of the text block (plus padding) fall inside the shape?
        const a = it.w / 2, b = it.h / 2, hx = tw / 2 + 5, hy = th / 2 + 4;
        const fill = it.type === "ellipse" ? (hx * hx) / (a * a) + (hy * hy) / (b * b) : it.type === "diamond" ? hx / a + hy / b : Math.max(hx / a, hy / b);
        if (!regions.has(it) && fill > 1.02) push(issues, "error", `label of ${describe(it)} doesn't fit (text ~${Math.ceil(tw)}×${Math.ceil(th)} in a ${Math.round(it.w)}×${Math.round(it.h)} ${it.type}); widen it or add a line break`);
        const words = it.label.text.split(/\s+/).filter(Boolean).length;
        if (words > 4 && !regions.has(it)) push(issues, "info", `${describe(it)} has ${words} words; 4 or fewer reads best`);
        if (fs < 16) push(issues, "warn", `${describe(it)} uses ${fs}px text — hard to read on a projector`);
      }
      if (it.text && it.text.fs < 16) push(issues, "info", `${describe(it)} is ${it.text.fs}px`);
    }
    // overlapping boxes (containment is fine — that's a region)
    for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
      const a = leaves[i], b = leaves[j];
      if (!marker(a) && !marker(b) && intersects(rect(a), rect(b), 2) && a.op > 0.3 && b.op > 0.3) push(issues, "error", `${describe(a)} overlaps ${describe(b)}`);
    }
    for (const a of shapes) for (const b of shapes) {
      if (regions.has(a) && a !== b && !marker(b) && intersects(rect(a), rect(b), 2) && !contains(rect(a), rect(b)) && !contains(rect(b), rect(a)))
        push(issues, "warn", `${describe(b)} straddles the edge of ${describe(a)}`);
    }
    // arrows: attached? cutting through boxes?
    for (const ar of s.items.filter((i) => i.type === "arrow")) {
      if (!ar.startAttach || !ar.endAttach) push(issues, "warn", `${describe(ar)} isn't attached at ${!ar.startAttach && !ar.endAttach ? "either end" : !ar.startAttach ? "its start" : "its end"} — it won't follow shapes when they move`);
      for (const b of leaves) {
        if (b.id === ar.startId || b.id === ar.endId || b.op < 0.3 || marker(b)) continue;
        for (let k = 0; k < ar.pts.length - 1; k++) if (segHitsRect(ar.pts[k], ar.pts[k + 1], rect(b))) {
          push(issues, "warn", `${describe(ar)} passes through ${describe(b)} — move a box or add a bend (via)`); break;
        }
      }
    }
    // duplicate labels are fine (clones), but worth knowing
    const counts = new Map(); for (const it of shapes) if (it.label) counts.set(it.key, (counts.get(it.key) || 0) + 1);
    report.slides.push({ ...head, boxes: leaves.length, issues });
  });

  for (let i = 1; i < scene.slides.length; i++) {
    const A = scene.slides[i - 1], B = scene.slides[i];
    const mode = B.mode || "morph";
    const t = { from: i, to: i + 1, title: B.title, mode, appear: B.appear || "fade", speed: B.speed, morph: [], enter: [], exit: [], clone: [], reattach: [], notes: [], warnings: 0 };
    const agenda = !!(about?.[i - 1].made || about?.[i].made);
    if (agenda) t.agenda = true;
    if (mode === "camera") {
      const d = Math.hypot(B.x - A.x, B.y - A.y);
      t.notes.push(`camera flies ${Math.round(d)}px across the canvas${d < A.w * 1.2 ? " — frames are close together, so the flight will be short; place this frame further away (at: [x, y]) for drama" : ""}`);
    }
    if (mode !== "camera" && mode !== "cut") {
      const pairs = mode === "fade" ? [] : match(A, B);
      // a slide with a `view` is the same drawing seen through a camera: report the camera move once, and
      // only the changes that aren't part of it
      const cam = mode !== "fade" && (A.view || B.view) && JSON.stringify(A.view) !== JSON.stringify(B.view);
      if (cam) {
        const vb = B.view, near = vb && pairs.filter((p) => p.b && p.a && p.b.label).sort((x, y) => (x.b.w * x.b.h > y.b.w * y.b.h ? 1 : -1))
          .find((p) => p.b.x <= B.w / 2 && p.b.x + p.b.w >= B.w / 2 && p.b.y <= B.h / 2 && p.b.y + p.b.h >= B.h / 2);
        t.notes.push(!vb ? "camera pulls back to the whole slide" : `camera moves in${near ? ` on ${describe(near.b)}` : ""}`);
      }
      for (const p of pairs) {
        if (p.how === "clone") t.clone.push(`${describe(p.b)} (from the original)`);
        else if (p.a && p.b) {
          const ch = changes(p.a, p.b, cam);
          if (p.how === "reattach") t.reattach.push(`${describe(p.a)}  ⟶  ${describe(p.b)}`);
          else if (ch) t.morph.push(`${describe(p.b)}: ${ch}`);
        } else if (p.a) t.exit.push(describe(p.a));
        else t.enter.push(describe(p.b));
      }
      const kept = pairs.filter((p) => p.a && p.b).length;
      if (mode === "zoom") {
        const anc = zoomAnchor(pairs);
        if (anc) t.notes.push(`zoom anchors on ${describe(anc.a)} → ${describe(anc.b)} (${(anc.b.w * anc.b.h) > (anc.a.w * anc.a.h) ? "diving in" : "pulling out"})`);
        else { t.notes.push("zoom found no shape that changes size a lot, so it will behave like morph — give a box and a region the same label to drill down"); if (!about?.[i].made) { t.warnings++; report.warnings++; } }
      }
      if (!agenda && mode !== "fade" && kept === 0 && A.items.length && B.items.length) { t.notes.push("nothing carries over between these slides; consider `fade` or `camera`, or reuse labels so shapes can morph"); }
      const regionGrow = pairs.find((p) => p.a && p.b && p.b.w * p.b.h > 3 * p.a.w * p.a.h && isShape(p.a));
      if (regionGrow && mode === "morph" && !cam) t.notes.push(`${describe(regionGrow.a)} grows into a region — drill-down`);
    }
    report.transitions.push(t);
  }
  return report;
}

function bboxPts(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

function changes(a, b, cam) {
  const out = [];
  if (cam) {} // geometry changes are the camera's
  else if (a.pts && b.pts) {
    const moved = Math.hypot(a.pts[0][0] - b.pts[0][0], a.pts[0][1] - b.pts[0][1]) + Math.hypot(a.pts.at(-1)[0] - b.pts.at(-1)[0], a.pts.at(-1)[1] - b.pts.at(-1)[1]);
    if (moved > 4) out.push("re-routes");
  } else {
    const d = Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2);
    if (d > 4) out.push(`moves ${Math.round(d)}px`);
    const r = (b.w * b.h) / Math.max(1, a.w * a.h);
    if (r > 1.15 || r < 0.87) out.push(r > 1 ? `grows ×${r.toFixed(1)}` : `shrinks ×${(1 / r).toFixed(1)}`);
    if (a.type !== b.type) out.push(`${a.type} → ${b.type} (cross-fade)`);
  }
  if (a.stroke !== b.stroke || a.bg !== b.bg) out.push("recolours");
  if (Math.abs(a.op - b.op) > 0.05) out.push(b.op < a.op ? `dims to ${Math.round(b.op * 100)}%` : `brightens to ${Math.round(b.op * 100)}%`);
  if (a.label && b.label && a.label.text !== b.label.text) out.push("label changes (cross-fade)");
  return out.join(", ");
}

const speed = (x) => (x && x !== 1 ? `, ×${x}` : "");
/** The one note on a transition that counts as a warning, so it's marked like one. */
export const isWarning = (note) => note.startsWith("zoom found no shape");
const from = (s) => (s.file ? `  ${s.file}${s.step > 1 ? ` step ${s.step}` : ""}` : "");
const slideLine = (s) => `${String(s.index).padStart(2)}. ${s.title}  [${s.index === 1 ? "first slide" : s.mode + (s.mode === "morph" || s.mode === "zoom" ? " + " + s.appear : "")}${speed(s.speed)}]${s.agenda ? "  made from the agenda in deck.exd" : `  ${s.boxes} boxes${from(s)}`}`;
const transitionLine = (t) => `  ${t.from} → ${t.to}  ${t.mode}${t.mode === "morph" || t.mode === "zoom" ? " + " + t.appear : ""}${speed(t.speed)}: ${t.title}`;

/** Plain-text rendering of a report, for terminals and for Claude to read. */
export function formatReport(r, { verbose = false } = {}) {
  if (r.since) return formatSince(r, { verbose, slideLine, transitionLine, isWarning });
  const L = [];
  const icon = { error: "✗", warn: "!", info: "·" };
  for (const s of r.slides) {
    const shown = s.issues.filter((i) => verbose || i.level !== "info");
    L.push(`${slideLine(s)}${shown.length || s.agenda ? "" : "  ✓"}`);
    for (const i of shown) L.push(`      ${icon[i.level]} ${i.msg}`);
  }
  if (r.transitions.length) L.push("", "Transitions");
  for (const t of r.transitions) {
    L.push(transitionLine(t));
    const line = (label, xs) => { if (!xs.length) return; L.push(`      ${label} (${xs.length}): ${verbose || xs.length <= 6 ? xs.join("; ") : xs.slice(0, 6).join("; ") + `; … +${xs.length - 6}`}`); };
    if (t.agenda && !verbose && !t.warnings) continue;
    for (const n of t.notes) L.push(`      ${isWarning(n) ? "!" : "→"} ${n}`);
    if (t.agenda && !verbose) continue;
    line("morphs", t.morph); line("re-attaches", t.reattach);
    if (t.clone.length && r.slides.some((s) => s.file)) L.push("      → clones share a label or key= with a shape on the slide before; one with its own key= doesn't");
    line("clones", t.clone); line("enters", t.enter); line("exits", t.exit);
  }
  L.push("", `${r.errors} error${r.errors === 1 ? "" : "s"}, ${r.warnings} warning${r.warnings === 1 ? "" : "s"}`);
  return L.join("\n");
}
