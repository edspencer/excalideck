// The deck format's files, parsed into a deck model and printed back. Pure: it takes and returns { path: text }.
//
//   deck.exd            manifest: settings, the agenda's sections, and the slides in order (indentation = outline depth)
//   styles.exd          `style` and `component` definitions
//   slides/<slug>.exd   a picture (`slide …`) and its steps (`step …`), or the agenda's board (`board …`)
//   seeds.exd           optional: Rough.js seeds per slide and element, kept from a converted .excalidraw file
//
// Comments (# …) and blank lines are kept: each run of them belongs to the line after it (`pre`), and a run at the
// end of a file to the file (`tail`), so a file that's parsed and printed comes back as it was.
import { tokenize, parseTokens, parseElement, printElement, propTokens, TYPE, r2 } from "./format.js";

export const FORMAT_VERSION = 1;
const AGENDA = new Set(["overview", "focus", "zoom"]);
export const AGENDA_STYLES = ["camera", "one-by-one", "spotlight", "route", "cards", "drawing"];
const indentOf = (line) => line.match(/^ */)[0].length;
const isBlank = (line) => !line.trim() || /^\s*#(\s|$)/.test(line);
const linesOf = (text) => { const l = text.split("\n"); if (l.at(-1) === "") l.pop(); return l; };
/** Collects comment and blank lines, to hand to the next line that means something. */
function notes() {
  let held = [];
  return { hold: (line) => held.push(line), take: () => { const t = held; held = []; return t.length ? t : undefined; } };
}
const keep = (o, pre) => { if (pre) o.pre = pre; return o; };
const q = (s) => JSON.stringify(s);

/** A new, empty deck model. */
export function emptyDeck() {
  return { version: FORMAT_VERSION, size: [1600, 900], background: "#ffffff", styles: new Map(), components: new Map(),
    pictures: new Map(), board: null, agenda: null, order: [], seeds: new Map(), images: new Map() };
}

// ── parsing ──────────────────────────────────────────────────────────────────
/** Parse the deck's files ({ "deck.exd": text, "styles.exd": text, "slides/x.exd": text, … }) into a deck model. */
export function parseDeck(files) {
  const deck = emptyDeck();
  if (files["styles.exd"] != null) parseStyles(files["styles.exd"], deck);
  for (const [path, text] of Object.entries(files)) {
    const m = /^slides\/(.+)\.exd$/.exec(path);
    if (m) parsePictureFile(m[1], text, deck);
  }
  if (files["deck.exd"] == null) throw new Error("a deck needs a deck.exd");
  parseManifest(files["deck.exd"], deck);
  if (files["seeds.exd"] != null) parseSeeds(files["seeds.exd"], deck);
  return deck;
}

function where(file, n, e) { e.message = `${file}:${n + 1}: ${e.message}`; return e; }

