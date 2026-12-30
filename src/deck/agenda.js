// The agenda, as the deck's settings say: which sections are on it, which get their own press in the walk-through,
// where the talk comes back to it, and the slides each built-in style makes for that. Shared by the editor, the CLI,
// export and the player (through the frames it writes).
//
// In deck.exd (every line but the first is optional; defaults are left out):
//   agenda spotlight "Agenda"      the style (camera, one-by-one, spotlight, route, cards, drawing) and the agenda's title
//     walk                         a press per item before the first section (or `walk today next`: just those)
//     return always                come back to the agenda between sections: auto (default: after 5 or more slides),
//                                  always or never
//     route even                   Route's one option: stops evenly spaced, not by section length
//     background #1d3a5f           a built-in style's background, instead of its own; its text and marks are recoloured to suit
//     footer "Questions any time"  a line of text under the whole agenda, in a built-in style
//     board agenda-board           your own drawing of the agenda (slides/agenda-board.exd), for the `drawing` style
//     section today "Where we are" picture=flow:2 return=yes off skip
// and in the running order, `section today` starts the section; the slides indented under it are in it (or, if none are
// indented, the slides after it).
import { STYLES, STYLE_LIST, DEFAULT_STYLE, W, H } from "./agenda-styles.js";

export const AUTO_MIN = 5;
export const STYLE_IDS = [...STYLE_LIST.map((s) => s.id), "drawing"];
export const STYLE_NAMES = { ...Object.fromEntries(STYLE_LIST.map((s) => [s.id, s.name])), drawing: "Your drawing" };
export { STYLES, STYLE_LIST, DEFAULT_STYLE };

/** Does this running-order line start a section? (`section x`, or `zoom x` in a hand-made agenda) */
export const isSectionStart = (e) => !!e?.agenda && (e.agenda.kind === "section" || e.agenda.kind === "zoom") && e.depth === 0;

/**
 * Where the section starting at `start` stops (exclusive): the next section, a return to the agenda at the top level,
 * or, if its slides are indented under it, the first line that isn't (a closing slide belongs to no section).
 */
export function sectionEnd(order, start) {
  const nested = order[start + 1]?.depth > 0;
  let j = start + 1;
  while (j < order.length && !isSectionStart(order[j]) && !(order[j].depth === 0 && (order[j].agenda || nested))) j++;
  return j;
}

/** The sections in running order: { id, start, end } (end: where its block of lines stops). */
export function sectionBlocks(order) {
  const out = [];
  for (let i = 0; i < order.length; i++) {
    if (!isSectionStart(order[i])) continue;
    out.push({ id: order[i].agenda.section, start: i, end: sectionEnd(order, i) });
  }
  return out;
}

/**
 * The plan: cards (sections on the agenda, in running order), the walk-through picks, and where the talk returns.
 * cards[k] = { id, k, title, def, start, end, refs: [order index of each slide], first }
 */
export function agendaPlan(deck) {
  const ag = deck.agenda, defs = new Map((ag?.sections || []).map((s) => [s.id, s]));
  const blocks = sectionBlocks(deck.order);
  const all = blocks.map((b) => {
    const def = defs.get(b.id) || { id: b.id };
    const refs = []; for (let i = b.start + 1; i < b.end; i++) if (deck.order[i].ref) refs.push(i);
    return { ...b, def, title: def.title ?? b.id, refs, n: refs.length, off: !!def.off, skip: !!def.skip };
  });
  const cards = all.filter((s) => !s.off).map((s, k) => ({ ...s, k }));
  const walk = ag?.walk;
  const picks = !walk ? [] : walk === "all" ? cards.map((c) => c.k) : cards.filter((c) => walk.includes(c.id)).map((c) => c.k);
  const returnsAfter = (k) => {
    const c = cards[k];
    if (!c || k === cards.length - 1) return false;
    if (c.def.ret === "yes") return true;
    if (c.def.ret === "no") return false;
    return ag?.ret === "always" ? true : ag?.ret === "never" ? false : c.n >= AUTO_MIN;
  };
  return { cards, sections: all, picks, returnsAfter };
}

