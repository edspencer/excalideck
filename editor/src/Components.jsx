// The Components tab: what's selected (a copy, or shapes that could become a component), and the deck's components:
// a picture of each, where it's used (click to go there), place by click or drag, edit, rename, delete. Plus the
// dialogs: make a component, delete one, and find repeats.
import { useEffect, useMemo, useState } from "react";
import { exportToSvg } from "@excalidraw/excalidraw";
import { openSlide, componentRef } from "../../src/deck/edit.js";
import { printDeck } from "../../src/deck/deck.js";
import { I } from "./icons.jsx";

const plural = (n, w, ws = w + "s") => `${n} ${n === 1 ? w : ws}`;
const KEY_WORDS = { size: "size", text: "words", fill: "fill", stroke: "outline", color: "text colour", fs: "text size", sw: "line width", x: "place", y: "place", w: "size", h: "size", op: "opacity", line: "line style", rough: "sloppiness", round: "corners", font: "font" };
export const overName = (keys) => [...new Set(keys.map((k) => { const w = k.split(".").pop(); return KEY_WORDS[w] ?? w; }))].join(", ");

/** A component drawn small, by Excalidraw itself. Cached by what the component says. */
const cache = new Map();
export function useComponentPicture(deck, name) {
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
function Pic({ deck, name }) { const src = useComponentPicture(deck, name); return <div className="cpic">{src ? <img src={src} alt="" draggable={false} /> : null}</div>; }

/**
 * uses: Map(name → [{ i, ref, title }]) slides showing it. sel: { i (copy id), c (component), over: [{ part, keys, hidden }], own (its use line is
 * on this slide or step, so it can be reset or detached) } or null. makeCount: shapes selected that could become one.
 */
export function Components({ deck, uses, sel, makeCount, onMake, onPlace, onEdit, onDetach, onReset, onRename, onDelete, onGo, onRepeats, editing }) {
  const [renaming, setRenaming] = useState(null);
  const names = [...deck.components.keys()];
  return (
    <div className="pane comps-pane">
      {sel ? (
        <div className="selcard">
          <div className="k">{I.comp} Selected: a copy of</div>
          <b>{sel.c}</b>
          <p className="hint">{!sel.own ? "It's placed on an earlier step. What you change here is this step's own change (its parts keep their names, so they move smoothly between steps)." : sel.over.length ? `This copy has its own ${overName(sel.over.flatMap((o) => (o.hidden ? ["hidden"] : o.keys)))}. Everything else follows the component.` : "It looks exactly like the component. Edit the component and this copy changes with it."}</p>
          {sel.over.length > 0 && <ul className="overs">{sel.over.map((o) => <li key={o.part}><span><b>{o.part}</b> {o.hidden ? "hidden" : overName(o.keys)}</span>{sel.own && <button className="lnk" onClick={() => onReset(o.part)}>Reset</button>}</li>)}</ul>}
          <div className="acts">
            {!editing && <button className="btn pink" onClick={() => onEdit(sel.c)}>Edit component</button>}
            {sel.own && sel.over.length > 0 && <button className="btn" onClick={() => onReset(null)}>Reset all</button>}
            {sel.own && <button className="btn ghost" onClick={onDetach} title="Keep the shapes, stop following the component">Detach</button>}
          </div>
        </div>
      ) : !editing && (
        <div className={`makebox${makeCount ? "" : " idle"}`}>
          <button className="btn" disabled={!makeCount} onClick={onMake}>{I.plus} Make component from {makeCount ? plural(makeCount, "selected shape") : "selection"}</button>
          {!makeCount && <p className="hint">Select shapes on the slide first.</p>}
        </div>
      )}
      <h4 className="sp">In this deck <span className="cnt">{names.length}</span></h4>
      {!names.length && <p className="hint">No components yet. Make one from shapes on a slide, or let Excalideck find shapes that repeat.</p>}
      <div className="comps">
        {names.map((name) => {
          const u = uses.get(name) ?? [], slides = [...new Map(u.map((x) => [x.ref.split(":")[0], x])).values()];
          return (
            <div key={name} className={`comp${sel?.c === name ? " on" : ""}`} draggable={!editing} onDragStart={(e) => { e.dataTransfer.setData("text/x-excalideck-component", name); e.dataTransfer.effectAllowed = "copy"; }}>
              <Pic deck={deck} name={name} />
              <div className="meta">
                {renaming === name ? <input className="rename" autoFocus defaultValue={name} aria-label="New name" onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.dataset.cancel = 1; e.target.blur(); } }}
                  onBlur={(e) => { setRenaming(null); if (!e.target.dataset.cancel && e.target.value.trim() && e.target.value.trim() !== name) onRename(name, e.target.value); }} />
                  : <b title="Double-click to rename" onDoubleClick={() => setRenaming(name)}>{name}</b>}
                <span>{slides.length ? `on ${plural(slides.length, "slide")}` : "Not used yet"}</span>
                {slides.length > 0 && <span className="where">{slides.slice(0, 6).map((x) => <button key={x.ref} className="lnk" onClick={() => onGo(x.ref)} title={`Go to “${x.title}”`}>{x.title}</button>)}{slides.length > 6 && <span> and {slides.length - 6} more</span>}</span>}
              </div>
              <div className="acts">
                {!editing && <button className="btn sm" onClick={() => onPlace(name)} title="Put a copy in the middle of this slide (or drag it there)">Place</button>}
                {!editing && <button className="btn sm ghost" onClick={() => onEdit(name)}>Edit</button>}
                <button className="btn sm ghost" onClick={() => setRenaming(name)}>Rename</button>
                {!editing && <button className="btn sm ghost danger" onClick={() => onDelete(name)}>Delete…</button>}
              </div>
            </div>);
        })}
      </div>
      {!editing && <><p className="hint">Drag one onto the slide, or press Place.</p>
      <button className="btn ghost repeats-btn" onClick={onRepeats}>{I.comp} Find repeats…</button></>}
    </div>
  );
}