/** A line inside a picture or component: an element, `use`, or a step operation (`+ …`, `~ id …`, `- id`). */
export function parseItem(line) {
  const t = line.trim();
  if (t.startsWith("+ ")) return { op: "add", item: parseItem(t.slice(2)) };
  if (t.startsWith("- ")) return { op: "remove", id: tokenize(t.slice(2))[0] };
  if (t.startsWith("~ ")) { const [id, ...rest] = tokenize(t.slice(2)); return { op: "change", id, f: parseTokens(rest) }; }
  if (t.startsWith("use ")) return parseUse(t);
  return parseElement(t);
}
function parseUse(t) {
  const [, comp, id, ...rest] = tokenize(t);
  if (!comp || !id) throw new Error(`use needs a component and an id: ${t}`);
  const u = { kind: "use", comp, id, x: 0, y: 0, over: {}, hide: [] };
  for (const tk of rest) {
    let m;
    if ((m = /^-(\S+)$/.exec(tk))) { u.hide.push(m[1]); continue; }
    if ((m = /^([\w.-]+?)\.(text|x|y|w|h|style|[A-Za-z][\w-]*)=(.*)$/.exec(tk))) { (u.over[m[1]] ??= []).push(`${m[2]}=${m[3]}`); continue; }
    if (tk[0] === "^") { u.after = tk.slice(1); continue; }
    const f = parseTokens([tk]);
    if (f.x != null) { u.x = f.x; u.y = f.y; } else if (f.w != null) { u.w = f.w; u.h = f.h; } else throw new Error(`don't understand "${tk}" on a use`);
  }
  return u;
}
/** `text="x"` style override tokens → the fields they set ({ text, x, style, p … }). */
export function overrideFields(tokens) {
  const f = parseTokens(tokens.map((tk) => {
    const m = /^(text|x|y|w|h|style)=(.*)$/.exec(tk);
    if (!m) return tk;
    if (m[1] === "text") return m[2];
    if (m[1] === "style") return "." + m[2];
    return tk; // x/y/w/h handled below
  }).filter((tk) => !/^[xywh]=/.test(tk)));
  for (const tk of tokens) { const m = /^([xywh])=(.*)$/.exec(tk); if (m) f[m[1]] = Number(m[2]); }
  return f;
}

function parseStyles(text, deck) {
  const lines = linesOf(text), nb = notes();
  let comp = null;
  lines.forEach((line, n) => {
    if (isBlank(line)) return nb.hold(line);
    try {
      if (comp && indentOf(line) > 0) { comp.items.push(keep(parseItem(line), nb.take())); return; }
      comp = null;
      const tk = tokenize(line);
      if (tk[0] === "style") {
        const [, name, ...rest] = tk;
        const st = keep({ name, kind: null, base: null, p: {} }, nb.take());
        if (rest[0] && TYPE[rest[0]]) st.kind = rest.shift();
        const f = parseTokens(rest);
        if (f.style) st.base = f.style;
        st.p = f.p;
        for (const k of Object.keys(st.p)) if (st.p[k] === undefined) delete st.p[k];
        deck.styles.set(name, st);
      } else if (tk[0] === "component") {
        const [, name, size] = tk, m = /^([\d.]+)x([\d.]+)$/.exec(size || "");
        comp = keep({ name, w: m ? +m[1] : null, h: m ? +m[2] : null, items: [] }, nb.take());
        deck.components.set(name, comp);
      } else throw new Error(`expected style or component, not "${tk[0]}"`);
    } catch (e) { throw where("styles.exd", n, e); }
  });
  deck.stylesTail = nb.take();
}

function header(tk) {
  const h = { title: null, tags: "" };
  for (const t of tk) {
    let m;
    if (t[0] === '"') h.title = JSON.parse(t);
    else if (t[0] === "[") h.tags = t.slice(1, -1).trim();
    else if ((m = /^size=([\d.]+)x([\d.]+)$/.exec(t))) h.size = [+m[1], +m[2]];
    else if ((m = /^from=(.+)$/.exec(t))) h.from = m[1];
    else throw new Error(`don't understand "${t}" in a slide header`);
  }
  return h;
}