// ── states: what each generated slide shows ──────────────────────────────────────────────────────────────────
// marks[i]: todo, done, next or here. `dyn`: the cards whose mark the player decides while presenting (from what
// this run has actually shown); the rest are fixed by where the slide is.
export function agendaStates(plan) {
  const n = plan.cards.length, idx = [...Array(n).keys()], all = new Set(idx);
  const marks = (f) => idx.map(f);
  const opening = [];
  if (n && plan.picks.length) {
    opening.push({ phase: "open", shown: new Set(), marks: marks(() => "todo"), dyn: [] });
    for (const k of plan.picks) opening.push({ phase: "walk", k, shown: new Set(idx.filter((i) => i <= k)), marks: marks(() => "todo"), dyn: [] });
  }
  if (n) opening.push({ phase: "full", shown: all, marks: marks(() => "todo"), dyn: [] });
  const back = (k) => ({ phase: "back", k, shown: all, marks: marks((i) => (i < k ? "done" : i === k ? "next" : "todo")), dyn: idx.filter((i) => i !== k) });
  const enter = (k) => ({ phase: "enter", k, shown: all, fromBack: k === 0 || plan.returnsAfter(k - 1), marks: marks((i) => (i < k ? "done" : i === k ? "here" : "todo")), dyn: [] });
  const aside = (k) => ({ phase: "aside", k, shown: all, marks: marks((i) => (k == null ? "todo" : i < k ? "done" : i === k ? "here" : i === k + 1 ? "next" : "todo")), dyn: idx.filter((i) => i !== k) });
  return { opening, back, enter, aside };
}

/** One state of one style, as Excalidraw elements in a 1600x900 slide; each shape's `alt` says how it looks in the
 * other marks, so the player can show what this run has really covered. C: agendaContext. */
export function renderState(C, state, styleId) {
  const st = STYLES[styleId] || STYLES[DEFAULT_STYLE];
  const r0 = st.render(C, state), els = (r0.els || r0).map(own), view = r0.view || null;
  if (state.dyn?.length) addAlts(els, (X) => { const s = { ...state, marks: state.marks.map((m, i) => (state.dyn.includes(i) ? X : m)) }, r = st.render(C, s); return (r.els || r).map(own); });
  return { els, view, tags: st.tags(state) || "" };
}
const own = (e) => { const o = structuredClone(e); if (e._card != null) Object.defineProperty(o, "_card", { value: e._card, enumerable: false, writable: true }); return o; };

const ALT_KEYS = ["opacity", "strokeColor", "backgroundColor", "strokeWidth", "strokeStyle", "x", "y", "width", "height", "fontSize"];
/**
 * Give each card's shapes an `alt` (customData.excalideck.alt = { card, done: {…}, todo: {…}, next: {…} }): the
 * properties that differ in each mark. A shape some marks don't have is kept, invisible where it's absent.
 * `variant(X)` draws the slide with every changeable card in mark X.
 */
export function addAlts(els, variant, cardOf = (e) => e._card, states = ["done", "todo", "next"]) {
  const byId = new Map(els.map((e) => [e.id, e]));
  const vs = Object.fromEntries(states.map((X) => [X, new Map(variant(X).map((e) => [e.id, e]))]));
  const sat = (e) => e?.customData?.excalideck?.saturation;
  const diff = (a, b) => {
    const o = {};
    if (!b) return { opacity: 0 };
    for (const k of ALT_KEYS) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) o[k] = b[k];
    if (sat(a) !== sat(b)) o.saturation = sat(b) ?? 1;
    if (a.opacity === 0 && b.opacity == null) o.opacity = 100;
    return o;
  };
  // shapes only some marks draw (a tick, a "Next"): in, invisible, where the base doesn't draw them
  for (const X in vs) for (const [id, e] of vs[X]) if (!byId.has(id) && cardOf(e) != null) {
    const ghost = { ...structuredClone(e), opacity: 0 }; Object.defineProperty(ghost, "_card", { value: cardOf(e), enumerable: false, writable: true });
    els.push(ghost); byId.set(id, ghost);
  }
  for (const e of els) {
    const card = cardOf(e); if (card == null) continue;
    const alt = { card };
    for (const X in vs) alt[X] = diff(e, vs[X].get(e.id));
    if (states.some((X) => Object.keys(alt[X]).length)) e.customData = { excalideck: { ...e.customData?.excalideck, alt } };
  }
  return els;
}

/** What each generated slide is called, for lists and the editor's Play. */
export function captionOf(plan, s) {
  const t = (k) => `“${plan.cards[k]?.title}”`;
  return { open: "The agenda: it starts here", walk: `Walk-through: ${s.k + 1}. ${plan.cards[s.k]?.title}`, full: "The whole agenda",
    back: `Back to the agenda: ${t(s.k)} next`, enter: `Into ${t(s.k)}: its title card`,
    aside: s.k != null ? `A, mid-talk: you are in ${t(s.k)}` : "A: the agenda, with how far you've got" }[s.phase];
}

export { W, H };
