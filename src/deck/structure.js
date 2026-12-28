// The talk's structure: slides and sections in the manifest (deck.exd), and the slide files they name. Pure: each
// operation takes a deck and returns a new one (the old one is untouched), changing as few lines as it can.
//
// A row of the slide list is one or more consecutive manifest lines (a slide and its steps, or a series). A block is
// a row and everything nested under it: the lines after it that are deeper. Moving or indenting a row takes its block.
// A section is a `zoom <section>` line at the top level, with the slides under it, and a card on the agenda's board.
import { cloneDeck } from "./edit.js";
import { isSectionStart } from "./agenda.js";
import { parseRef } from "./compile.js";

const refOf = (slug, step) => (step > 1 ? `${slug}:${step}` : slug);
const isSection = isSectionStart;
export function slugify(s, max = 28) {
  return String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");
}
function uniq(base, taken) { let id = base, n = 2; while (taken(id)) id = `${base}-${n++}`; return id; }
const slugTaken = (d) => (s) => d.pictures.has(s) || d.board?.slug === s;

/** The end (exclusive) of the block that starts at `start` and whose row ends at `rowEnd`: what's nested under it.
 * A section's block is its slides: up to the next section, or a return to the agenda at the top level. */
export function blockEnd(order, start, rowEnd = start + 1) {
  const top = order[start], depth = top.depth;
  let j = rowEnd;
  if (isSection(top)) { while (j < order.length && !isSection(order[j]) && !(order[j].agenda && order[j].depth === 0)) j++; return j; }
  while (j < order.length && order[j].depth > depth && !(isSection(order[j]))) j++;
  return j;
}
/** Put a section's line in the agenda where its zoom line now is among the others. */
function placeSectionLine(d, id) {
  const list = d.agenda.sections, i = list.findIndex((s) => s.id === id); if (i < 0) return;
  const [me] = list.splice(i, 1), zooms = d.order.filter(isSection).map((e) => e.agenda.section), k = zooms.indexOf(id);
  const prev = zooms.slice(0, k).reverse().find((x) => list.some((s) => s.id === x)), next = zooms.slice(k + 1).find((x) => list.some((s) => s.id === x));
  const at = prev ? list.findIndex((s) => s.id === prev) + 1 : next ? list.findIndex((s) => s.id === next) : i;
  list.splice(at, 0, me);
}

// ── the seeds of generated agenda slides are keyed by how many of the same kind came before ("@overview.2"), so a
// change to the order moves them with their lines ──
const agendaKey = (e, n) => `@${e.agenda.kind}${e.agenda.section ? "." + e.agenda.section : ""}${n > 1 ? "." + n : ""}`;
function agendaKeys(order) {
  const seen = new Map();
  return order.map((e) => {
    if (!e.agenda) return null;
    const b = agendaKey(e, 1), n = (seen.get(b) || 0) + 1; seen.set(b, n);
    return agendaKey(e, n);
  });
}
/** Run fn on a copy of the deck, then move agenda slides' seeds to wherever their lines went. */
function edit(deck, fn) {
  const d = cloneDeck(deck), before = agendaKeys(d.order), tag = new Map(d.order.map((e, i) => [e, before[i]]));
  const out = fn(d) ?? {};
  const after = agendaKeys(d.order), had = new Set(before.filter(Boolean));
  const next = new Map();
  d.order.forEach((e, i) => { const k = tag.get(e); if (after[i] && k && d.seeds.has(k)) next.set(after[i], d.seeds.get(k)); });
  const seeds = new Map();
  for (const [k, v] of d.seeds) {
    if (!k.startsWith("@") || !had.has(k)) seeds.set(k, v); // a slide's, or one no line had: as it was
    else if (next.has(k)) { seeds.set(k, next.get(k)); next.delete(k); }
  }
  for (const [k, v] of next) seeds.set(k, v);
  d.seeds = seeds;
  return { deck: d, ...out };
}

