// Small pictures of components, of things that could be one, and of a slide with places marked on it.
import { useEffect, useMemo, useState } from "react";
import { exportToSvg } from "@excalidraw/excalidraw";
import { openSlide, componentRef } from "../../src/deck/edit.js";

/** A component drawn small, by Excalidraw itself. Cached by what the component says. */
const cache = new Map();
function useComponentPicture(deck, name) {
  const sig = useMemo(() => { try { const c = deck.components.get(name); return JSON.stringify([name, c?.items, [...(c?.items || [])].filter((i) => i.kind === "use").map((u) => deck.components.get(u.comp)?.items), [...deck.styles.keys()].length]); } catch { return name; } }, [deck, name]);
  const [src, setSrc] = useState(cache.get(sig) ?? null);
  useEffect(() => {
    if (cache.has(sig)) { setSrc(cache.get(sig)); return; }
    let on = true;
    try {
      const op = openSlide(deck, componentRef(name));
      exportToSvg({ elements: op.elements.filter((e) => e.type !== "frame").map((e) => ({ ...e, frameId: null })), appState: { exportBackground: false }, files: op.files, exportPadding: 6 })
        .then((svg) => { const u = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.outerHTML); cache.set(sig, u); if (on) setSrc(u); }).catch(() => {});
    } catch { /* a broken component: no picture */ }
    return () => { on = false; };
  }, [sig]);
  return src;
}
export function Pic({ deck, name }) { const src = useComponentPicture(deck, name); return <span className="cpic">{src ? <img src={src} alt="" draggable={false} /> : null}</span>; }

/** Something that repeats, as one of its slides draws it. */
export function CandPic({ deck, g }) {
  const u = g.uses.find((x) => Object.keys(x.differs).every((k) => k === "text")) ?? g.uses[0];
  const line = () => JSON.stringify([g.key, u.slug, u.id, u.box, deck.pictures.get(u.slug)?.items.filter((x) => u.ids.includes(x.id))]);
  const sig = line(), [src, setSrc] = useState(cache.get(sig) ?? null);
  useEffect(() => {
    if (cache.has(sig)) { setSrc(cache.get(sig)); return; }
    let on = true;
    try {
      const op = openSlide(deck, u.slug), ids = new Set(u.ids), els = op.elements.filter((e) => ids.has(e.id) || ids.has(e.containerId)).map((e) => ({ ...e, frameId: null }));
      exportToSvg({ elements: els, appState: { exportBackground: false }, files: op.files, exportPadding: 6 }).then((svg) => { const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.outerHTML); cache.set(sig, url); if (on) setSrc(url); }).catch(() => {});
    } catch { /* no picture */ }
    return () => { on = false; };
  }, [sig]);
  return <span className="cpic">{src ? <img src={src} alt="" draggable={false} /> : null}</span>;
}
/** A slide's thumbnail with places on it outlined. */
export function Marked({ src, size: [W, H], boxes }) {
  return <span className="mk-th">{src ? <img src={src} alt="" draggable={false} /> : <span className="ph" />}{boxes.map(([x, y, w, h], i) => <i key={i} style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${(w / W) * 100}%`, height: `${(h / H) * 100}%` }} />)}</span>;
}
