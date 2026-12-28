// Slide thumbnails, drawn by the real player in a hidden iframe from the deck as compiled here, so each one is
// exactly what Present shows. Only slides whose compiled content changed are drawn again.
import { toExcalidrawScene } from "../../src/deck/compile.js";

let frame = null, chain = Promise.resolve();
const cache = new Map(); // signature → data URL

/** A slide's signature: its compiled elements, title and size. */
export const sigOf = (s) => JSON.stringify([s.w, s.h, s.raw ?? s.elements.map(({ inherited, part, ...e }) => e), s.raw ? s.view : null]);

/**
 * Draw what's missing. `slides` is compileDeck(deck); calls done(Map key → url) once with every slide's thumbnail
 * (cached ones straight away, new ones as they come). Calls queue, so the newest deck is always drawn last.
 */
export function drawThumbs(deck, slides, done, width = 320) {
  const sigs = slides.map(sigOf);
  const have = () => new Map(slides.map((s, i) => [i, cache.get(sigs[i])]).filter(([, u]) => u));
  done(have());
  const need = sigs.map((s, i) => (cache.has(s) ? -1 : i)).filter((i) => i >= 0);
  if (!need.length) return;
  chain = chain.then(async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(toExcalidrawScene(deck, { slides }))], { type: "application/json" }));
    try {
      if (!frame) {
        frame = document.createElement("iframe");
        frame.setAttribute("aria-hidden", "true"); frame.tabIndex = -1;
        Object.assign(frame.style, { position: "fixed", left: "-5000px", top: "0", width: "1600px", height: "900px", visibility: "hidden", pointerEvents: "none" });
        document.body.appendChild(frame);
      }
      await new Promise((ok) => { frame.onload = ok; frame.src = `/player/index.html?static&file=${encodeURIComponent(url)}`; });
      const w = frame.contentWindow;
      for (let t = 0; t < 200 && !w.__deck; t++) await new Promise((r) => setTimeout(r, 25));
      await w.__deck.ready;
      await new Promise((r) => setTimeout(r, 250)); // let images decode
      for (let k = 0; k < need.length; k++) {
        const i = need[k];
        cache.set(sigs[i], w.__deck.thumb(i, width));
        if (k % 8 === 7 || k === need.length - 1) { done(have()); await new Promise((r) => setTimeout(r, 0)); }
      }
    } finally { URL.revokeObjectURL(url); }
  }).catch((e) => console.warn("thumbnails:", e));
}