/** Pictures named nowhere in the manifest and not started from by another slide: their files go, with their seeds. */
function dropUnused(d, slugs) {
  const gone = [];
  for (const slug of slugs) {
    if (!d.pictures.has(slug)) continue;
    if (d.order.some((e) => e.ref && parseRef(e.ref)[0] === slug)) continue;
    if ([...d.pictures.values()].some((p) => p.from && parseRef(p.from)[0] === slug)) continue;
    d.pictures.delete(slug);
    for (const k of [...d.seeds.keys()]) if (k === slug || k.startsWith(slug + ":")) d.seeds.delete(k);
    gone.push(slug);
  }
  return gone;
}
/** Slides outside these lines that start from= one of these pictures: they'd lose what they start from. */
function startersOf(d, slugs, inside = new Set()) {
  const out = [];
  for (const [s, p] of d.pictures) if (p.from && slugs.has(parseRef(p.from)[0]) && !slugs.has(s) && !inside.has(s)) out.push(s);
  return out;
}

/** A new slide, with a title, at manifest index `at` and outline depth `depth`. */
export function addSlide(deck, { at, depth = 1, title = "New slide" }) {
  return edit(deck, (d) => {
    const slug = uniq(slugify(title) || "slide", slugTaken(d));
    d.pictures.set(slug, { slug, board: false, title, tags: "", items: [{ kind: "text", id: "title", text: title, x: 64, y: 44, p: { fs: 48 } }], steps: [], variants: [] });
    d.order.splice(at, 0, { depth, ref: slug, agenda: null, series: null, tags: null, mark: null, title: null });
    return { slug, ref: slug };
  });
}

/** A copy of the lines [start, end) and the slides they name, just after them. Steps, from= and series stay linked
 * inside the copy; seeds are copied, so the copy looks exactly the same. */
export function duplicateBlock(deck, start, end) {
  return edit(deck, (d) => {
    const lines = d.order.slice(start, end).filter((e) => e.ref);
    const slugs = [...new Set(lines.map((e) => parseRef(e.ref)[0]))], map = new Map();
    for (const s of slugs) map.set(s, uniq(`${s}-copy`, (x) => slugTaken(d)(x) || [...map.values()].includes(x)));
    const series = new Map();
    for (const e of lines) if (e.series && !series.has(e.series)) series.set(e.series, uniq(`${e.series}-copy`, (x) => d.order.some((o) => o.series === x) || [...series.values()].includes(x)));
    for (const s of slugs) {
      const p = structuredClone(d.pictures.get(s)); p.slug = map.get(s); delete p.pre;
      if (p.from) { const [fs, fst] = parseRef(p.from); if (map.has(fs)) p.from = refOf(map.get(fs), fst); }
      d.pictures.set(p.slug, p);
      for (const [k, v] of [...d.seeds]) { const [ks, kst] = parseRef(k); if (!k.startsWith("@") && ks === s) d.seeds.set(refOf(p.slug, kst), new Map(v)); }
    }
    const copies = d.order.slice(start, end).filter((e) => e.ref).map((e) => {
      const [s, st] = parseRef(e.ref), c = { ...structuredClone(e), ref: refOf(map.get(s), st) };
      delete c.pre; if (c.series) c.series = series.get(c.series);
      return c;
    });
    d.order.splice(end, 0, ...copies);
    return { refs: copies.map((c) => c.ref), at: end };
  });
}

/** Delete the lines [start, rowEnd) (a row); what was nested under it moves up a level. The slide files go too,
 * unless another line still names them. */
export function deleteRow(deck, start, rowEnd) {
  const lines = deck.order.slice(start, rowEnd);
  if (lines.some((e) => !e.ref)) throw new Error("that's made from the agenda: change it on the agenda page");
  const slugs = new Set(lines.map((e) => parseRef(e.ref)[0]));
  const stillNamed = (s) => deck.order.some((e, i) => (i < start || i >= rowEnd) && e.ref && parseRef(e.ref)[0] === s);
  const starters = startersOf(deck, new Set([...slugs].filter((s) => !stillNamed(s))));
  if (starters.length) throw new Error(`${starters.map((s) => `“${deck.pictures.get(s).title ?? s}”`).join(", ")} start${starters.length === 1 ? "s" : ""} from this slide (from=), so it can't go: delete or change ${starters.length === 1 ? "that" : "those"} first`);
  return edit(deck, (d) => {
    const end = blockEnd(d.order, start, rowEnd), depth = d.order[start].depth;
    for (let j = rowEnd; j < end; j++) d.order[j].depth = Math.max(depth, d.order[j].depth - 1);
    d.order.splice(start, rowEnd - start);
    return { gone: dropUnused(d, slugs), moved: end - rowEnd };
  });
}

