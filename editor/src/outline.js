// The slide list, worked out from the manifest (deck.order) every time it's drawn. Nothing here is stored.
//
//   agenda   the run of generated agenda slides at the start of the talk (the walk-through), and the board they
//            come from
//   section  `zoom <section>`: where a section starts (its title card, made from the board)
//   slide    a slide file, with its build steps (consecutive lines `slug`, `slug:2`, … are one row)
//   return   a generated agenda slide inside a section: the talk goes back to the agenda there
import { parseRef } from "../../src/deck/compile.js";

/** Rows: { kind, id, title, level, entries: [order index], slug?, steps?, section? }. */
export function outline(deck, slides) {
  const rows = [], order = deck.order, titleOf = (i) => slides?.[i]?.title;
  let i = 0;
  // the agenda's walk-through: generated slides before the first section
  const lead = [];
  while (i < order.length && order[i].agenda && order[i].agenda.kind !== "zoom") lead.push(i++);
  if (deck.agenda || lead.length) rows.push({ kind: "agenda", id: "agenda", title: "Agenda", level: 0, entries: lead, slug: deck.board?.slug ?? null });
  for (; i < order.length; i++) {
    const e = order[i];
    if (e.agenda?.kind === "zoom" && e.depth === 0) {
      const sec = deck.agenda?.sections.find((s) => s.id === e.agenda.section);
      rows.push({ kind: "section", id: `section:${i}`, title: e.title ?? sec?.title ?? e.agenda.section, level: 0, entries: [i], section: e.agenda.section });
      continue;
    }
    if (e.agenda) { rows.push({ kind: "return", id: `agenda:${i}`, title: titleOf(i) ?? "Agenda", level: e.depth, entries: [i], section: e.agenda.section }); continue; }
    const [slug, step] = parseRef(e.ref), prev = rows.at(-1);
    if (prev?.kind === "slide" && prev.slug === slug && step === prev.lastStep + 1) { prev.entries.push(i); prev.lastStep = step; continue; }
    const pic = deck.pictures.get(slug);
    rows.push({ kind: "slide", id: `slide:${i}`, slug, title: pic?.title ?? slug, level: e.depth, entries: [i], firstStep: step, lastStep: step, steps: (pic?.steps.length ?? 0) + 1 });
  }
  return rows;
}

/** The row that shows order entry `i`. */
export const rowOf = (rows, i) => rows.find((r) => r.entries.includes(i));
/** The manifest index of slide `slug` at `step`, or -1 if that step isn't shown in the talk. */
export const entryOf = (deck, slug, step) => deck.order.findIndex((e) => e.ref && parseRef(e.ref)[0] === slug && parseRef(e.ref)[1] === step);
export const refOf = (slug, step) => (step > 1 ? `${slug}:${step}` : slug);
