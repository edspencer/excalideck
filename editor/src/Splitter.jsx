// A divider between two panels: drag it, use the arrow keys on it (Shift for bigger steps, Home and End for the
// limits), or double-click it to put the panel back to its usual width. Widths are remembered between sessions.
import { useCallback, useEffect, useRef, useState } from "react";

/** The window's width, kept up to date. */
export function useWindowWidth() {
  const [w, setW] = useState(innerWidth);
  useEffect(() => { const on = () => setW(innerWidth); addEventListener("resize", on); return () => removeEventListener("resize", on); }, []);
  return w;
}

export const CANVAS_MIN = 760; // Excalidraw switches to its phone layout (no style panel) below about 730 px

/** A remembered width, clamped to [min, max] and to what the window leaves the canvas. */
export function useWidth(key, def, min, max) {
  const [w, setW] = useState(() => { const v = +localStorage.getItem(key); return v >= min && v <= max ? v : def; });
  const set = useCallback((v) => { const n = Math.round(Math.min(max, Math.max(min, v))); setW(n); localStorage.setItem(key, String(n)); return n; }, [key, min, max]);
  return [w, set, def];
}

/**
 * side: "left" (the panel is to the left of the divider, as the slide list is) or "right" (the inspector).
 * room(): how many px the other panels leave, so the canvas keeps CANVAS_MIN.
 */
export function Splitter({ side, label, width, setWidth, def, min, max, room }) {
  const drag = useRef(null);
  const [active, setActive] = useState(false);
  const lim = (v) => Math.min(Math.max(min, Math.min(max, room())), Math.max(min, v));
  const onDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag.current = { x: e.clientX, w: width };
    e.currentTarget.setPointerCapture(e.pointerId);
    setActive(true);
  };
  const onMove = (e) => {
    if (!drag.current) return;
    const d = e.clientX - drag.current.x;
    setWidth(lim(drag.current.w + (side === "left" ? d : -d)));
  };
  const onUp = () => { drag.current = null; setActive(false); };
  const onKey = (e) => {
    const step = e.shiftKey ? 48 : 16, grow = side === "left" ? "ArrowRight" : "ArrowLeft", shrink = side === "left" ? "ArrowLeft" : "ArrowRight";
    let v = null;
    if (e.key === grow) v = width + step; else if (e.key === shrink) v = width - step;
    else if (e.key === "Home") v = min; else if (e.key === "End") v = max; else if (e.key === "Enter") v = def;
    if (v == null) return;
    e.preventDefault(); e.stopPropagation();
    setWidth(lim(v));
  };
  return (
    <div className={`splitter ${side}${active ? " active" : ""}`} role="separator" aria-orientation="vertical" aria-label={label}
      aria-valuenow={width} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      title={`Drag to resize · double-click for the usual width`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onLostPointerCapture={onUp}
      onDoubleClick={() => setWidth(lim(def))} onKeyDown={onKey} />
  );
}