/** Rename a slide: its title line. The file, its id and every link to it stay as they are. */
export function renameSlide(deck, slug, title) {
  return edit(deck, (d) => { const p = d.pictures.get(slug); if (!p) throw new Error(`no slide "${slug}"`); p.title = title; });
}
/** Rename a section: its line in the agenda, its zoom line's title if it has one, and its card if it says the old name. */
export function renameSection(deck, id, title) {
  return edit(deck, (d) => {
    const s = d.agenda?.sections.find((x) => x.id === id); if (!s) throw new Error(`no section "${id}"`);
    const old = s.title; s.title = title;
    for (const e of d.order) if (e.agenda?.section === id && e.title === old) e.title = null; // it said the same: now the section says it
    const card = d.board?.items.find((e) => e.id === s.card);
    if (card && card.text != null && old != null && card.text.replace(/\s+/g, " ").trim() === old.replace(/\s+/g, " ").trim()) card.text = title;
  });
}

/** Move the block [start, end) to before line `to` (an index in the order as it is), with its top line at `depth`. */
export function moveBlock(deck, start, end, to, depth) {
  if (to >= start && to <= end) return { deck, moved: false };
  return edit(deck, (d) => {
    const block = d.order.splice(start, end - start), at = to > start ? to - block.length : to;
    const delta = depth - block[0].depth;
    if (delta) for (const e of block) e.depth = Math.max(0, e.depth + delta);
    d.order.splice(at, 0, ...block);
    if (isSection(block[0]) && d.agenda) placeSectionLine(d, block[0].agenda.section); // the agenda lists sections in the talk's order
    return { moved: true, at };
  });
}
/** Indent or outdent the block [start, end) by `delta` levels. */
export function shiftBlock(deck, start, end, delta) {
  return edit(deck, (d) => { for (let j = start; j < end; j++) d.order[j].depth += delta; });
}
/** How far a row can go: [shallowest, deepest] for its top line, so it always sits under something. */
export function depthRange(order, start) {
  let sec = -1; for (let j = start - 1; j >= 0; j--) if (isSection(order[j])) { sec = j; break; }
  const min = sec >= 0 && order[start].depth >= 1 ? 1 : 0, prev = order[start - 1];
  const max = !prev || isSection(prev) ? min : prev.agenda ? Math.max(min, prev.depth) : prev.depth + 1;
  return [min, Math.max(min, max)];
}

/** A new section starting at line `at`: a line in the agenda, a card on the board, and its `zoom` line. */
export function addSection(deck, { at, title = "New section" }) {
  if (!deck.agenda || deck.agenda.legacy === false || !deck.board) return edit(deck, (d) => { // an agenda made from settings: just the section
    d.agenda ??= { style: "spotlight", legacy: false, sections: [] };
    const id = uniq(slugify(title, 20) || "section", (x) => d.agenda.sections.some((s) => s.id === x));
    d.agenda.sections.push({ id, title });
    d.order.splice(at, 0, { depth: 0, ref: null, agenda: { kind: "section", section: id }, series: null, tags: null, mark: null, title: null });
    placeSectionLine(d, id);
    return { id };
  });
  return edit(deck, (d) => {
    const id = uniq(slugify(title, 20) || "section", (x) => d.agenda.sections.some((s) => s.id === x));
    // its card: like the last card, below the others
    const cards = d.agenda.sections.map((s) => d.board.items.find((e) => e.id === s.card)).filter(Boolean);
    const like = cards.at(-1), cardId = uniq(slugify(title) || "card", (x) => d.board.items.some((e) => e.id === x));
    const card = like ? { ...structuredClone(like), id: cardId, text: title } : { kind: "rect", id: cardId, text: title, x: 100, y: 100, w: 400, h: 200, p: {} };
    delete card.pre;
    if (like) { const bottom = Math.max(...cards.map((c) => c.y + (c.h ?? 0))); card.x = cards[0].x; card.y = Math.min(bottom + 16, (d.board.size ?? d.size)[1] - (card.h ?? 0)); }
    card.p = { ...card.p, section: id };
    if (card.p.key) card.p.key = `board card ${id}`;
    if (card.p.order != null) card.p.order = Math.max(0, ...cards.map((c) => c.p.order ?? 0)) + 1;
    const last = d.board.items.lastIndexOf(like);
    d.board.items.splice(last >= 0 ? last + 1 : d.board.items.length, 0, card);
    d.agenda.sections.push({ id, card: cardId, title });
    d.order.splice(at, 0, { depth: 0, ref: null, agenda: { kind: "zoom", section: id }, series: null, tags: null, mark: null, title: null });
    placeSectionLine(d, id);
    return { id };
  });
}
/**
 * Delete a section: its agenda line, its card, and every agenda slide about it. Its slides go too (`slides: "delete"`),
 * or stay where they are and join the section before (`slides: "keep"`).
 */
