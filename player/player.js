// excalideck player — every frame in an .excalidraw file is a slide; shapes morph between them.
import { loadScene as parseScene, followSlides, placeAfter, match, zoomAnchor, attachPos, TRANSITIONS, APPEARS } from "../src/scene.js";
{
  const $ = (s) => document.querySelector(s);
  let canvas = $("#c"), ctx = canvas.getContext("2d"); // swapped briefly by thumb(), which draws on its own canvas
  const gen = rough.generator();

  // ── small utilities ─────────────────────────────────────────────────────────
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const backOut = (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, " ").trim();
  const FONTS = { 1: "Virgil", 2: "Helvetica, Arial, sans-serif", 3: '"Cascadia Code", Menlo, monospace',
    5: "Excalifont, Virgil", 6: "Nunito, sans-serif", 7: '"Lilita One", sans-serif',
    8: '"Comic Shanns", "Comic Sans MS", cursive', 9: '"Liberation Sans", Arial, sans-serif' };
  const fontCss = (fam, size) => `${size}px ${FONTS[fam] || FONTS[5]}`;

  const colorCache = new Map();
  function col(c) {
    if (!c || c === "transparent") return [0, 0, 0, 0];
    if (colorCache.has(c)) return colorCache.get(c);
    let r = 0, g = 0, b = 0, a = 1, m;
    const h = c.replace("#", "");
    if (/^[0-9a-f]{3,8}$/i.test(h) && c[0] === "#") {
      const full = h.length <= 4 ? h.split("").map((x) => x + x).join("") : h;
      r = parseInt(full.slice(0, 2), 16); g = parseInt(full.slice(2, 4), 16); b = parseInt(full.slice(4, 6), 16);
      if (full.length === 8) a = parseInt(full.slice(6, 8), 16) / 255;
    } else if ((m = c.match(/rgba?\(([^)]+)\)/))) {
      [r, g, b, a = 1] = m[1].split(",").map(Number);
    } else { // named colour → let the canvas normalise it
      ctx.fillStyle = "#000"; ctx.fillStyle = c; return col(ctx.fillStyle);
    }
    const v = [r, g, b, a]; colorCache.set(c, v); return v;
  }
  const rgba = (c, mul = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${c[3] * mul})`;
  function lerpCol(a, b, t) {
    if (a[3] === 0) a = [b[0], b[1], b[2], 0];
    if (b[3] === 0) b = [a[0], a[1], a[2], 0];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
  }

  const measureCache = new Map();
  function measure(font, text) {
    const k = font + "|" + text;
    let w = measureCache.get(k);
    if (w === undefined) { ctx.font = font; w = ctx.measureText(text).width; measureCache.set(k, w); }
    return w;
  }

  // ── animatable state ────────────────────────────────────────────────────────
  const stateOf = (it) => ({ x: it.x, y: it.y, w: it.w, h: it.h, angle: it.angle, op: it.op, stroke: col(it.stroke),
    bg: col(it.bg), sw: it.sw, rough: it.rough, pts: it.pts, k: 1, grid: it.grid || 0, sat: it.sat ?? 1 });

  function equalize(a, b) {
    const grow = (p, n) => { p = p.map((q) => q.slice()); while (p.length < n) {
      let bi = 0, bl = -1; for (let i = 0; i < p.length - 1; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); if (l > bl) { bl = l; bi = i; } }
      p.splice(bi + 1, 0, [(p[bi][0] + p[bi + 1][0]) / 2, (p[bi][1] + p[bi + 1][1]) / 2]); } return p; };
    const n = Math.max(a.length, b.length);
    return [grow(a, n), grow(b, n)];
  }

  function lerpState(a, b, t, eq) {
    const s = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t),
      angle: lerp(a.angle, b.angle, t), op: lerp(a.op, b.op, t), stroke: lerpCol(a.stroke, b.stroke, t),
      bg: lerpCol(a.bg, b.bg, t), sw: lerp(a.sw, b.sw, t), rough: lerp(a.rough, b.rough, t), k: lerp(a.k, b.k, t), pts: null,
      grid: a.grid && b.grid ? lerp(a.grid, b.grid, t) : b.grid || a.grid, sat: lerp(a.sat, b.sat, t) };
    if (a.pts && b.pts) {
      const [pa, pb] = eq || (a.pts.length === b.pts.length ? [a.pts, b.pts] : equalize(a.pts, b.pts));
      s.pts = pa.map((p, i) => [lerp(p[0], pb[i][0], t), lerp(p[1], pb[i][1], t)]);
    } else s.pts = b.pts || a.pts;
    return s;
  }

  // uniform scale about point `from`, moved to `to` (used by pop and by zoom)
  function xform(st, from, to, s, strokeToo) {
    const m = ([x, y]) => [to[0] + (x - from[0]) * s, to[1] + (y - from[1]) * s];
    const c = m([st.x + st.w / 2, st.y + st.h / 2]);
    return { ...st, w: st.w * s, h: st.h * s, x: c[0] - (st.w * s) / 2, y: c[1] - (st.h * s) / 2,
      pts: st.pts && st.pts.map(m), k: st.k * s, grid: st.grid * s, sw: strokeToo ? clamp(st.sw * s, 0.4, 14) : st.sw };
  }
  const center = (st) => [st.x + st.w / 2, st.y + st.h / 2];

  // ── building a transition timeline ──────────────────────────────────────────
  function buildTransition(A, B, mode, appear, speed, stagger) {
    const sp = speed;
    if (mode === "camera" || mode === "cut") { const dur = mode === "cut" ? 0 : 1900 * sp; return { mode, A, B, dur, settle: dur }; }
    let pairs = mode === "fade" ? [...A.items.map((a) => ({ a, b: null })), ...B.items.map((b) => ({ a: null, b }))] : match(A, B);
    for (const p of pairs) {
      if (p.a) p.sa = stateOf(p.a);
      if (p.b) p.sb = stateOf(p.b);
      if (p.spawn) p.sa = stateOf(p.spawn);
      if (p.sa?.pts && p.sb?.pts && p.sa.pts.length !== p.sb.pts.length) p.eq = equalize(p.sa.pts, p.sb.pts);
    }
    let Z = null;
    if (mode === "zoom") { // anchor = the matched shape whose size changes the most
      const p = zoomAnchor(pairs);
      if (p) Z = { cA: center(p.sa), cB: center(p.sb), s: Math.sqrt((p.b.w * p.b.h) / Math.max(1, p.a.w * p.a.h)) };
      else mode = "morph";
    }
    const M0 = 150 * sp, MD = 1000 * sp;
    const hasMorph = pairs.some((p) => p.a && p.b);
    const enters = [];
    for (const p of pairs) {
      if (p.a && p.b) Object.assign(p, { kind: "morph", t0: M0, dur: MD });
      else if (p.a) Object.assign(p, mode === "fade" ? { kind: "exit", t0: 0, dur: 500 * sp } : Z ? { kind: "exit", t0: M0, dur: MD } : { kind: "exit", t0: 0, dur: 450 * sp });
      else { p.kind = p.spawn ? "spawn" : "enter"; enters.push(p); }
    }
    // a `delay` (ms from when the slide's entrances begin, scaled by speed) replaces the automatic timing, even with
    // [nostagger]. In a zoom, a delayed shape doesn't ride the camera: it waits for it to stop, then appears in place
    const delay = (p) => (p.b.delay ?? 0) * sp;
    // ...and an arrow never arrives before the shapes it joins (`ready`: when each one is there)
    const waitFor = (ready) => { for (const p of enters) if (p.b.pts) {
      const t = Math.max(...[p.b.startId, p.b.endId].map((id) => ready.get(id) ?? 0));
      if (t > p.t0) Object.assign(p, Z ? { kind: "enter", t0: t, dur: 450 * sp, settled: true } : { t0: t });
    } };
    if (mode === "fade") {
      for (const p of enters) Object.assign(p, { t0: 380 * sp + delay(p), dur: 520 * sp });
      waitFor(new Map(enters.map((p) => [p.b.id, p.t0])));
    } else if (Z) {
      for (const p of enters) Object.assign(p, p.b.delay != null ? { kind: "enter", t0: M0 + MD + delay(p), dur: 560 * sp, settled: true }
        : p.spawn ? { t0: M0, dur: MD } : { t0: M0 + 60 * sp, dur: MD });
      waitFor(new Map(enters.filter((p) => p.settled).map((p) => [p.b.id, p.t0 + p.dur * 0.7])));
    } else {
      const reading = (p) => { const s = p.sb; const c = s.pts ? s.pts.reduce((m, q) => [m[0] + q[0] / s.pts.length, m[1] + q[1] / s.pts.length], [0, 0]) : center(s); return c[0] + c[1] * 0.35; };
      enters.sort((x, y) => (x.b.order || 0) - (y.b.order || 0) || reading(x) - reading(y));
      // a backdrop (a shape covering most of the slide, like a board background) comes in first, with a plain fade
      const backdrop = (p) => !p.b.pts && p.b.type !== "text" && p.b.w * p.b.h >= 0.8 * B.w * B.h;
      const shapes = enters.filter((p) => !p.b.pts && !backdrop(p)), lines = enters.filter((p) => p.b.pts);
      const base0 = hasMorph ? 650 * sp : 120 * sp, backs = enters.filter(backdrop);
      backs.forEach((p) => Object.assign(p, { t0: base0 + delay(p), dur: 600 * sp, backdrop: true }));
      const base = base0 + (backs.length ? 250 * sp : 0);
      const gap = stagger ? Math.min(110, 1300 / Math.max(1, shapes.length)) * sp : 0;
      const dShape = (appear === "draw" ? 950 : 560) * sp, dLine = (appear === "draw" ? 650 : 450) * sp;
      shapes.forEach((p, i) => Object.assign(p, { t0: base + (p.b.delay != null ? delay(p) : i * gap), dur: p.spawn ? 800 * sp : dShape }));
      const ready = new Map(shapes.map((p) => [p.b.id, p.t0 + p.dur * 0.7]));
      lines.forEach((p, i) => {
        const own = base + (p.b.delay != null ? delay(p) : (i * gap) / 2); // and never before the shapes it joins
        const deps = [p.b.startId, p.b.endId].map((id) => ready.get(id) ?? 0);
        Object.assign(p, { t0: Math.max(own, ...deps), dur: p.spawn ? 700 * sp : dLine });
      });
    }
    pairs.sort((x, y) => (x.b ? x.b.z : x.a.z - 0.5) - (y.b ? y.b.z : y.a.z - 0.5));
    const dur = Math.max(0, ...pairs.map((p) => p.t0 + p.dur));
    // when the slide itself has arrived, whatever is still to come in on it: a fade's own time, or the end of the move
    const settle = Math.min(dur, mode === "fade" ? 900 * sp : M0 + MD);
    const byA = new Map(), byB = new Map();
    for (const p of pairs) { if (p.a) byA.set(p.a.id, p); if (p.b) byB.set(p.b.id, p); }
    return { mode, A, B, pairs, Z, appear, dur, settle, byA, byB };
  }

  function staticOf(slide) {
    if (slide._static) return slide._static;
    const pairs = slide.items.slice().sort((a, b) => a.z - b.z).map((b) => ({ a: null, b, sb: stateOf(b), kind: "static", t0: 0, dur: 1 }));
    return (slide._static = { mode: "static", pairs, byA: new Map(), byB: new Map(pairs.map((p) => [p.b.id, p])), dur: 0 });
  }

  // ── evaluating a pair at time T ─────────────────────────────────────────────
  function evaluate(tr, p, T) {
    const u = clamp((T - p.t0) / (p.dur || 1)), e = ease(u);
    const out = { prog: 1, fillA: 1, labelA: 1, clip: 1, mix: 1 };
    if (p.kind === "static") { out.st = p.sb; return out; }
    if (p.kind === "morph") { out.st = lerpState(p.sa, p.sb, e, p.eq); out.mix = e; return out; }
    if (p.kind === "spawn") { out.st = lerpState(p.sa, p.sb, e, p.eq); out.st.op *= clamp(u * 3); return out; }
    const st0 = p.kind === "exit" ? p.sa : p.sb;
    if (tr.Z && !p.settled) {
      const Z = tr.Z;
      // zooming in: the rest flies off-screen, so fade early; zooming out: detail shrinks home, so fade late
      const [f0, f1] = Z.s > 1 ? [0.15, 0.55] : [0.5, 0.4];
      if (p.kind === "exit") { out.st = lerpState(st0, xform(st0, Z.cA, Z.cB, Z.s, true), e); out.st.op *= 1 - clamp((u - f0) / f1); }
      else { out.st = lerpState(xform(st0, Z.cB, Z.cA, 1 / Z.s, true), st0, e); out.st.op *= clamp((u - 0.2) / 0.5); }
      return out;
    }
    const style = tr.mode === "fade" || p.backdrop ? "fade" : tr.appear;
    if (p.kind === "exit") {
      out.st = { ...st0, op: st0.op * (1 - easeOut(u)) };
      if (style === "pop") out.st = xform(out.st, center(st0), center(st0), 1 - 0.15 * u);
      if (style === "rise") out.st = xform(out.st, [0, 0], [0, -24 * u], 1);
      return out;
    }
    // enter
    if (style === "draw" || (style === "pop" && p.b.pts)) {
      out.st = st0; out.prog = easeOut(u); out.fillA = clamp((u - 0.5) / 0.4); out.labelA = clamp((u - 0.6) / 0.35);
      out.clip = easeOut(u);
      if (p.b.type === "text" || p.b.type === "image") { out.st = { ...st0, op: st0.op * clamp(u * 1.6) }; }
    } else if (style === "pop") {
      out.st = xform(st0, center(st0), center(st0), 0.35 + 0.65 * backOut(u)); out.st.op *= clamp(u * 2.5);
    } else if (style === "rise") {
      out.st = xform(st0, [0, 0], [0, 36 * (1 - easeOut(u))], 1); out.st.op *= easeOut(u);
    } else { out.st = { ...st0, op: st0.op * easeOut(u) }; }
    return out;
  }

  // ── drawing ─────────────────────────────────────────────────────────────────
  const drawableCache = new Map();
  const stats = { redraws: 0 }; // shapes drawn afresh by rough.js (each one re-rolls its wobble); for tests
  function adjustRough(type, st, round) {
    const r = st.rough;
    if (type === "arrow" || type === "line") return r;
    const mx = Math.max(st.w, st.h), mn = Math.min(st.w, st.h);
    if ((mn >= 20 && mx >= 50) || mn >= 15 || (round && type === "rectangle")) return r;
    return Math.min(r / (mx < 10 ? 3 : 2), 2.5);
  }

  function drawableFor(it, type, st) {
    const hasFill = st.bg[3] > 0.001 && (type !== "line" || it.closed) && type !== "arrow";
    const r5 = (v) => Math.round(v * 2) / 2;
    const ptsKey = st.pts ? st.pts.map((p) => r5(p[0]) + "," + r5(p[1])).join(";") : "";
    const key = [it.seed, type, r5(st.w), r5(st.h), r5(st.sw), r5(st.rough * 4), it.strokeStyle, it.fillStyle, hasFill, it.round, ptsKey, it.heads?.join()].join("|");
    let d = drawableCache.get(key);
    if (d) return d;
    stats.redraws++;
    if (drawableCache.size > 4000) drawableCache.clear();
    const dashed = it.strokeStyle !== "solid";
    const o = { seed: it.seed, roughness: adjustRough(type, st, it.round), strokeWidth: dashed ? st.sw + 0.5 : st.sw,
      fillWeight: st.sw / 2, hachureGap: st.sw * 4, disableMultiStroke: dashed, preserveVertices: st.rough < 2,
      stroke: "#000", fill: hasFill ? "#000" : undefined, fillStyle: it.fillStyle === "solid" ? "solid" : it.fillStyle, curveFitting: 1 };
    const w = Math.max(1, st.w), h = Math.max(1, st.h);
    const shapes = [];
    if (type === "rectangle") {
      if (it.round) {
        const x = Math.min(w, h), fixed = it.roundValue ?? 32, rr = x <= fixed / 0.25 ? x * 0.25 : fixed;
        shapes.push(gen.path(`M ${rr} 0 L ${w - rr} 0 Q ${w} 0, ${w} ${rr} L ${w} ${h - rr} Q ${w} ${h}, ${w - rr} ${h} L ${rr} ${h} Q 0 ${h}, 0 ${h - rr} L 0 ${rr} Q 0 0, ${rr} 0`, o));
      } else shapes.push(gen.rectangle(0, 0, w, h, o));
    } else if (type === "ellipse") shapes.push(gen.ellipse(w / 2, h / 2, w, h, o));
    else if (type === "diamond") shapes.push(gen.polygon([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], o));
    else if (type === "arrow" || type === "line") {
      const pts = st.pts;
      if (it.closed && hasFill) shapes.push(gen.polygon(pts, o));
      else if (it.round && pts.length > 2) shapes.push(gen.curve(pts, o));
      else shapes.push(gen.linearPath(pts, o));
      if (type === "arrow") {
        const heads = [];
        if (it.heads?.[1]) heads.push(arrowhead(pts.at(-1), pts.at(-2), it.heads[1], o));
        if (it.heads?.[0]) heads.push(arrowhead(pts[0], pts[1], it.heads[0], o));
        d = { body: shapes, heads: heads.flat() };
        drawableCache.set(key, d); return d;
      }
    }
    d = { body: shapes, heads: [] };
    drawableCache.set(key, d);
    return d;
  }

  function arrowhead(tip, prev, kind, o) {
    if (!prev) return [];
    const [x2, y2] = tip, [x1, y1] = prev, len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const size = Math.min(kind === "arrow" ? 25 : 15, len * 0.5), ang = ((kind === "arrow" ? 20 : 25) * Math.PI) / 180;
    const bx = x2 - ((x2 - x1) / len) * size, by = y2 - ((y2 - y1) / len) * size;
    const rot = (a) => [x2 + (bx - x2) * Math.cos(a) - (by - y2) * Math.sin(a), y2 + (bx - x2) * Math.sin(a) + (by - y2) * Math.cos(a)];
    const [p3, p4] = [rot(ang), rot(-ang)];
    const ho = { ...o, fill: undefined, strokeLineDash: undefined, disableMultiStroke: false };
    if (kind === "triangle" || kind === "triangle_outline") return [{ g: gen.polygon([tip, p3, p4], { ...ho, fill: kind === "triangle" ? "#000" : undefined, fillStyle: "solid" }) }];
    if (kind === "bar") { const px = -(y2 - y1) / len * 10, py = (x2 - x1) / len * 10; return [{ g: gen.line(x2 + px, y2 + py, x2 - px, y2 - py, ho) }]; }
    if (kind === "dot" || kind === "circle" || kind === "circle_outline") return [{ g: gen.ellipse(x2 - ((x2 - x1) / len) * 6, y2 - ((y2 - y1) / len) * 6, 12, 12, { ...ho, fill: kind === "circle_outline" ? undefined : "#000", fillStyle: "solid" }) }];
    return [{ g: gen.line(p3[0], p3[1], x2, y2, ho) }, { g: gen.line(p4[0], p4[1], x2, y2, ho) }];
  }

  // rough "ops" → Path2D, optionally only the first `prog` of the stroke (for draw-on)
  function bezLen(x0, y0, a) { const chord = Math.hypot(a[4] - x0, a[5] - y0); const net = Math.hypot(a[0] - x0, a[1] - y0) + Math.hypot(a[2] - a[0], a[3] - a[1]) + Math.hypot(a[4] - a[2], a[5] - a[3]); return (chord + net) / 2; }
  function opsToPath(ops, prog = 1) {
    const p = new Path2D();
    let total = 0, cx = 0, cy = 0;
    const lens = ops.map((o) => {
      let l = 0;
      if (o.op === "lineTo") l = Math.hypot(o.data[0] - cx, o.data[1] - cy);
      else if (o.op === "bcurveTo") l = bezLen(cx, cy, o.data);
      const d = o.data; cx = d[d.length - 2]; cy = d[d.length - 1]; total += l; return l;
    });
    let budget = prog >= 1 ? Infinity : total * prog; cx = cy = 0;
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i], d = o.data;
      if (o.op === "move") { p.moveTo(d[0], d[1]); cx = d[0]; cy = d[1]; continue; }
      if (lens[i] <= budget) {
        if (o.op === "lineTo") p.lineTo(d[0], d[1]); else p.bezierCurveTo(d[0], d[1], d[2], d[3], d[4], d[5]);
        budget -= lens[i]; cx = d[d.length - 2]; cy = d[d.length - 1]; continue;
      }
      const t = budget / (lens[i] || 1);
      if (o.op === "lineTo") p.lineTo(lerp(cx, d[0], t), lerp(cy, d[1], t));
      else { // de Casteljau split
        const L = (a, b) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
        const P0 = [cx, cy], P1 = [d[0], d[1]], P2 = [d[2], d[3]], P3 = [d[4], d[5]];
        const a = L(P0, P1), b = L(P1, P2), c = L(P2, P3), ab = L(a, b), bc = L(b, c), m = L(ab, bc);
        p.bezierCurveTo(a[0], a[1], ab[0], ab[1], m[0], m[1]);
      }
      break;
    }
    return p;
  }

  const FILL_EVENODD = new Set(["curve", "polygon", "path"]);
  function paint(drawable, strokeC, fillC, prog, fillA, dash) {
    const o = drawable.options;
    for (const set of drawable.sets) {
      if (set.type === "path") {
        ctx.strokeStyle = strokeC; ctx.lineWidth = o.strokeWidth; ctx.setLineDash(dash || []);
        ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(opsToPath(set.ops, prog));
      } else if (fillA > 0) {
        ctx.save(); ctx.globalAlpha *= fillA; ctx.setLineDash([]);
        // rough.js's own rule, which Excalidraw uses: a solid ellipse fill is two overlapping loops, so evenodd would
        // cancel it out, while a closed line that crosses itself leaves holes, as it does in Excalidraw
        if (set.type === "fillPath") { ctx.fillStyle = fillC; ctx.fill(opsToPath(set.ops), FILL_EVENODD.has(drawable.shape) ? "evenodd" : "nonzero"); }
        else { ctx.strokeStyle = fillC; ctx.lineWidth = o.fillWeight > 0 ? o.fillWeight : o.strokeWidth / 2; ctx.stroke(opsToPath(set.ops)); }
        ctx.restore();
      }
    }
  }

  function drawBody(it, type, st, alpha, ev) {
    if (st.op * alpha <= 0.002) return;
    ctx.save();
    ctx.globalAlpha = clamp(st.op * alpha);
    if (st.angle && !st.pts) { const c = center(st); ctx.translate(c[0], c[1]); ctx.rotate(st.angle); ctx.translate(-c[0], -c[1]); }
    if (type === "image") {
      if (it.img?.complete) {
        ctx.drawImage(it.img, st.x, st.y, st.w, st.h);
        if (st.sat < 0.999) { // greyscale: take the saturation of grey, then dim a little, as photos look flat in grey
          ctx.globalCompositeOperation = "saturation"; ctx.globalAlpha = clamp(st.op * alpha) * (1 - st.sat);
          ctx.fillStyle = "#808080"; ctx.fillRect(st.x, st.y, st.w, st.h);
          ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = clamp(st.op * alpha) * (1 - st.sat) * 0.16;
          ctx.fillStyle = "#000"; ctx.fillRect(st.x, st.y, st.w, st.h);
        }
      }
      ctx.restore(); return;
    }
    if (type === "freedraw") {
      ctx.strokeStyle = rgba(st.stroke); ctx.lineWidth = st.sw * 1.6 * st.k; ctx.lineCap = ctx.lineJoin = "round";
      const pts = st.pts, n = Math.max(2, Math.floor(pts.length * ev.prog));
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
      if (pts[n - 1]) ctx.lineTo(pts[n - 1][0], pts[n - 1][1]);
      ctx.stroke(); ctx.restore(); return;
    }
    const d = drawableFor(it, type, st);
    if (!st.pts) ctx.translate(st.x, st.y);
    const dash = it.strokeStyle === "dashed" ? [8, 8 + st.sw] : it.strokeStyle === "dotted" ? [1.5, 6 + st.sw] : null;
    const sc = rgba(st.stroke), fc = rgba(st.bg[3] > 0 ? st.bg : st.stroke);
    for (const g of d.body) paint(g, sc, fc, ev.prog, ev.fillA, dash);
    if (st.grid > 2 && type === "rectangle") drawGrid(it, st, ev.fillA);
    const headA = ev.prog >= 1 ? 1 : clamp((ev.prog - 0.85) / 0.15);
    if (headA > 0) { ctx.globalAlpha *= headA; for (const h of d.heads) paint(h.g, sc, sc, 1, 1, null); }
    ctx.restore();
  }

  // a fine board grid: a line every `grid` px, and fainter ones at quarters (positions are relative to the shape)
  function drawGrid(it, st, a) {
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, st.w, st.h); ctx.clip();
    gridLines(col(it.gridColor), st.grid, 0, 0, st.w, st.h, a);
    ctx.restore();
  }
  // lines on multiples of the cell size (origin at 0,0 in the current transform), between (x0,y0) and (x1,y1)
  function gridLines(c, g, x0, y0, x1, y1, a) {
    ctx.setLineDash([]);
    for (const [step, mul] of [[g / 4, 0.5], [g, 1]]) {
      if (step * ctx.getTransform().a < 3 * dpr) continue; // too dense to see: skip
      ctx.beginPath();
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.strokeStyle = rgba(c, mul * a); ctx.lineWidth = Math.max(1, g / 80); ctx.stroke();
    }
  }

  // The window is rarely exactly 16:9, so there are bars beside or above the frame. When a slide has a backdrop (a
  // filled rectangle covering the whole frame, like a board's background), paint the bars in its colour and carry its
  // grid on into them, blending as slides change, so the slide seems to fill the screen. Only the bars are painted:
  // the slide itself, the file and rendered PNGs are untouched.
  const isBackdrop = (it, sl) => it && !it.pts && it.type === "rectangle" && it.x <= 1 && it.y <= 1 &&
    it.x + it.w >= sl.w - 1 && it.y + it.h >= sl.h - 1 && col(it.bg)[3] > 0.99 && it.fillStyle === "solid";
  function paintBars(tr, T, A, B, w, h) {
    const p = tr.pairs.find((q) => (q.b ? isBackdrop(q.b, B) : isBackdrop(q.a, A)));
    if (!p) return;
    const ev = evaluate(tr, p, T), st = ev.st, it = p.b || p.a, a = clamp(st.op * ev.fillA);
    if (a <= 0.002) return;
    const m = ctx.getTransform().invertSelf();
    const pts = [[0, 0], [canvas.width, 0], [0, canvas.height], [canvas.width, canvas.height]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
    const x0 = Math.min(...pts.map((q) => q[0])), y0 = Math.min(...pts.map((q) => q[1]));
    const x1 = Math.max(...pts.map((q) => q[0])), y1 = Math.max(...pts.map((q) => q[1]));
    ctx.save();
    // fully opaque: paint under the frame too, so no light seam shows at its anti-aliased edge. Fading: outside only,
    // so the frame doesn't get the colour twice
    if (a < 0.999) { ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.rect(0, 0, w, h); ctx.clip("evenodd"); }
    ctx.globalAlpha = a; ctx.fillStyle = rgba(st.bg); ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    if (st.grid > 2) { ctx.translate(st.x, st.y); gridLines(col(it.gridColor), st.grid, x0 - st.x, y0 - st.y, x1 - st.x, y1 - st.y, 1); }
    ctx.restore();
  }

  function layoutLines(T, box, fs, pad, valign) {
    const lines = T.text.split("\n"), font = fontCss(T.fam, fs), lh = fs * T.lh;
    const blockH = lines.length * lh;
    const top = valign === "top" ? box.y + pad : valign === "bottom" ? box.y + box.h - pad - blockH : box.y + (box.h - blockH) / 2;
    return { font, fs, lines: lines.map((t, i) => {
      const w = measure(font, t);
      const x = T.align === "left" ? box.x + pad : T.align === "right" ? box.x + box.w - pad - w : box.x + (box.w - w) / 2;
      return { t, x, y: top + (i + 0.5) * lh, w };
    }) };
  }
  function lerpLayout(a, b, t, fam) {
    const fs = lerp(a.fs, b.fs, t);
    return { font: fontCss(fam, fs), fs, lines: a.lines.map((l, i) => ({ t: l.t, x: lerp(l.x, b.lines[i].x, t), y: lerp(l.y, b.lines[i].y, t), w: lerp(l.w, b.lines[i].w, t) })) };
  }
  function fillLines(L, color, alpha, knockout) {
    if (alpha <= 0.002) return;
    ctx.save(); ctx.globalAlpha = clamp(alpha); ctx.font = L.font; ctx.textBaseline = "middle";
    if (knockout) { ctx.fillStyle = scene.bg; for (const l of L.lines) ctx.fillRect(l.x - 4, l.y - L.fs * 0.62, l.w + 8, L.fs * 1.24); }
    ctx.fillStyle = color;
    for (const l of L.lines) ctx.fillText(l.t, l.x, l.y);
    ctx.restore();
  }
  function midpoint(pts) {
    if (pts.length % 2 === 1) return pts[(pts.length - 1) / 2];
    const a = pts[pts.length / 2 - 1], b = pts[pts.length / 2];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  const labelBox = (it, st) => (st.pts ? (() => { const m = midpoint(st.pts); return { x: m[0], y: m[1], w: 0, h: 0 }; })() : st);
  const layoutLabel = (L, it, st) => layoutLines({ ...L, align: it.pts ? "center" : L.align }, labelBox(it, st), L.fs * st.k, it.pts ? 0 : 5, it.pts ? "middle" : L.valign);

  function drawLabels(p, ev) {
    const st = ev.st, A = p.a?.label, B = (p.b || p.spawn)?.label;
    const itB = p.b || p.a, knock = !!itB.pts;
    const alpha = st.op * ev.labelA;
    if (p.kind === "morph" && A && B && A.text === B.text) {
      const la = layoutLabel(A, p.a, p.sa), lb = layoutLabel(B, p.b, p.sb);
      const L = itB.pts ? layoutLabel(B, p.b, st) : lerpLayout(la, lb, ev.mix, B.fam);
      fillLines(L, rgba(lerpCol(col(A.color), col(B.color), ev.mix)), alpha * lerp(A.op, B.op, ev.mix), knock);
      return;
    }
    if (p.kind === "morph") {
      if (A) fillLines(layoutLabel(A, p.a, st), A.color, alpha * A.op * (1 - ev.mix), knock);
      if (B) fillLines(layoutLabel(B, p.b, st), B.color, alpha * B.op * ev.mix, knock);
      return;
    }
    const L = p.b ? B : A; const it = p.b || p.a;
    if (L) fillLines(layoutLabel(L, it, st), L.color, alpha * L.op, knock);
  }

  function drawText(p, ev) {
    const it = p.b || p.a, st = ev.st, T = it.text;
    let L;
    if (p.kind === "morph") L = lerpLayout(layoutLines(p.a.text, p.sa, p.a.text.fs * p.sa.k, 0, "top"), layoutLines(T, p.sb, T.fs * p.sb.k, 0, "top"), ev.mix, T.fam);
    else L = layoutLines(T, st, T.fs * st.k, 0, "top");
    ctx.save();
    if (ev.clip < 1) { ctx.beginPath(); ctx.rect(st.x - 20, st.y - 20, (st.w + 40) * ev.clip, st.h + 40); ctx.clip(); }
    fillLines(L, rgba(st.stroke), st.op, false);
    ctx.restore();
  }

  // ── drawing a shape that is only being scaled ──────────────────────────────
  // rough.js draws a shape from its size and its seed, so a box redrawn at a slightly different size on every frame
  // gets slightly different wobbles every frame: the outline shimmers. When a shape is only moving and scaling (every
  // shape in a camera move, a zoom, a pop), draw it once at a reference size and let the canvas scale the drawing,
  // so its wobble stays put and just grows, like zooming into a photo. Labels likewise keep one layout: slide B's.
  // That is only right when A's text is laid out the same way. If a label moves from centred to top left (say), the
  // first frames of the morph, still exactly A's size, would draw it at B's place in A's box, then jump back.
  const sameLayout = (A, B) => A.align === B.align && A.valign === B.valign && A.fam === B.fam && A.lh === B.lh;
  function scaledFrom(p, ev) {
    let ref;
    if (p.kind === "morph") {
      if (p.a.type !== p.b.type || p.eq) return null;
      const A = p.a.label || p.a.text, B = p.b.label || p.b.text;
      if (!!A !== !!B || (A && (A.text !== B.text || !sameLayout(A, B)))) return null;
      ref = p.sa;
    } else if (p.kind === "exit") ref = p.sa;
    else if (p.kind === "enter") ref = p.sb;
    else return null;
    const st = ev.st;
    let k, tx, ty;
    if (ref.pts) {
      const n = ref.pts.length;
      if (!st.pts || st.pts.length !== n || n < 2) return null;
      const dr = Math.hypot(ref.pts[n - 1][0] - ref.pts[0][0], ref.pts[n - 1][1] - ref.pts[0][1]);
      if (dr < 1) return null;
      k = Math.hypot(st.pts[n - 1][0] - st.pts[0][0], st.pts[n - 1][1] - st.pts[0][1]) / dr;
      tx = st.pts[0][0] - ref.pts[0][0] * k; ty = st.pts[0][1] - ref.pts[0][1] * k;
      for (let i = 0; i < n; i++) if (Math.abs(ref.pts[i][0] * k + tx - st.pts[i][0]) + Math.abs(ref.pts[i][1] * k + ty - st.pts[i][1]) > 1) return null;
    } else {
      if (ref.w < 1 || ref.h < 1) return null;
      k = st.w / ref.w;
      if (Math.abs(st.h / ref.h - k) > 0.002 * k) return null;
      tx = st.x - ref.x * k; ty = st.y - ref.y * k;
    }
    if (!(k > 0.01)) return null;
    const rs = { ...st, x: ref.x, y: ref.y, w: ref.w, h: ref.h, pts: ref.pts, sw: st.sw / k, grid: st.grid / k, k: st.k / k };
    return { k, tx, ty, rs };
  }

  function drawScaled(p, ev, { k, tx, ty, rs }) {
    const it = p.b || p.a, e2 = { ...ev, st: rs };
    ctx.save(); ctx.translate(tx, ty); ctx.scale(k, k);
    const morph = p.kind === "morph";
    if (it.type === "text") {
      const T = it.text, fs = (morph ? lerp(p.a.text.fs * p.sa.k, T.fs * p.sb.k, ev.mix) : T.fs * ev.st.k) / k;
      const color = morph ? rgba(lerpCol(p.sa.stroke, p.sb.stroke, ev.mix)) : rgba(ev.st.stroke);
      if (ev.clip < 1) { ctx.beginPath(); ctx.rect(rs.x - 20, rs.y - 20, (rs.w + 40) * ev.clip, rs.h + 40); ctx.clip(); }
      fillLines(layoutLines(T, rs, fs, 0, "top"), color, ev.st.op, false);
    } else {
      drawBody(it, it.type, rs, 1, e2);
      const A = p.a?.label, B = p.b?.label, L = B || A;
      if (L) {
        const fs = (morph ? lerp(A.fs * p.sa.k, B.fs * p.sb.k, ev.mix) : L.fs * ev.st.k) / k;
        const color = morph ? rgba(lerpCol(col(A.color), col(B.color), ev.mix)) : L.color;
        const op = morph ? lerp(A.op, B.op, ev.mix) : L.op;
        const lay = layoutLines({ ...L, align: it.pts ? "center" : L.align }, labelBox(it, rs), fs, it.pts ? 0 : 5, it.pts ? "middle" : L.valign);
        fillLines(lay, color, ev.st.op * ev.labelA * op, !!it.pts);
      }
    }
    ctx.restore();
  }

  function renderTransition(tr, T) {
    const evs = new Map();
    for (const p of tr.pairs) if (!(p.b || p.a).pts) evs.set(p, evaluate(tr, p, T));
    // arrows: re-glue each end to wherever its shape currently is
    const stFor = (map, id) => { const q = map.get(id); return q && evs.get(q)?.st; };
    for (const p of tr.pairs) {
      const it = p.b || p.a;
      if (!it.pts) continue;
      const ev = evaluate(tr, p, T);
      if (it.type !== "freedraw") {
        const pts = ev.st.pts.map((q) => q.slice());
        for (const [end, idx] of [["startAttach", 0], ["endAttach", pts.length - 1]]) {
          const fromA = p.a?.[end] && stFor(tr.byA, p.a[end].id), fromB = p.b?.[end] && stFor(tr.byB, p.b[end].id);
          const pa = fromA ? attachPos(p.a[end], fromA) : null, pb = fromB ? attachPos(p.b[end], fromB) : null;
          let q = null;
          if (p.kind === "morph") {
            // if this end is moving onto a shape that is only now appearing, wait for that shape
            const tgt = p.b?.[end] && tr.byB.get(p.b[end].id);
            const w = ev.mix * (tgt && tgt.kind === "enter" ? ease(clamp((T - tgt.t0) / (tgt.dur || 1))) : 1);
            const from = pa || pts[idx];
            q = pb ? [lerp(from[0], pb[0], w), lerp(from[1], pb[1], w)] : pa;
          } else q = pb || pa;
          if (q) pts[idx] = q;
        }
        ev.st = { ...ev.st, pts };
      }
      evs.set(p, ev);
    }
    for (const p of tr.pairs) {
      const ev = evs.get(p), it = p.b || p.a;
      const sc = p.kind !== "static" && scaledFrom(p, ev);
      if (sc) { drawScaled(p, ev, sc); continue; }
      if (it.type === "text") { drawText(p, ev); continue; }
      if (p.kind === "morph" && p.a.type !== p.b.type && !it.pts) {
        drawBody(p.a, p.a.type, ev.st, 1 - ev.mix, ev); drawBody(p.b, p.b.type, ev.st, ev.mix, ev);
      } else drawBody(it, it.type, ev.st, 1, ev);
      drawLabels(p, ev);
    }
  }

  let scene = null;

  // ── camera / view ───────────────────────────────────────────────────────────
  let dpr = 1;
  function setView(r) {
    const cw = canvas.width, ch = canvas.height;
    const s = Math.min(cw / r.w, ch / r.h);
    ctx.setTransform(s, 0, 0, s, (cw - r.w * s) / 2 - r.x * s, (ch - r.h * s) / 2 - r.y * s);
    return s;
  }
  function clear() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = scene ? scene.bg : "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  const rectOf = (s) => ({ x: s.x, y: s.y, w: s.w, h: s.h });
  function overviewRect() {
    const S = scene.slides, x = Math.min(...S.map((s) => s.x)), y = Math.min(...S.map((s) => s.y));
    const X = Math.max(...S.map((s) => s.x + s.w)), Y = Math.max(...S.map((s) => s.y + s.h)), pad = 120;
    return { x: x - pad, y: y - pad, w: X - x + 2 * pad, h: Y - y + 2 * pad };
  }
  function flyRect(a, b, t) {
    const e = ease(t);
    const ca = [a.x + a.w / 2, a.y + a.h / 2], cb = [b.x + b.w / 2, b.y + b.h / 2];
    const d = Math.hypot(cb[0] - ca[0], cb[1] - ca[1]);
    const bump = 1 + Math.min(1.6, (d / Math.max(a.w, b.w)) * 0.5) * Math.sin(Math.PI * e);
    const w = Math.exp(lerp(Math.log(a.w), Math.log(b.w), e)) * bump, h = Math.exp(lerp(Math.log(a.h), Math.log(b.h), e)) * bump;
    const c = [lerp(ca[0], cb[0], e), lerp(ca[1], cb[1], e)];
    return { x: c[0] - w / 2, y: c[1] - h / 2, w, h };
  }
  // [drift]: a slow documentary-style push-in and sway while a slide is on screen. `amp` 0…1 blends it in and out,
  // so arriving at or leaving a drifting slide never jumps. It only ever zooms in, so frame edges never show.
  let driftOn = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const driftAmp = (s) => (s && s.drift && driftOn && !STATIC ? 1 : 0);
  function drifted(r, amp, now) {
    if (amp <= 0) return r;
    const t = now / 1000, TAU = Math.PI * 2;
    const k = 1 + amp * (0.032 + 0.014 * Math.sin((t * TAU) / 26));
    const w = r.w / k, h = r.h / k, mx = (r.w - w) / 2, my = (r.h - h) / 2;
    return { x: r.x + mx + mx * 0.6 * Math.sin((t * TAU) / 31), y: r.y + my + my * 0.6 * Math.sin((t * TAU) / 23 + 1), w, h };
  }
  function clipTo(w, h) { ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); } // a frame clips its contents, as in Excalidraw

  function drawWorld(view) {
    setView(view);
    const base = ctx.getTransform();
    for (const s of scene.slides) {
      if (s.x > view.x + view.w || s.x + s.w < view.x || s.y > view.y + view.h || s.y + s.h < view.y) continue;
      ctx.setTransform(base); ctx.translate(s.x, s.y);
      if (overview) { ctx.save(); ctx.strokeStyle = "rgba(0,0,0,.12)"; ctx.lineWidth = 3; ctx.strokeRect(0, 0, s.w, s.h); ctx.restore(); }
      ctx.save(); clipTo(s.w, s.h); renderTransition(staticOf(s), 0); ctx.restore();
    }
  }

  // ── state, navigation, render loop ──────────────────────────────────────────
  let idx = 0, anim = null, overview = false, ovAnim = null;
  const over = { mode: null, appear: null, speed: 1 };
  const SPEEDS = [1, 2, 4, 0.6];

  function settingsFor(target, from) {
    const s = target > from ? scene.slides[target] : scene.slides[from];
    return { mode: over.mode || s.mode || "morph", appear: over.appear || s.appear || "fade", speed: (s.speed || 1) * over.speed, stagger: s.stagger };
  }
  // ── the agenda while presenting: what this run has shown, so its marks are honest ──
  // A section is done once its last slide has been shown; "you are here" is the section you pressed A in; "next" is
  // the first section after it not yet done. A card's shapes carry how they look in each mark (scene.js `alt`).
  const seen = new Set();
  let hereRun = null, asideFrom = null;
  const cardOrder = () => [...new Set(scene.slides.filter((s) => s.section).map((s) => s.section))];
  const doneSec = (id) => scene.slides.some((s, j) => s.section === id && s.last && seen.has(j));
  function markOf(card) {
    if (card === hereRun) return "here";
    if (doneSec(card)) return "done";
    if (hereRun) { const o = cardOrder(), k = o.indexOf(hereRun); if (o.slice(k + 1).find((c) => !doneSec(c)) === card) return "next"; }
    return "todo";
  }
  function liven(i) { // the slide as this run should show it
    const s = scene.slides[i], base = (s._items ??= s.items);
    if (!base.some((it) => it.alt)) return;
    s.items = base.map((it) => (it.alt ? it.alt[markOf(it.alt.card)] ?? (markOf(it.alt.card) === "here" ? it.alt.done : null) ?? it : it));
  }
  function go(to) {
    if (!scene) return;
    to = clamp(to, 0, scene.slides.length - 1);
    if (overview) { closeOverview(to); return; }
    if (to === idx && !anim) return;
    const from = anim ? anim.to : idx;
    if (to === from) return;
    if (!scene.slides[to].aside && scene.slides[to].id !== asideTarget()) { asideFrom = null; hereRun = null; }
    seen.add(from); liven(to); seen.add(to);
    const s = settingsFor(to, from);
    anim = { tr: buildTransition(scene.slides[from], scene.slides[to], s.mode, s.appear, s.speed, s.stagger), t0: performance.now(), from, to };
    idx = to;
    hud(true);
    history.replaceState(null, "", `${location.search}#${idx + 1}`);
    requestDraw();
  }
  const asideTarget = () => (asideFrom != null ? scene.slides[asideFrom]?.agenda : null);
  // Arrows pass the agenda's "where we are" slides (only A or a link reach them), and a section that's skipped when
  // presenting (unless you started in it).
  function nextIdx(from, dir) {
    const here = scene.slides[from]?.skip;
    let i = from + dir;
    while (i >= 0 && i < scene.slides.length && (scene.slides[i].aside || (scene.slides[i].skip && scene.slides[i].skip !== here))) i += dir;
    return i < 0 || i >= scene.slides.length ? from : i;
  }
  function step(dir) {
    const cur = anim ? anim.to : idx;
    if (asideFrom != null && scene.slides[cur].id === asideTarget()) { const back = asideFrom; asideFrom = null; hereRun = null; go(back); return; }
    go(nextIdx(cur, dir));
  }
  // A: from any slide, to the agenda showing how far the talk has got; A again (or an arrow) comes back to the slide
  // you left. Clicking an item there goes to its section instead.
  function toAgenda() {
    const cur = anim ? anim.to : idx, s = scene.slides[cur];
    if (asideFrom != null && s.id === asideTarget()) { const back = asideFrom; asideFrom = null; hereRun = null; go(back); return; }
    const to = s.agenda ? scene.slides.findIndex((x) => x.id === s.agenda) : -1;
    if (to < 0) { toast("no agenda to show from here"); return; }
    hereRun = s.section ?? null; asideFrom = cur; go(to);
    asideFrom = cur; hereRun = s.section ?? null;
  }
  function replay() {
    if (idx === 0) return;
    const to = idx; idx = idx - 1; anim = null; go(to);
  }

  function openOverview() { overview = true; ovAnim = { a: rectOf(scene.slides[idx]), b: overviewRect(), t0: performance.now(), dur: 1200, ampA: driftAmp(scene.slides[idx]), ampB: 0 }; anim = null; requestDraw(); hud(true); }
  function closeOverview(to) {
    const fromR = currentWorldRect(); overview = false;
    idx = to; ovAnim = { a: fromR, b: rectOf(scene.slides[idx]), t0: performance.now(), dur: 1200, ampA: 0, ampB: driftAmp(scene.slides[idx]) };
    history.replaceState(null, "", `${location.search}#${idx + 1}`);
    requestDraw(); hud(true);
  }
  function currentWorldRect() {
    if (ovAnim) { const t = clamp((performance.now() - ovAnim.t0) / ovAnim.dur); return flyRect(ovAnim.a, ovAnim.b, t); }
    if (!overview) { const s = scene.slides[idx]; return drifted(rectOf(s), driftAmp(s), performance.now()); }
    return overview ? overviewRect() : rectOf(scene.slides[idx]);
  }

  let raf = 0;
  function requestDraw() { if (!raf) raf = requestAnimationFrame(draw); }
  function draw(now) {
    raf = 0;
    if (!scene) return;
    clear();
    ctx.save();
    let more = false;
    const local = (w, h, amp, tr, T, A, B) => {
      setView(drifted({ x: 0, y: 0, w, h }, amp, now)); paintBars(tr, T, A, B, w, h); clipTo(w, h); if (amp > 0) more = true;
    };
    if (ovAnim) {
      const t = clamp((now - ovAnim.t0) / ovAnim.dur), e = ease(t);
      const r = flyRect(ovAnim.a, ovAnim.b, t), amp = lerp(ovAnim.ampA, ovAnim.ampB, e);
      drawWorld(amp > 0 ? drifted(r, amp, now) : r);
      if (t < 1) more = true; else ovAnim = null;
    } else if (overview) {
      drawWorld(overviewRect());
    } else if (anim) {
      const T = now - anim.t0, tr = anim.tr;
      const done = T >= tr.dur;
      if (done) anim = null;
      const t = ease(clamp(T / (tr.dur || 1)));
      // drift comes and goes with the arrival, not the last entrance, so a delayed shape can wait for a still slide
      const amp = lerp(driftAmp(tr.A), driftAmp(tr.B), done ? 1 : ease(clamp(T / (tr.settle || 1))));
      if (done || tr.mode === "cut") { local(tr.B.w, tr.B.h, driftAmp(tr.B), staticOf(tr.B), 0, tr.B, tr.B); renderTransition(staticOf(tr.B), 0); }
      else if (tr.mode === "camera") drawWorld(drifted(flyRect(rectOf(tr.A), rectOf(tr.B), T / tr.dur), amp, now));
      else { local(lerp(tr.A.w, tr.B.w, t), lerp(tr.A.h, tr.B.h, t), amp, tr, T, tr.A, tr.B); renderTransition(tr, T); }
      more = more || !done;
    } else {
      const s = scene.slides[idx];
      local(s.w, s.h, driftAmp(s), staticOf(s), 0, s, s);
      renderTransition(staticOf(s), 0);
    }
    ctx.restore();
    if (waiting && !anim && !ovAnim) swap();
    if (more) requestDraw();
  }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
    canvas.style.width = innerWidth + "px"; canvas.style.height = innerHeight + "px";
    requestDraw();
  }
  addEventListener("resize", resize);

  // ── HUD, keys, file loading ─────────────────────────────────────────────────
  let hudT;
  const stored = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
  let hudOn = !new URLSearchParams(location.search).has("nohud") && stored("excalideck.hud") !== "off";
  function hud(show) {
    const el = $("#hud");
    if (!scene) return;
    if (!hudOn) { el.classList.remove("show"); return; }
    const s = scene.slides[idx], set = settingsFor(idx, Math.max(0, idx - 1));
    const ov = [over.mode && `T: ${over.mode}`, over.appear && `A: ${over.appear}`, over.speed !== 1 && `S: ×${over.speed}`].filter(Boolean);
    el.innerHTML = `<b>${idx + 1}/${scene.slides.length}</b> ${esc(s.title)}` +
      (idx > 0 ? ` <span>· in: ${set.mode}${set.mode === "morph" || set.mode === "zoom" ? " + " + set.appear : ""}</span>` : "") +
      (ov.length ? ` <em>override ${ov.join(" · ")}</em>` : "");
    el.classList.add("show");
    clearTimeout(hudT);
    if (!ov.length) hudT = setTimeout(() => el.classList.remove("show"), 2200);
  }
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("show"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("show"), 1600); }
  const cycle = (list, v) => list[(list.indexOf(v) + 1) % list.length];

  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !scene) return;
    const k = e.key;
    if (k === "ArrowRight" || k === "PageDown" || k === "ArrowDown" || (k === " " && !e.shiftKey)) step(1);
    else if (k === "ArrowLeft" || k === "PageUp" || k === "ArrowUp" || k === "Backspace" || (k === " " && e.shiftKey)) step(-1);
    else if (k === "Home") go(0);
    else if (k === "End") go(scene.slides.length - 1);
    else if (/^[0-9]$/.test(k)) go((k === "0" ? 10 : +k) - 1);
    else if (k === "o" || k === "O" || k === "Escape") { if (overview) closeOverview(idx); else if (k !== "Escape") openOverview(); }
    else if (k === "t" || k === "T") { over.mode = cycle([null, ...TRANSITIONS], over.mode); toast(`transition: ${over.mode || "as named in each frame"}`); hud(true); }
    else if ((k === "a" || k === "A") && !e.shiftKey) toAgenda();
    else if (k === "a" || k === "A") { over.appear = cycle([null, ...APPEARS], over.appear); toast(`appear: ${over.appear || "as named in each frame"}`); hud(true); }
    else if (k === "s" || k === "S") { over.speed = cycle(SPEEDS, over.speed); toast(`speed ×${over.speed}${over.speed > 1 ? " (slow motion)" : ""}`); hud(true); }
    else if (k === "r" || k === "R") replay();
    else if (k === "f" || k === "F") document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    else if (k === "h" || k === "H" || k === "?") $("#help").hidden = !$("#help").hidden;
    else if (k === "l" || k === "L") $("#file").click();
    else if (k === "i" || k === "I") {
      hudOn = !hudOn; stored("excalideck.hud", hudOn ? "on" : "off");
      toast(`slide counter ${hudOn ? "on" : "off"}`); hud(true);
    }
    else if (k === "d" || k === "D") { driftOn = !driftOn; toast(`drift ${driftOn ? "on (slides tagged [drift])" : "off"}`); requestDraw(); }
    else return;
    e.preventDefault();
  });
  canvas.addEventListener("click", (e) => {
    if (!scene) return;
    if (overview) { // click a frame to fly there
      const v = overviewRect(), s = Math.min(canvas.width / v.w, canvas.height / v.h);
      const wx = (e.clientX * dpr - (canvas.width - v.w * s) / 2) / s + v.x, wy = (e.clientY * dpr - (canvas.height - v.h * s) / 2) / s + v.y;
      const hit = scene.slides.findIndex((sl) => wx >= sl.x && wx <= sl.x + sl.w && wy >= sl.y && wy <= sl.y + sl.h);
      if (hit >= 0) closeOverview(hit);
      return;
    }
    const to = e.shiftKey ? -1 : linkAt(e);
    if (to >= 0) { asideFrom = null; hereRun = null; go(to); return; }
    step(e.shiftKey ? -1 : 1);
  });
  // The slide a click here goes to (an agenda item goes to its section), or -1 for an ordinary click.
  function linkAt(e) {
    if (!scene || overview || ovAnim) return -1;
    const s = scene.slides[idx], v = drifted({ x: 0, y: 0, w: s.w, h: s.h }, driftAmp(s), performance.now());
    const k = Math.min(canvas.width / v.w, canvas.height / v.h);
    const x = (e.clientX * dpr - (canvas.width - v.w * k) / 2) / k + v.x, y = (e.clientY * dpr - (canvas.height - v.h * k) / 2) / k + v.y;
    if (x < 0 || y < 0 || x > s.w || y > s.h) return -1;
    const it = s.items.findLast((i) => i.goto && (i.op > 0) && x >= i.x && x <= i.x + i.w && y >= i.y && y <= i.y + i.h);
    const to = it ? scene.slides.findIndex((sl) => sl.id === it.goto) : -1;
    return to === idx ? -1 : to;
  }
  canvas.addEventListener("pointermove", (e) => { canvas.style.cursor = linkAt(e) >= 0 ? "pointer" : ""; });

  const params = new URLSearchParams(location.search);
  const STATIC = params.has("static"); // ?static&frame=N → no animation, no HUD (used by `excalideck render`)
  /** Read a deck. Throws, leaving what's on screen alone, if there isn't a slide in it. */
  async function readDeck(data) {
    await Promise.all(["Excalifont", "Virgil", '"Lilita One"'].map((f) => document.fonts.load(`20px ${f}`).catch(() => {})));
    const pics = [];
    const next = parseScene(data, { image: (id, f) => {
      if (!f) return null;
      const im = new Image();
      pics.push(new Promise((ok) => { im.onload = () => { requestDraw(); ok(); }; im.onerror = ok; }));
      im.src = f.dataURL; return im;
    } });
    if (!next.slides.length) throw new Error("there are no slides in it");
    return { next, pictures: Promise.all(pics) };
  }
  async function useData(data, name) {
    const { next } = await readDeck(data);
    measureCache.clear(); drawableCache.clear();
    scene = next; seen.clear(); asideFrom = null; hereRun = null; waiting = null;
    const h = parseInt(params.get("frame") || location.hash.slice(1), 10);
    idx = h > 0 ? clamp(h - 1, 0, scene.slides.length - 1) : 0;
    anim = null; ovAnim = null; overview = false;
    if (idx === 0 && !STATIC) { // build the first slide in from nothing
      const s0 = scene.slides[0], empty = { items: [], w: s0.w, h: s0.h, drift: s0.drift };
      anim = { tr: buildTransition(empty, s0, "morph", over.appear || s0.appear || "fade", (s0.speed || 1) * over.speed, s0.stagger), t0: performance.now() + 300, from: 0, to: 0 };
    }
    $("#drop").hidden = true;
    document.title = name || "excalideck";
    if (!STATIC) hud(true);
    requestDraw();
    readyResolve(scene.slides.length);
  }
  // The deck changed while it's playing. There may be an audience, so nothing says so, and nothing jumps: the new one is
  // shown once its pictures are in and whatever is moving has stopped, on the slide that was on screen.
  let waiting = null;
  async function update(data) {
    if (!scene) return useData(data, title); // it couldn't be read until now
    const { next, pictures } = await readDeck(data);
    await pictures;
    if (!following) return;
    waiting = next;
    if (!anim && !ovAnim) swap();
  }
  function swap() {
    const was = scene.slides, now = waiting.slides, to = followSlides(was, now), place = (i) => placeAfter(was, now, to, i);
    const at = place(idx), marked = !!was[idx]._items, shown = [...seen];
    measureCache.clear(); drawableCache.clear();
    scene = waiting; waiting = null;
    seen.clear(); for (const i of shown) if (to[i] >= 0) seen.add(to[i]);
    if (asideFrom != null) asideFrom = place(asideFrom);
    if (at !== idx) { idx = at; history.replaceState(null, "", `${location.search}#${idx + 1}`); }
    if (marked) liven(idx);
    if ($("#hud").classList.contains("show")) hud(true);
    requestDraw();
  }
  let readyResolve; const ready = new Promise((r) => (readyResolve = r));
  async function loadFile(file) {
    try { const data = JSON.parse(await file.text()); await useData(data, file.name); following = false; toast(`loaded ${file.name}`); }
    catch (err) { toast("couldn't read that file"); console.error(err); }
  }
  $("#file").addEventListener("change", (e) => e.target.files[0] && loadFile(e.target.files[0]));
  addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
  addEventListener("dragleave", () => document.body.classList.remove("dragging"));
  addEventListener("drop", (e) => { e.preventDefault(); document.body.classList.remove("dragging"); const f = e.dataTransfer.files[0]; if (f) loadFile(f); });

  resize();
  // ?deck=<id> is a deck in this page's store (src/store/); ?file=<url> is any .excalidraw it can fetch. The store is
  // imported only when it's needed: a page that only plays files doesn't have to carry it.
  const deckId = params.get("deck");
  const src = params.get("file") || deckId || "../examples/snapline/snapline.excalidraw";
  let lastText = "", store = null;
  const title = (() => { const last = src.split("/").pop(); try { return decodeURIComponent(last); } catch { return last; } })();
  const fetchDeck = async () => {
    if (src === deckId) return (store ??= await (await import("../src/store/index.js")).openStore()).scene(deckId);
    const r = await fetch(src, { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    return r.text();
  };
  // A deck that's playing follows its files, whoever changes them. The store says when a ?deck= has changed. A ?file= is
  // fetched every second, if the address says &watch (as `excalideck serve` does). Loading another file stops it.
  let following = !STATIC && (src === deckId || params.has("watch"));
  let checking = false, again = false, soonT = null;
  async function check() {
    if (checking) { again = true; return; }
    checking = true;
    do {
      again = false;
      try { const t = await fetchDeck(); if (following && t !== lastText) { lastText = t; await update(JSON.parse(t)); } }
      catch { /* half-written, or out of reach: the last good one stays up, and the next change is another go */ }
    } while (again && following);
    checking = false;
  }
  const soon = () => { soonT ??= setTimeout(() => { soonT = null; if (following) check(); }, 200); }; // several files are often written in a row
  fetchDeck().then((t) => { lastText = t; return useData(JSON.parse(t), title); })
    .catch(() => { $("#drop").hidden = false; readyResolve(0); })
    .then(() => {
      if (!following) return;
      if (src === deckId && store?.watch) store.watch(deckId, { changed: soon }); // it calls once on connecting, so nothing since the fetch is missed
      else setInterval(() => following && check(), 1000);
    });
  if (STATIC) document.body.classList.add("static");

  // Slide i, finished, as an image `width` px wide. Drawn on a canvas of its own, so the slide on screen is untouched.
  function thumb(i, width = 480) {
    const s = scene?.slides[i];
    if (!s) return null;
    const keep = [canvas, ctx, dpr];
    canvas = document.createElement("canvas"); canvas.width = width; canvas.height = Math.round((width * s.h) / s.w);
    ctx = canvas.getContext("2d"); dpr = 1;
    try {
      clear(); ctx.save(); setView({ x: 0, y: 0, w: s.w, h: s.h }); paintBars(staticOf(s), 0, s, s, s.w, s.h); clipTo(s.w, s.h);
      renderTransition(staticOf(s), 0); ctx.restore();
      return canvas.toDataURL("image/webp", 0.82);
    } finally { [canvas, ctx, dpr] = keep; }
  }

  // The timeline the player would build to go from slide `from` to slide `to` (from = -1: the first slide building
  // in), as plain data: which shapes pair up, how, and when each one moves. For tests that compare two decks' motion.
  function timeline(from, to) {
    const B = scene.slides[to], s = from < 0 ? { mode: "morph", appear: B.appear || "fade", speed: B.speed || 1, stagger: B.stagger } : settingsFor(to, from);
    const A = from < 0 ? { items: [], w: B.w, h: B.h } : scene.slides[from];
    const tr = buildTransition(A, B, s.mode, s.appear, s.speed, s.stagger);
    return { mode: tr.mode, dur: tr.dur, Z: tr.Z || null, pairs: (tr.pairs || []).map((p) => ({ a: p.a?.id ?? null, b: p.b?.id ?? null,
      spawn: p.spawn?.id ?? null, kind: p.kind, how: p.how ?? null, t0: p.t0, dur: p.dur, settled: !!p.settled, backdrop: !!p.backdrop,
      box: (({ x, y, w, h }) => [x, y, w, h])(p.sb || p.sa) })) };
  }
  // for tests: what this run has covered, and where the current slide's links are on the screen (CSS px)
  const run = () => ({ here: hereRun, from: asideFrom, marks: Object.fromEntries(cardOrder().map((c) => [c, markOf(c)])) });
  function links() {
    const s = scene.slides[idx], v = { x: 0, y: 0, w: s.w, h: s.h }, k = Math.min(canvas.width / v.w, canvas.height / v.h);
    const seenIds = new Set();
    return s.items.filter((i) => i.goto && i.op > 0).filter((i) => !seenIds.has(i.goto) && seenIds.add(i.goto)).map((i) => ({ goto: i.goto, to: scene.slides.findIndex((x) => x.id === i.goto),
      x: ((i.x + i.w / 2 - v.x) * k + (canvas.width - v.w * k) / 2) / dpr, y: ((i.y + i.h / 2 - v.y) * k + (canvas.height - v.h * k) / 2) / dpr }));
  }
  window.__deck = { go, ready, get idx() { return idx; }, get count() { return scene?.slides.length ?? 0; },
    get busy() { return !!anim || !!ovAnim; }, over, stats, thumb, timeline, run, links, get slides() { return scene?.slides.map((x) => ({ id: x.id, section: x.section, last: !!x.last, aside: !!x.aside, skip: x.skip, agenda: x.agenda })); } };
}