/** Name a component made from the selection, with a picture of it. */
export function MakeDialog({ api, ids, onCancel, onMake }) {
  const els = api.getSceneElements(), chosen = els.filter((e) => ids.includes(e.id) || ids.includes(e.containerId));
  const label = chosen.find((e) => e.type === "text" && e.containerId)?.text ?? chosen.find((e) => e.type === "text")?.text;
  const [name, setName] = useState(label ? label.replace(/\s+/g, " ").trim().slice(0, 32) : "component");
  const [svg, setSvg] = useState(null);
  useEffect(() => { exportToSvg({ elements: chosen, appState: { exportBackground: false }, files: api.getFiles(), exportPadding: 8 }).then((s) => setSvg("data:image/svg+xml;charset=utf-8," + encodeURIComponent(s.outerHTML))).catch(() => {}); }, []);
  const n = chosen.filter((e) => !(e.type === "text" && e.containerId)).length;
  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form className="dialog" role="dialog" aria-labelledby="mk-h" onSubmit={(e) => { e.preventDefault(); onMake(name); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}>
        <h3 id="mk-h">Make a component</h3>
        <p className="hint">{n === 1 ? "This shape becomes" : `These ${n} shapes become`} the component, and this a copy of it: it looks the same. Place more copies on any slide; edit the component and they all change.</p>
        <div className="mk-pv">{svg && <img src={svg} alt="" />}</div>
        <label className="fld">Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} /></label>
        <div className="acts"><button type="button" className="btn ghost" onClick={onCancel}>Cancel</button><button className="btn primary" disabled={!name.trim()}>Make component</button></div>
      </form>
    </div>
  );
}