export function deleteSection(deck, id, { slides = "keep" } = {}) {
  const start = deck.order.findIndex((e) => isSection(e) && e.agenda.section === id);
  const end = start < 0 ? start : blockEnd(deck.order, start);
  const own = start < 0 ? [] : deck.order.slice(start + 1, end).filter((e) => e.ref);
  const slugs = new Set(own.map((e) => parseRef(e.ref)[0]));
  if (slides === "delete") {
    const outside = (s) => deck.order.some((e, i) => (i < start || i >= end) && e.ref && parseRef(e.ref)[0] === s);
    const starters = startersOf(deck, new Set([...slugs].filter((s) => !outside(s))));
    if (starters.length) throw new Error(`${starters.map((s) => `“${deck.pictures.get(s).title ?? s}”`).join(", ")} start${starters.length === 1 ? "s" : ""} from a slide in this section (from=): move or change ${starters.length === 1 ? "it" : "them"} first`);
  }
  return edit(deck, (d) => {
    const s = d.agenda.sections.find((x) => x.id === id);
    if (start >= 0) {
      if (slides === "delete") d.order.splice(start, end - start);
      else {
        // the slides stay and join the section before. Its way back to the agenda (the line just before this
        // section) moves to the end of them, unless this section had its own.
        const before = d.order[start - 1], back = before?.agenda && !isSection(before) && before.depth > 0 ? before : null;
        d.order.splice(start, 1);
        if (back) {
          let j = d.order.indexOf(back) + 1; while (j < d.order.length && !isSection(d.order[j])) j++;
          const last = d.order[j - 1];
          if (last !== back) {
            d.order.splice(d.order.indexOf(back), 1);
            if (!(last.agenda && last.depth > 0)) d.order.splice(j - 1, 0, back);
          }
        }
      }
    }
    // every other agenda slide about it
    d.order = d.order.filter((e) => e.agenda?.section !== id);
    d.agenda.sections = d.agenda.sections.filter((x) => x.id !== id);
    if (s && d.board) {
      const ids = new Set(d.board.items.filter((e) => e.id === s.card || e.p?.section === id).map((e) => e.id));
      d.board.items = d.board.items.filter((e) => !ids.has(e.id));
      d.board.variants = (d.board.variants || []).filter((v) => !ids.has(v.id));
    }
    return { gone: slides === "delete" ? dropUnused(d, slugs) : [] };
  });
}

/**
 * A new slide holding these shapes (format elements, as fromScene gives them), at line `at`: the way out when a
 * change can't be saved where it was made. Shapes from components or earlier steps become plain lines of their own.
 * `seeds` (id → seed) keeps their hand-drawn look.
 */
export function slideFrom(deck, { at, depth = 1, title, elements, seeds, size }) {
  return edit(deck, (d) => {
    const slug = uniq(slugify(title) || "slide", slugTaken(d)), used = new Set(), ren = new Map();
    for (const e of elements) { const id = uniq(slugify(e.id.replace(/\./g, "-"), 40) || e.kind, (x) => used.has(x)); used.add(id); ren.set(e.id, id); }
    const items = elements.map((e) => {
      const it = structuredClone(e); it.id = ren.get(e.id); delete it.after; delete it.pre; delete it.r; delete it.part; delete it.inherited;
      for (const k of ["from", "to"]) if (it.p?.[k]) { const [id, rest] = String(it.p[k]).split("@"); it.p[k] = ren.has(id) ? ren.get(id) + (rest ? "@" + rest : "") : undefined; if (it.p[k] === undefined) delete it.p[k]; }
      return it;
    });
    d.pictures.set(slug, { slug, board: false, title, tags: "", ...(size ? { size } : {}), items, steps: [], variants: [] });
    d.order.splice(at, 0, { depth, ref: slug, agenda: null, series: null, tags: null, mark: null, title: null });
    if (seeds?.size) d.seeds.set(slug, new Map([...seeds].filter(([id]) => ren.has(id)).map(([id, v]) => [ren.get(id), v])));
    return { slug, ref: slug };
  });
}