function parsePictureFile(slug, text, deck) {
  const file = `slides/${slug}.exd`, lines = linesOf(text), nb = notes();
  let pic = null, cur = null;
  lines.forEach((line, n) => {
    if (isBlank(line)) return nb.hold(line);
    try {
      const tk = tokenize(line);
      if (tk[0] === "slide" || tk[0] === "board") {
        if (pic) throw new Error("only one slide or board per file (use step for build-ups)");
        pic = keep({ slug, board: tk[0] === "board", ...header(tk.slice(1)), items: [], steps: [], variants: [] }, nb.take());
        cur = pic.items;
        if (pic.board) deck.board = pic; else deck.pictures.set(slug, pic);
      } else if (tk[0] === "step") {
        if (!pic || pic.board) throw new Error("step before slide");
        const st = keep({ ...header(tk.slice(1)), ops: [] }, nb.take());
        pic.steps.push(st); cur = st.ops;
      } else if (tk[0] === "timing") {
        if (!pic || pic.board) throw new Error("timing belongs to a slide or a step");
        const head = cur === pic.items ? pic : pic.steps.at(-1);
        if (head.timing) throw new Error("one timing line per slide or step");
        head.timing = keep(parseTiming(tk.slice(1)), nb.take());
      } else if (tk[0] === "visited" || tk[0] === "current") {
        if (!pic?.board) throw new Error(`${tk[0]} lines belong in the agenda's board`);
        pic.variants.push(keep({ state: tk[0], id: tk[1], f: parseTokens(tk.slice(2)) }, nb.take()));
      } else {
        if (!pic) throw new Error("a slide file starts with `slide \"Title\"`");
        cur.push(keep(parseItem(line), nb.take()));
      }
    } catch (e) { throw where(file, n, e); }
  });
  if (!pic) throw new Error(`${file}: empty`);
  const tail = nb.take(); if (tail) pic.tail = tail;
}

/**
 * `timing within=0.5 between=1 title | web api | a1`: the order things arrive on a slide or step, in groups (`|`),
 * spaced `within` seconds apart in a group and `between` seconds from one group to the next. Stored once, here.
 */