/** Delete a component: say what happens to its copies first. */
export function DeleteDialog({ name, n, slides, onCancel, onDelete }) {
  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog" role="dialog" aria-labelledby="dc-h" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}>
        <h3 id="dc-h">Delete the component “{name}”?</h3>
        <p className="hint">{n ? `It has ${plural(n, "copy", "copies")} on ${plural(slides, "slide")}. Keep them as plain shapes (they look the same, and stop following a component), or delete them with it.` : "It isn't used anywhere."} You can undo this.</p>
        <div className="acts">
          <button className="btn ghost" onClick={onCancel}>Cancel</button>
          {n > 0 && <button className="btn danger" onClick={() => onDelete("delete")}>Delete the copies too</button>}
          <button className="btn primary" autoFocus onClick={() => onDelete("detach")}>{n ? "Keep them as shapes" : "Delete it"}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Find repeats: groups of look-alike shapes, each use with how it differs; untick any; name it; preview (the
 * component, and that every slide looks the same) before anything is written.
 */
export function RepeatsDialog({ deck, groups, thumbOf, titleOf, sizeOf, preview, onApply, onCancel }) {
  const [gi, setGi] = useState(0);
  const g = groups[gi];
  const [ticked, setTicked] = useState(() => new Set(g ? g.uses.map((u) => `${u.slug}/${u.id}`) : []));
  const [name, setName] = useState(g?.name ?? "box");
  const [pv, setPv] = useState(null);
  useEffect(() => { if (!g) return; setTicked(new Set(g.uses.map((u) => `${u.slug}/${u.id}`))); setName(g.name); setPv(null); }, [gi]);
  const flip = (k) => { setPv(null); setTicked((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; }); };
  const diffWords = (u) => { const ks = Object.keys(u.differs); return ks.length ? `its own ${overName(ks)}` : "the same"; };
  return (
    <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog wide repeats" role="dialog" aria-labelledby="rp-h" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}>
        <h3 id="rp-h">Find repeats</h3>
        {!groups.length ? <p className="hint">No look-alike shapes on three or more slides. Nothing to suggest.</p> : <>
          <p className="hint">Things drawn alike on several slides, most useful first: the same labelled shape (at any size), shapes of one size, or a shape with the same things inside it. Each could be a copy of one component, keeping its own size, words and anything else that differs. Untick any you'd rather leave. Nothing changes until you press Make.</p>
          <div className="rp-groups">{groups.slice(0, 16).map((x, i) => <button key={x.key} className={i === gi ? "on" : ""} onClick={() => setGi(i)} title={groupWords(x)}>{groupWords(x)} <small>×{x.uses.length}</small></button>)}</div>
          <div className="rp-uses">
            {g.uses.map((u) => { const k = `${u.slug}/${u.id}`, img = thumbOf(u.slug); return (
              <label key={k} className={`rp-use${ticked.has(k) ? "" : " off"}`}>
                <input type="checkbox" checked={ticked.has(k)} onChange={() => flip(k)} />
                <span className="th">{img ? <img src={img} alt="" /> : <span className="ph" />}{(() => { const [W, H] = sizeOf(u.slug), [x, y, w, h] = u.box; return <i style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${(w / W) * 100}%`, height: `${(h / H) * 100}%` }} />; })()}</span>
                <span className="t"><b>{titleOf(u.slug)}</b><small>{u.text != null ? `“${u.text}” · ` : ""}{diffWords(u)}</small></span>
              </label>); })}
          </div>
          <label className="fld">Name<input value={name} onChange={(e) => { setName(e.target.value); setPv(null); }} /></label>
          {pv && (pv.error ? <p className="hint bad">Can't: {pv.error}</p> : <div className="rp-pv"><Pic deck={pv.deck} name={pv.name} /><p className="hint">{plural(pv.made, "shape")} become copies of <b>{pv.name}</b>. Checked: every slide looks exactly as it does now. {pv.files} file{pv.files === 1 ? "" : "s"} change.</p></div>)}
        </>}
        <div className="acts">
          <button className="btn ghost" onClick={onCancel}>{groups.length ? "Cancel" : "Close"}</button>
          {g && <button className="btn" disabled={!ticked.size || !name.trim()} onClick={() => setPv(preview(g, [...ticked], name))}>Preview</button>}
          {g && <button className="btn primary" disabled={!pv || pv.error} onClick={() => onApply(g, [...ticked], name)}>Make {pv ? pv.name : "component"}</button>}
        </div>
      </div>
    </div>
  );
}
const KIND_WORD = { rect: "box", oval: "circle", diamond: "diamond" };
function groupWords(g) {
  const kind = KIND_WORD[g.key.split("|")[1]] ?? "shape";
  if (g.kind === "label") return `“${g.label}” ${kind}`;
  if (g.kind === "group") return `${kind} with ${g.parts.length - 1} inside${g.label ? ` (“${g.label}”)` : ""}`;
  return `${kind} ${Math.round(g.w)}×${Math.round(g.h)}`;
}
export const filesChanged = (a, b) => { const A = printDeck(a), B = printDeck(b); return Object.keys({ ...A, ...B }).filter((k) => A[k] !== B[k]).length; };
