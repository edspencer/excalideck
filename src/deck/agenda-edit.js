// Changing the agenda's settings: each is one small change to deck.exd (or a few), and returns { deck }.
import { cloneDeck } from "./edit.js";
import { compileDeck } from "./compile.js";
import { sectionBlocks, STYLE_IDS } from "./agenda.js";

function edit(deck, fn) { const d = cloneDeck(deck); d.agenda = structuredClone(deck.agenda); d.order = structuredClone(deck.order); const r = fn(d) ?? {}; return { deck: d, ...r }; }
const sec = (d, id) => { const s = d.agenda.sections.find((x) => x.id === id); if (!s) throw new Error(`no section "${id}" on the agenda`); return s; };

/**
 * A hand-made agenda (`agenda <board>` with its overview, focus and zoom lines) as settings, keeping the drawing as the
 * `drawing` style: the same slides, the same order, the same look. Throws if the settings can't say exactly what
 * the hand-made lines did (then nothing changes).
 */
export function toSettings(deck) {
  const ag0 = deck.agenda;
  if (!ag0?.legacy) return { deck };
  const out = edit(deck, (d) => {
    const order = d.order, blocks = sectionBlocks(order), first = blocks[0]?.start ?? order.length;
    const focus = order.slice(0, first).filter((e) => e.agenda?.kind === "focus").map((e) => e.agenda.section);
    const returns = new Map(blocks.map((b) => [b.id, order.slice(b.start + 1, b.end).some((e) => e.agenda?.kind === "overview")]));
    const imageOf = (id) => d.board?.items.find((e) => e.kind === "image" && e.p?.section === id)?.p?.file;
    const ids = blocks.map((b) => b.id);
    const ag = { style: "drawing", legacy: false, board: ag0.board, pre: ag0.pre, sections: ag0.sections.map((s) => ({ ...s, ...(imageOf(s.id) ? { picture: imageOf(s.id) } : {}) })) };
    if (d.board?.title != null) ag.title = d.board.title;
    if (focus.length) ag.walk = focus.length === ids.length && focus.every((x, i) => x === ids[i]) ? "all" : focus;
    // the return after each section: the rule that says it in the fewest words
    const nOf = (b) => order.slice(b.start + 1, b.end).filter((e) => e.ref).length, mid = blocks.slice(0, -1);
    if (mid.length && mid.every((b) => returns.get(b.id))) ag.ret = "always";
    else if (mid.length && mid.every((b) => !returns.get(b.id))) ag.ret = "never";
    else for (const b of mid) { const auto = nOf(b) >= 5; if (returns.get(b.id) !== auto) sec({ agenda: ag }, b.id).ret = returns.get(b.id) ? "yes" : "no"; }
    d.agenda = ag;
    d.order = order.filter((e) => !(e.agenda && e.agenda.kind !== "zoom")).map((e) => (e.agenda ? { ...e, agenda: { kind: "section", section: e.agenda.section }, tags: null, mark: null, title: null, series: null, view: undefined } : e));
    for (const e of d.order) if (e.view === undefined) delete e.view;
  });
  const a = compileDeck(deck), b = compileDeck(out.deck);
  const sig = (s) => JSON.stringify([s.key, s.title, s.tags, s.depth, s.series, s.view, s.w, s.h, s.elements]);
  if (a.length !== b.length || a.some((s, i) => sig(s) !== sig(b[i])))
    throw new Error("this agenda was arranged by hand in ways its settings can't say, so it stays as it is");
  return out;
}

export const setStyle = (deck, style) => {
  if (!STYLE_IDS.includes(style)) throw new Error(`no agenda style "${style}"`);
  const base = deck.agenda?.legacy ? toSettings(deck).deck : deck;
  if (style === "drawing" && !base.agenda.board) throw new Error("this deck has no drawing of its agenda");
  return edit(base, (d) => { d.agenda.style = style; });
};
const settled = (deck, fn) => edit(deck.agenda?.legacy ? toSettings(deck).deck : deck, fn);
export const setTitle = (deck, title) => settled(deck, (d) => { if (title && title !== "Agenda") d.agenda.title = title; else delete d.agenda.title; });
/** The walk-through: off (null), every item ("all"), or the sections with their own press. */
export const setWalk = (deck, walk) => settled(deck, (d) => {
  const ids = sectionBlocks(d.order).map((b) => b.id).filter((id) => !d.agenda.sections.find((s) => s.id === id)?.off);
  if (Array.isArray(walk)) walk = ids.filter((id) => walk.includes(id));
  if (Array.isArray(walk) && walk.length === ids.length && ids.length) walk = "all";
  if (walk && (walk === "all" || walk.length)) d.agenda.walk = walk; else delete d.agenda.walk;
});
export const setReturn = (deck, rule) => settled(deck, (d) => { if (rule === "auto") delete d.agenda.ret; else d.agenda.ret = rule; });
export const setRouteEven = (deck, even) => settled(deck, (d) => { if (even) d.agenda.even = true; else delete d.agenda.even; });
/** The built-in styles' background, "#rrggbb"; null for the style's own. */
export const setBackground = (deck, color) => settled(deck, (d) => { if (color) d.agenda.background = color; else delete d.agenda.background; });
/** The line of text under the whole agenda; empty for none. */
export const setFooter = (deck, line) => settled(deck, (d) => { if (line) d.agenda.footer = line; else delete d.agenda.footer; });
/** One section's settings: ret (auto/yes/no), picture (a slide, an image, "none", or null for its first slide), off, skip. */
export const setSection = (deck, id, patch) => settled(deck, (d) => {
  const s = sec(d, id);
  if ("ret" in patch) { if (patch.ret === "auto") delete s.ret; else s.ret = patch.ret; }
  if ("picture" in patch) { if (patch.picture == null) delete s.picture; else s.picture = patch.picture; }
  for (const k of ["off", "skip"]) if (k in patch) { if (patch[k]) s[k] = true; else delete s[k]; }
  if (patch.off && Array.isArray(d.agenda.walk)) { d.agenda.walk = d.agenda.walk.filter((x) => x !== id); if (!d.agenda.walk.length) delete d.agenda.walk; }
});