export function parseTiming(tk) {
  const t = { within: 0.5, between: 1, groups: [[]] };
  for (const x of tk) {
    let m;
    if (x === "|") { if (t.groups.at(-1).length) t.groups.push([]); }
    else if ((m = /^(within|between)=(\d*\.?\d+)$/.exec(x))) t[m[1]] = Number(m[2]);
    else if (/^[^=\s"]+$/.test(x)) t.groups.at(-1).push(x);
    else throw new Error(`don't understand "${x}" in timing`);
  }
  if (!t.groups.at(-1).length) t.groups.pop();
  return t;
}
export const timingLine = (t) => `timing within=${t.within} between=${t.between}${t.groups.length ? " " + t.groups.map((g) => g.join(" ")).join(" | ") : ""}`;

function parseManifest(text, deck) {
  const lines = linesOf(text), nb = notes();
  let inAgenda = false;
  deck.pre = {};
  lines.forEach((line, n) => {
    if (isBlank(line)) return nb.hold(line);
    try {
      const tk = tokenize(line), ind = indentOf(line);
      if (inAgenda && ind > 0 && tk[0] === "section") {
        const [, id, ...rest] = tk, s = keep({ id, card: null, title: null }, nb.take());
        for (const t of rest) {
          if (t[0] === '"') s.title = JSON.parse(t); else if (t.startsWith("card=")) s.card = t.slice(5);
          else if (t.startsWith("picture=")) s.picture = t.slice(8);
          else if (/^return=(yes|no)$/.test(t)) s.ret = t.slice(7);
          else if (t === "off" || t === "skip") s[t] = true;
          else throw new Error(`don't understand "${t}" on a section`);
        }
        deck.agenda.sections.push(s); return;
      }
      if (inAgenda && ind > 0 && !deck.agenda.legacy && ["walk", "return", "route", "board", "background", "footer"].includes(tk[0])) {
        const ag = deck.agenda, p = nb.take(); if (p) (ag.pres ??= {})[tk[0]] = p;
        if (tk[0] === "walk") ag.walk = tk.length > 1 ? tk.slice(1) : "all";
        else if (tk[0] === "return") { if (!["auto", "always", "never"].includes(tk[1])) throw new Error("return is auto, always or never"); if (tk[1] !== "auto") ag.ret = tk[1]; }
        else if (tk[0] === "route") { if (tk[1] !== "even") throw new Error("route takes one word: even"); ag.even = true; }
        else if (tk[0] === "background") { if (!/^#[0-9a-f]{6}$/i.test(tk[1])) throw new Error("the agenda's background is a colour like #1d3a5f"); ag.background = tk[1]; }
        else if (tk[0] === "footer") { if (tk[1]?.[0] !== '"') throw new Error('footer takes a line of text in quotes'); ag.footer = JSON.parse(tk[1]); }
        else ag.board = tk[1];
        return;
      }
      inAgenda = false;
      // the deck's name: `title "…"` (a slide can be called title, but its line never has a quoted string after it)
      const isTitle = ind === 0 && tk[0] === "title" && tk.length === 2 && tk[1][0] === '"';
      if (ind === 0 && (isTitle || ["excalideck", "size", "background"].includes(tk[0]))) { const p = nb.take(); if (p) deck.pre[isTitle ? "title" : tk[0]] = p; }
      if (isTitle) { deck.title = JSON.parse(tk[1]); return; }
      if (ind === 0 && tk[0] === "excalideck") { deck.version = Number(tk[1]); if (deck.version > FORMAT_VERSION) throw new Error(`made by a newer excalideck (format ${tk[1]})`); return; }
      if (ind === 0 && tk[0] === "size") { const m = /^([\d.]+)x([\d.]+)$/.exec(tk[1]); deck.size = [+m[1], +m[2]]; return; }
      if (ind === 0 && tk[0] === "background") { deck.background = tk[1][0] === '"' ? JSON.parse(tk[1]) : tk[1]; return; }
      // `dismissed "…"`: something that repeats and was turned down as a component, so the editor stops suggesting it
      if (ind === 0 && tk[0] === "dismissed" && tk.length === 2 && tk[1][0] === '"') { (deck.dismissed ??= []).push(keep({ key: JSON.parse(tk[1]) }, nb.take())); return; }
      if (ind === 0 && tk[0] === "agenda") {
        // `agenda <style> ["title"]`, or the older `agenda <board>` whose slides are listed by hand
        const style = AGENDA_STYLES.includes(tk[1]) || tk.length === 1 ? tk[1] ?? "spotlight" : null;
        deck.agenda = keep(style ? { style, legacy: false, sections: [], ...(tk[2] ? { title: JSON.parse(tk[2]) } : {}) } : { board: tk[1], style: "drawing", legacy: true, sections: [] }, nb.take());
        inAgenda = true; return;
      }
      if (ind % 2) throw new Error("indent the outline by two spaces per level");
      const entry = keep({ depth: ind / 2, ref: null, agenda: null, series: null, tags: null, mark: null, title: null }, nb.take());
      let rest;
      if (tk[0] === "section" && deck.agenda && !deck.agenda.legacy && tk.length === 2) {
        entry.agenda = { kind: "section", section: tk[1] }; rest = [];
      } else if (AGENDA.has(tk[0])) {
        if (deck.agenda && !deck.agenda.legacy) throw new Error(`${tk[0]}: with a built-in agenda style, its slides are made for you (start a section with "section <id>")`);
        entry.agenda = { kind: tk[0], section: tk[0] === "overview" ? null : tk[1] };
        rest = tk.slice(tk[0] === "overview" ? 1 : 2);
      } else { entry.ref = tk[0]; rest = tk.slice(1); }
      for (const t of rest) {
        let m;
        if (t[0] === "[") entry.tags = t.slice(1, -1).trim();
        else if (t[0] === '"' && entry.agenda) entry.title = JSON.parse(t);
        else if ((m = /^series=(.+)$/.exec(t))) entry.series = m[1][0] === '"' ? JSON.parse(m[1]) : m[1];
        else if (t === "mark" || t === "nomark") entry.mark = t === "mark";
        else if ((m = /^view=(.+)$/.exec(t))) entry.view = m[1].split(",").map(Number);
        else throw new Error(`don't understand "${t}"`);
      }
      deck.order.push(entry);
    } catch (e) { throw where("deck.exd", n, e); }
  });
  const tail = nb.take(); if (tail) deck.manifestTail = tail;
}

function parseSeeds(text, deck) {
  for (const line of text.split("\n")) {
    if (isBlank(line)) continue;
    const [key, ...pairs] = line.trim().split(/\s+/), m = new Map();
    for (const p of pairs) { const i = p.lastIndexOf("="), [seed, z] = p.slice(i + 1).split(":"); m.set(p.slice(0, i), z != null ? { seed: Number(seed), z: Number(z) } : Number(seed)); }
    deck.seeds.set(key, m);
  }
}

// ── printing ─────────────────────────────────────────────────────────────────
const tagsOf = (t) => (t ? ` [${t}]` : "");
const headerLine = (word, h) => `${word}${h.title != null ? " " + q(h.title) : ""}${tagsOf(h.tags)}${h.size ? ` size=${h.size[0]}x${h.size[1]}` : ""}${h.from ? ` from=${h.from}` : ""}`;

/** One item (element, use, or step operation) as a line. */
export function printItem(it) {
  if (it.op === "add") return "+ " + printItem(it.item) + (it.item.after !== undefined && it.item.kind !== "use" ? "" : "");
  if (it.op === "remove") return `- ${it.id}`;
  if (it.op === "change") return `~ ${it.id} ${changeTokens(it.f).join(" ")}`.trimEnd();
  if (it.kind === "use") {
    const t = ["use", it.comp, it.id, `${it.x},${it.y}`];
    if (it.w != null) t.push(`${it.w}x${it.h}`);
    for (const [part, toks] of Object.entries(it.over)) for (const tk of toks) t.push(`${part}.${tk}`);
    for (const h of it.hide) t.push("-" + h);
    if (it.after !== undefined) t.push("^" + it.after);
    return t.join(" ");
  }
  return printElement(it) + (it.after !== undefined ? " ^" + it.after : "");
}
/** Tokens for the fields a `~` line changes. */
export function changeTokens(f, kind = "rect") {
  const t = [];
  if (f.text !== undefined) t.push(q(f.text));
  if (f.style !== undefined) t.push("." + f.style);
  if (f.x !== undefined) t.push(`${r(f.x)},${r(f.y)}`);
  if (f.w !== undefined) t.push(`${r(f.w)}x${r(f.h)}`);
  t.push(...propTokens(kind, f.p || {}, true));
  if (f.extras !== undefined) t.push(JSON.stringify(f.extras));
  if (f.lextras !== undefined) t.push("t" + JSON.stringify(f.lextras));
  if (f.after !== undefined) t.push("^" + f.after);
  return t;
}
const r = (v) => String(r2(v));

/** Print a deck model as its files: { path: text }. */
export function printDeck(deck, notes = {}) {
  const out = {}, pre = deck.pre || {};
  const m = [...(pre.excalideck || []), `excalideck ${deck.version}`];
  if (deck.title != null) m.push(...(pre.title || []), `title ${q(deck.title)}`);
  m.push(...(pre.size || []), `size ${deck.size[0]}x${deck.size[1]}`, ...(pre.background || []), `background ${deck.background}`);
  for (const x of deck.dismissed ?? []) m.push(...(x.pre || []), `dismissed ${q(x.key)}`);
  if (deck.agenda) {
    const ag = deck.agenda, P = (k) => ag.pres?.[k] || [];
    if (ag.legacy) m.push(...(ag.pre || [""]), `agenda ${ag.board}`);
    else {
      m.push(...(ag.pre || [""]), `agenda ${ag.style}${ag.title != null ? " " + q(ag.title) : ""}`);
      if (ag.walk) m.push(...P("walk"), `  walk${ag.walk === "all" ? "" : " " + ag.walk.join(" ")}`);
      if (ag.ret && ag.ret !== "auto") m.push(...P("return"), `  return ${ag.ret}`);
      if (ag.even) m.push(...P("route"), "  route even");
      if (ag.background) m.push(...P("background"), `  background ${ag.background}`);
      if (ag.footer) m.push(...P("footer"), `  footer ${q(ag.footer)}`);
      if (ag.board) m.push(...P("board"), `  board ${ag.board}`);
    }
    for (const s of ag.sections) m.push(...(s.pre || []), `  section ${s.id}${s.card ? ` card=${s.card}` : ""}${s.title != null ? " " + q(s.title) : ""}${s.picture ? ` picture=${s.picture}` : ""}${s.ret ? ` return=${s.ret}` : ""}${s.off ? " off" : ""}${s.skip ? " skip" : ""}`);
  }
  if (!deck.order.length && !deck.manifestTail) m.push("");
  deck.order.forEach((e, i) => {
    const head = e.agenda ? (e.agenda.section ? `${e.agenda.kind} ${e.agenda.section}` : e.agenda.kind) : e.ref;
    m.push(...(e.pre || (i === 0 ? [""] : [])), `${"  ".repeat(e.depth)}${head}${e.title != null ? " " + q(e.title) : ""}${tagsOf(e.tags)}${e.series ? ` series=${e.series}` : ""}${e.mark != null ? (e.mark ? " mark" : " nomark") : ""}${e.view ? ` view=${e.view.join(",")}` : ""}`);
  });
  m.push(...(deck.manifestTail || []));
  out["deck.exd"] = m.join("\n") + "\n";
  if (deck.styles.size || deck.components.size) {
    const s = [];
    if (notes.styles) s.push(...notes.styles.map((l) => "# " + l), "");
    for (const st of deck.styles.values()) s.push(...(st.pre || []), `style ${st.name}${st.kind ? " " + st.kind : ""}${st.base ? " ." + st.base : ""} ${propTokens(st.kind || "rect", st.p).join(" ")}`.trimEnd());
    for (const c of deck.components.values()) {
      s.push(...(c.pre || [""]), `component ${c.name}${c.w != null ? ` ${c.w}x${c.h}` : ""}`);
      for (const it of c.items) s.push(...(it.pre || []), "  " + printItem(it));
    }
    s.push(...(deck.stylesTail || []));
    out["styles.exd"] = s.join("\n") + "\n";
  }
  for (const pic of [...deck.pictures.values(), ...(deck.board ? [deck.board] : [])]) {
    const l = [...(pic.pre || []), headerLine(pic.board ? "board" : "slide", pic)];
    if (pic.timing) l.push(...(pic.timing.pre || []), timingLine(pic.timing));
    for (const it of pic.items) l.push(...(it.pre || []), printItem(it));
    for (const v of pic.variants || []) l.push(...(v.pre || []), `${v.state} ${v.id} ${changeTokens(v.f).join(" ")}`);
    for (const st of pic.steps || []) { l.push(...(st.pre || [""]), headerLine("step", st)); if (st.timing) l.push(...(st.timing.pre || []), timingLine(st.timing)); for (const op of st.ops) l.push(...(op.pre || []), printItem(op)); }
    l.push(...(pic.tail || []));
    out[`slides/${pic.slug}.exd`] = l.join("\n") + "\n";
  }
  if (deck.seeds.size) {
    const l = ["# Kept from the original .excalidraw file, so converted slides look and move exactly as they did:",
      "# id=seed is the element's Rough.js seed; :z is where it sat in the old file, which decided how a shape leaving",
      "# a slide stacks against one arriving. Delete a line (or the file) and those elements use one seed made from their",
      "# id, the same on every slide, and stack in deck order."];
    for (const [key, m2] of deck.seeds) if (m2.size) l.push(`${key} ${[...m2].map(([id, s]) => `${id}=${typeof s === "object" ? `${s.seed}:${s.z}` : s}`).join(" ")}`);
    out["seeds.exd"] = l.join("\n") + "\n";
  }
  return out;
}
