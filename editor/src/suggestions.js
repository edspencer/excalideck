// Which repeats are worth suggesting, in what words; and where each component is used.
import { usesOf, partComps } from "../../src/deck/components.js";

const KIND = { rect: "box", oval: "circle", diamond: "diamond" };
export const plural = (n, w, ws = w + "s") => `${n} ${n === 1 ? w : ws}`;
export const kindOf = (g) => KIND[g.key.split("|")[1]] ?? "shape";
export const slidesOf = (g) => new Set(g.uses.map((u) => u.slug)).size;
const own = (u) => Object.keys(u.differs).filter((k) => k !== "text" && !k.endsWith(".text"));
/** How many different ways it's drawn (its words aside): what one component would make consistent, or keep as each copy's own. */
export const waysOf = (g) => new Set(g.uses.map((u) => JSON.stringify(own(u).sort().map((k) => [k, u.differs[k]])))).size;
/**
 * "likely"  the same words in the same shape, or the same card, on three slides or more
 * "maybe"   the same on two slides; or one look and size on three or more, with different words
 * "size"    they share a size and little else
 */
export function tierOf(g) {
  const n = slidesOf(g);
  if (g.kind !== "size") return n >= 3 ? "likely" : "maybe";
  return n >= 3 && g.uses[0].text != null && g.uses.filter((u) => !own(u).length).length / g.uses.length >= 0.5 ? "maybe" : "size";
}
export function titleOf(g) {
  if (g.kind === "label") return `“${g.label.replace(/\s+/g, " ")}”`;
  if (g.kind === "group") return `A ${kindOf(g)} with ${plural(g.parts.length - 1, "thing")} inside`;
  return `${kindOf(g) === "box" ? "Boxes" : kindOf(g) === "circle" ? "Circles" : "Diamonds"}, ${Math.round(g.w)}×${Math.round(g.h)}`;
}
export function whyOf(g) {
  const w = waysOf(g), on = `on ${plural(slidesOf(g), "slide")}`;
  if (g.kind === "size") return `${g.uses.length} ${on}, different words`;
  return `${g.kind === "label" ? kindOf(g) : `${g.uses.length}`} ${on}, ${w === 1 ? "always drawn the same" : `drawn ${w} ways`}`;
}

/** Map(component → { copies, slides: [{ slug, ref, i, title, boxes: [[x, y, w, h]], own }], refs: Set }) in one pass over the talk. */
export function whereUsed(deck, slides) {
  const m = new Map([...deck.components.keys()].map((k) => [k, { copies: usesOf(deck, k).length, slides: [], refs: new Set() }]));
  slides.forEach((s) => {
    const slug = String(s.key).split(":")[0];
    if (s.generated || !deck.pictures.has(slug)) return; // the agenda's own slides show others in miniature
    const by = new Map(); // component → copy → box
    for (const e of s.elements ?? []) {
      if (!e.part || e.w == null && e.kind !== "text") continue;
      for (const c of new Set(partComps(deck, e))) { const t = by.get(c) ?? by.set(c, new Map()).get(c), b = t.get(e.part.instance), w = e.w ?? 0, h = e.h ?? 0;
        t.set(e.part.instance, b ? [Math.min(b[0], e.x), Math.min(b[1], e.y), Math.max(b[2], e.x + w), Math.max(b[3], e.y + h)] : [e.x, e.y, e.x + w, e.y + h]); }
    }
    for (const [c, copies] of by) {
      const u = m.get(c); if (!u) continue;
      u.refs.add(s.key);
      if (!u.slides.some((x) => x.slug === slug)) u.slides.push({ slug, ref: s.key, i: s.entry, title: deck.pictures.get(slug).title, copies: [...copies.keys()], boxes: [...copies.values()].map(([x0, y0, x1, y1]) => [x0, y0, x1 - x0, y1 - y0]) });
    }
  });
  for (const [k, u] of m) { const own = new Map(); for (const { slug, use } of usesOf(deck, k)) if (slug) { const t = own.get(slug) ?? own.set(slug, new Set()).get(slug); if (use.w != null) t.add("size"); for (const l of Object.values(use.over)) for (const x of l) t.add(String(x).split("=")[0]); if (use.hide.length) t.add("parts"); }
    for (const s of u.slides) s.own = [...(own.get(s.slug) ?? [])].filter((x) => x !== "seed"); }
  return m;
}
