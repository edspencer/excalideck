// The slide list, worked out from the manifest (deck.order) every time it's drawn. Nothing here is stored.
//
//   agenda   the run of generated agenda slides at the start of the talk (the walk-through), and the board they
//            come from
//   section  where a section starts (`section <id>`, or `zoom <id>` in a hand-arranged agenda): its title card
//   slide    one slide as the talk shows it, with its build steps: consecutive lines `slug`, `slug:2`, … are one
//            row, and so is a run of lines with the same `series=` (slides that build one picture, each its own file)
//   return   a generated agenda slide inside a section: the talk goes back to the agenda there
import { parseRef } from "../../src/deck/compile.js";
import { blockEnd } from "../../src/deck/structure.js";
import { isSectionStart } from "../../src/deck/agenda.js";

export const refOf = (slug, step) => (step > 1 ? `${slug}:${step}` : slug);

/**
 * Rows: { kind, id, title, level, entries: [order index], start, end (its block's end), slug?, strip?, steps?, section? }.
 * A slide row's `strip` is its steps in order: { slug, step, ref, i } (i is the manifest line, or -1 for a step the
 * talk doesn't show).
 */
export function outline(deck, slides) {
  const rows = [], order = deck.order, titleOf = (i) => slides?.[i]?.title;
  let i = 0;
  // the agenda's walk-through: generated slides before the first section
  const lead = [];
  while (i < order.length && order[i].agenda && !isSectionStart(order[i])) lead.push(i++);
  if (deck.agenda || lead.length) rows.push({ kind: "agenda", id: "agenda", title: "Agenda", level: 0, entries: lead, slug: deck.board?.slug ?? null });
  for (; i < order.length; i++) {
    const e = order[i];
    if (isSectionStart(e)) {
      const sec = deck.agenda?.sections.find((s) => s.id === e.agenda.section);
      rows.push({ kind: "section", id: `section:${e.agenda.section}`, title: e.title ?? sec?.title ?? e.agenda.section, level: 0, entries: [i], section: e.agenda.section, off: !!sec?.off, skip: !!sec?.skip });
      continue;
    }
    if (e.agenda) { rows.push({ kind: "return", id: `agenda:${i}`, title: titleOf(i) ?? "Agenda", level: e.depth, entries: [i], section: e.agenda.section }); continue; }
    const [slug, step] = parseRef(e.ref), prev = rows.at(-1), last = prev?.strip?.at(-1);
    const sameSlide = last && last.slug === slug && step === last.step + 1;
    const sameSeries = last && e.series && order[last.i]?.series === e.series && e.depth === prev.level;
    if (prev?.kind === "slide" && (sameSlide || sameSeries)) { prev.entries.push(i); prev.strip.push({ slug, step, ref: e.ref, i }); continue; }
    const pic = deck.pictures.get(slug);
    rows.push({ kind: "slide", id: `slide:${e.ref}`, slug, title: pic?.title ?? slug, level: e.depth, entries: [i], strip: [{ slug, step, ref: e.ref, i }] });
  }
  // steps the talk doesn't show still belong to their slide: after the step before them
  const listed = new Set(order.filter((e) => e.ref).map((e) => e.ref));
  for (const r of rows) {
    if (r.kind !== "slide") continue;
    for (const slug of new Set(r.strip.map((m) => m.slug))) {
      const pic = deck.pictures.get(slug); if (!pic) continue;
      const lo = Math.min(...r.strip.filter((m) => m.slug === slug).map((m) => m.step)), hi = Math.max(...r.strip.filter((m) => m.slug === slug).map((m) => m.step));
      const upto = r.strip.at(-1).slug === slug && !rows.some((x) => x !== r && x.strip?.some((m) => m.slug === slug && m.step > hi)) ? pic.steps.length + 1 : hi;
      for (let s = lo + 1; s <= upto; s++) {
        if (listed.has(refOf(slug, s)) || r.strip.some((m) => m.slug === slug && m.step === s)) continue;
        let at = -1; r.strip.forEach((m, k) => { if (m.slug === slug && m.step < s) at = k; });
        r.strip.splice(at + 1, 0, { slug, step: s, ref: refOf(slug, s), i: -1 });
      }
    }
    r.steps = r.strip.length;
  }
  for (const r of rows) { r.start = r.entries[0] ?? -1; r.end = r.start < 0 ? -1 : blockEnd(order, r.start, r.entries.at(-1) + 1); }
  return rows;
}

/** The row showing slide `slug` at `step`. */
export const rowFor = (rows, slug, step) => rows.find((r) => r.strip?.some((m) => m.slug === slug && m.step === step)) ?? rows.find((r) => r.kind === "slide" && r.slug === slug);
/** The manifest index of slide `slug` at `step`, or -1 if that step isn't shown in the talk. */
export const entryOf = (deck, slug, step) => deck.order.findIndex((e) => e.ref && parseRef(e.ref)[0] === slug && parseRef(e.ref)[1] === step);
