// The Components tab: what's to do with components on the open slide (the deck's own list is DeckComponents.jsx). Plus
// the dialogs: make a component, delete one.
import { useEffect, useState } from "react";
import { exportToSvg } from "@excalidraw/excalidraw";
import { printDeck } from "../../src/deck/deck.js";
import { I } from "./icons.jsx";
import { Pic } from "./Pictures.jsx";
import { plural } from "./suggestions.js";

const KEY_WORDS = { size: "size", text: "words", fill: "fill", stroke: "outline", color: "text colour", fs: "text size", sw: "line width", x: "place", y: "place", w: "size", h: "size", op: "opacity", line: "line style", rough: "sloppiness", round: "corners", font: "font", align: "text position", valign: "text position", fillStyle: "fill" };
export const overName = (keys) => [...new Set(keys.map((k) => { const w = k.split(".").pop(); return KEY_WORDS[w] ?? w; }))].join(", ");

/** What's to do with this slide: the copy selected, making one, the components on it, and placing one. */
export function Components({ deck, uses, here, sel, makeCount, onMake, onPlace, onEdit, onDetach, onReset, onApply, sizeKey, onHover, onPick, onAll, onDragName, suggested, editing }) {
  const names = [...deck.components.keys()].filter((n) => n !== editing), hov = (n) => ({ onMouseEnter: () => onHover({ kind: "comp", id: n }), onMouseLeave: () => onHover(null), onFocus: () => onHover({ kind: "comp", id: n }), onBlur: () => onHover(null) });
  return <div className="pane comps-pane">
    {sel ? <div className="selcard">
      <div className="k">{I.comp} Selected: a copy of</div><b>{sel.c}</b>
      <p className="hint">{!sel.own ? "It's placed on an earlier step. What you change here is this step's own change." : sel.over.length || sel.size ? `This copy has its own ${overName([...(sel.size ? ["size"] : []), ...sel.over.flatMap((o) => (o.hidden ? ["hidden"] : o.keys))])}. Everything else follows the component.` : "It looks like the component. Edit the component and this copy changes with it."}</p>
      {(sel.over.length > 0 || sel.size) && <ul className="overs">{sel.size && <li><span><b>size</b> {Math.round(sel.size[0])}×{Math.round(sel.size[1])}</span><button className="lnk" onClick={() => onReset(sizeKey)}>Reset</button></li>}{sel.over.map((o) => <li key={o.part}><span><b>{o.part}</b> {o.hidden ? "hidden" : overName(o.keys)}</span>{sel.own && <button className="lnk" onClick={() => onReset(o.part)}>Reset</button>}</li>)}</ul>}
      <div className="acts">{!editing && <button className="btn pink" onClick={() => onEdit(sel.c)}>Edit component</button>}{sel.keys.length > 0 && <button className="btn" onClick={onApply} title={sel.others ? `${sel.follow} of the other ${sel.others} copies follow it, and change too` : "There are no other copies yet"}>Apply to the component</button>}{sel.own && (sel.over.length > 0 || sel.size) && <button className="btn" onClick={() => onReset(null)}>Reset all</button>}{sel.own && <button className="btn ghost" onClick={onDetach} title="Keep the shapes, stop following the component">Detach</button>}</div>
    </div>
    : !editing && <div className={`makebox${makeCount ? "" : " idle"}`}><button className="btn" disabled={!makeCount} onClick={onMake}>{I.plus} Make component from {makeCount ? plural(makeCount, "selected shape") : "selection"}</button>{!makeCount && <p className="hint">Select shapes on the slide first.</p>}</div>}
    {here.length > 0 && <><h4 className="sp">On this slide</h4><div className="sc-here">{here.map(([n, copies]) => <button key={n} className={`sc-row${sel?.c === n ? " on" : ""}`} onClick={() => onPick(n, copies)} title="Select it on the slide" {...hov(n)}><Pic deck={deck} name={n} /><span className="t">{n}</span>{copies.length > 1 && <span className="cnt">×{copies.length}</span>}<span className="cnt">{plural(uses.get(n)?.slides.length ?? 0, "slide")}</span></button>)}</div></>}
    {names.length > 0 && <><h4 className="sp">Place a copy</h4><div className="sc-grid">{names.map((n) => <button key={n} className="sc-tile" draggable onDragStart={(e) => onDragName(e, n)} onClick={() => onPlace(n)} title={`Put a copy of ${n} in the middle of the slide, or drag it there`} {...hov(n)}><Pic deck={deck} name={n} /><span>{n}</span></button>)}</div></>}
    {!editing && <p className="sc-all"><button className="lnk" onClick={() => onAll(null)}>{names.length ? "Manage the deck's components" : "Components in this deck: none yet"}</button>{suggested > 0 && !names.length && <button className="lnk" onClick={() => onAll({ kind: "suggested" })}>See {suggested} suggested</button>}</p>}
  </div>;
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

export const filesChanged = (a, b) => { const A = printDeck(a), B = printDeck(b); return Object.keys({ ...A, ...B }).filter((k) => A[k] !== B[k]).length; };
