// The deck's components, and what could be one, on a page in place of the canvas.
import { useEffect, useMemo, useRef, useState } from "react";
import { I } from "./icons.jsx";
import { overName } from "./Components.jsx";
import { Pic, CandPic, Marked } from "./Pictures.jsx";
import { plural, tierOf, titleOf, whyOf, waysOf, slidesOf, kindOf } from "./suggestions.js";

export function DeckComponents(P) {
  const { deck, uses, groups, dismissed, sel, setSel, onHover, onClose } = P;
  const names = [...deck.components.keys()], tiers = { likely: [], maybe: [], size: [] };
  for (const g of groups) if (!dismissed.has(g.key)) tiers[tierOf(g)].push(g);
  const turnedDown = groups.filter((g) => dismissed.has(g.key)).map((g) => g.key);
  const [more, setMore] = useState(0); // 0: likely only, 1: and maybe, 2: and those that only share a size
  const [adding, setAdding] = useState(false);
  const list = useRef(), sug = useRef();
  useEffect(() => { // came from "Suggested": show that part
    if (sel?.kind === "suggested") { const a = list.current, b = sug.current; if (a && b) a.scrollTop += b.getBoundingClientRect().top - a.getBoundingClientRect().top - 12; }
  }, [sel]);
  const g = sel?.kind === "cand" ? groups.find((x) => x.key === sel.id) : null, comp = sel?.kind === "comp" && deck.components.has(sel.id) ? sel.id : null;
  useEffect(() => { if (g && tierOf(g) !== "likely") setMore((m) => Math.max(m, tierOf(g) === "maybe" ? 1 : 2)); }, [g?.key]);
  const esc = useRef(); esc.current = () => (adding ? setAdding(false) : comp || g ? setSel(null) : onClose());
  useEffect(() => { // Esc works wherever the keyboard is: closes the pop-up, then the details, then this
    const on = (e) => { if (e.key !== "Escape" || document.querySelector(".dialog, .menu, .present") || e.target.closest?.(".rename")) return; e.preventDefault(); e.stopPropagation(); esc.current(); };
    addEventListener("keydown", on, true); return () => removeEventListener("keydown", on, true);
  }, []);
  const hov = (t) => ({ onMouseEnter: () => onHover(t), onMouseLeave: () => onHover(null), onFocus: () => onHover(t), onBlur: () => onHover(null) });

  const compGrid = names.length > 0 && <div className="dc-grid">{names.map((n) => { const u = uses.get(n); return (
    <button key={n} className={`dc-card${comp === n ? " on" : ""}`} aria-pressed={comp === n} onClick={() => setSel(comp === n ? null : { kind: "comp", id: n })} onDoubleClick={() => P.onEdit(n)} {...hov({ kind: "comp", id: n })}>
      <Pic deck={deck} name={n} /><b>{n}</b><small>{u?.slides.length ? `${plural(u.copies, "copy", "copies")} on ${plural(u.slides.length, "slide")}` : "Not used yet"}</small>
    </button>); })}</div>;
  const candGrid = (gs) => <div className="dc-grid">{gs.map((x) => (
    <button key={x.key} className={`dc-card cand${g === x ? " on" : ""}`} aria-pressed={g === x} onClick={() => setSel(g === x ? { kind: "suggested-none" } : { kind: "cand", id: x.key })} {...hov({ kind: "cand", id: x.key })}>
      <CandPic deck={deck} g={x} /><b>{titleOf(x)}</b><small>{whyOf(x)}</small>
    </button>))}</div>;
  const rest = tiers.maybe.length + tiers.size.length;
  const cands = <>
    {tiers.likely.length ? <p className="dc-say">Each of these is drawn again and again, on three slides or more. Make one a component and you can change it everywhere at once. The slides look the same afterwards.</p>
      : <p className="dc-say">{groups.length ? "Nothing stands out: no shape says the same thing on three slides or more." : "Nothing repeats across the slides yet."}</p>}
    {candGrid(tiers.likely)}
    {more > 0 && tiers.maybe.length > 0 && <><h3 className="dc-h3">Less sure <span>on two slides, or one look with different words</span></h3>{candGrid(tiers.maybe)}</>}
    {more > 1 && tiers.size.length > 0 && <><h3 className="dc-h3">Only the same size <span>probably unrelated</span></h3>{candGrid(tiers.size)}</>}
    <div className="dc-more">
      {more === 0 && rest > 0 && <button className="lnk" onClick={() => setMore(tiers.maybe.length ? 1 : 2)}>Show {tiers.maybe.length ? `${tiers.maybe.length} less sure` : `${tiers.size.length} that only share a size`}</button>}
      {more === 1 && tiers.size.length > 0 && <button className="lnk" onClick={() => setMore(2)}>Show {tiers.size.length} that only share a size</button>}
      {more > 0 && <button className="lnk" onClick={() => setMore(0)}>Show fewer</button>}
      {turnedDown.length > 0 && <button className="lnk" onClick={() => P.onRestore(turnedDown)}>Bring back {turnedDown.length} dismissed</button>}
    </div></>;
  const none = <div className="dc-none"><p><b>No components yet.</b> A component is a drawing you use in several places. Change it once, and every copy changes.</p>{tiers.likely.length > 0 && <p>Start with one of the suggestions below, or make a new one.</p>}</div>;

  return (
    <div className={"dc dc-page"}>
      <header className="dc-bar">
        <h2 id="dc-h">Components</h2>
        <span className="sp" />
        <div className="dc-new"><button className="btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>{I.plus} New component</button>{adding && <NewOne {...P} close={() => setAdding(false)} />}</div>
        <button className="btn icon ghost" onClick={onClose} title="Back to the slide (Esc)" aria-label="Back to the slide">{I.close}</button>
      </header>
      <div className="dc-body">
        <div className="dc-list" ref={list}>
          {names.length > 0 && <h3 className="dc-h2">In this deck <span>{names.length}</span></h3>}{compGrid || none}
                <h3 className="dc-h2" ref={sug}>Suggested <span>{tiers.likely.length}</span></h3>{cands}
        </div>
        {comp ? <CompDetail key={comp} {...P} name={comp} /> : g ? <CandDetail key={g.key} {...P} g={g} /> : null}
      </div>
    </div>);
}

function NewOne({ onBlank, onFromSlide, close, lastTitle }) {
  const [name, setName] = useState("");
  return <form className="dc-pop" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { close(); onBlank(name); } }}>
    <label className="fld">Name<input autoFocus value={name} placeholder="stop-sign" onChange={(e) => setName(e.target.value)} /></label>
    <button className="btn primary" disabled={!name.trim()}>Draw it</button>
    <hr /><button type="button" className="lnk" onClick={() => { close(); onFromSlide(); }}>Or make one from shapes on {lastTitle ? `“${lastTitle}”` : "a slide"}</button>
  </form>;
}

function CompDetail({ deck, uses, name, thumbs, onEdit, onRename, onDelete, onGo, onPlace, lastTitle }) {
  const u = uses.get(name) ?? { copies: 0, slides: [] }, [renaming, setRenaming] = useState(false);
  return <aside className="dc-side" aria-label={`Component ${name}`}>
    <button className="dc-big" onClick={() => onEdit(name)} title="Edit it"><Pic deck={deck} name={name} /><span className="dc-edit">Edit</span></button>
    {renaming ? <input className="rename dc-name" autoFocus defaultValue={name} aria-label="New name" onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.target.dataset.cancel = 1; e.target.blur(); } }}
      onBlur={(e) => { setRenaming(false); const v = e.target.value.trim(); if (!e.target.dataset.cancel && v && v !== name) onRename(name, v); }} />
      : <h3 className="dc-title" onDoubleClick={() => setRenaming(true)}>{name} <button className="lnk" onClick={() => setRenaming(true)}>Rename</button></h3>}
    <div className="dc-acts"><button className="btn primary" onClick={() => onEdit(name)}>Edit component</button><button className="btn" disabled={!lastTitle} onClick={() => onPlace(name)} title={lastTitle ? `Put a copy on “${lastTitle}”` : "Open a slide first"}>Place a copy</button></div>
    <p className="hint">{u.copies ? "Editing it changes every copy, except where a copy has its own size, words or colour." : "It isn't on any slide yet."}{lastTitle ? ` Place a copy puts one on “${lastTitle}”.` : ""}</p>
    {u.slides.length > 0 && <><h4>Used on {plural(u.slides.length, "slide")}</h4>
      <div className="dc-uses">{u.slides.map((s) => <button key={s.slug} className="dc-use" onClick={() => onGo(s.ref, s.copies[0])} title={`Go to “${s.title}”`}><Marked src={thumbs.get(s.i)} size={deck.pictures.get(s.slug)?.size ?? deck.size} boxes={s.boxes} /><b>{s.title}</b>{s.own.length > 0 && <small>own {overName(s.own)}</small>}</button>)}</div></>}
    <div className="dc-foot"><button className="btn ghost danger" onClick={() => onDelete(name)}>Delete…</button></div>
  </aside>;
}

function CandDetail({ deck, g, thumbs, preview, onMake, onDismiss, onGo, entry }) {
  const key = (u) => `${u.slug}/${u.id}`;
  const [ticked, setTicked] = useState(() => new Set(g.uses.map(key))), [name, setName] = useState(g.name);
  const pv = useMemo(() => (ticked.size && name.trim() ? preview(g, [...ticked], name) : null), [deck, g, ticked, name]);
  const flip = (k) => setTicked((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const differs = [...new Set(g.uses.flatMap((u) => Object.keys(u.differs)))], ways = waysOf(g);
  return <aside className="dc-side" aria-label={`Suggested: ${titleOf(g)}`}>
    <div className="dc-big still">{pv && !pv.error ? <Pic deck={pv.deck} name={pv.name} /> : <CandPic deck={deck} g={g} />}</div>
    <h3 className="dc-title">{titleOf(g)}</h3>
    <p className="hint">{plural(g.uses.length, kindOf(g), kindOf(g) + (kindOf(g) === "box" ? "es" : "s"))} on {plural(slidesOf(g), "slide")}{ways > 1 ? `, drawn ${ways} ways` : ""}. {differs.length ? `Each keeps its own ${overName(differs).replace(/, ([^,]*)$/, " and $1")}.` : "They're all the same."} {pv && !pv.error ? "Checked: every slide looks as it does now." : ""}</p>
    <label className="fld">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
    {pv?.error && <p className="hint bad">Can't: {pv.error}</p>}
    <div className="dc-acts"><button className="btn primary" disabled={!pv || !!pv.error} onClick={() => onMake(g, [...ticked], name)}>{ticked.size === g.uses.length ? `Make it a component` : `Make a component from ${ticked.size}`}</button><button className="btn ghost" onClick={() => onDismiss(g)}>Dismiss</button></div>
    <h4>Copies <span className="cnt">{ticked.size} of {g.uses.length}</span><button className="lnk dc-all" onClick={() => setTicked(ticked.size === g.uses.length ? new Set() : new Set(g.uses.map(key)))}>{ticked.size === g.uses.length ? "Untick all" : "Tick all"}</button></h4>
    <div className="dc-uses">{g.uses.map((u) => { const k = key(u), t = deck.pictures.get(u.slug)?.title ?? u.slug, d = Object.keys(u.differs).filter((x) => x !== "text"); return (
      <div key={k} className={`dc-use${ticked.has(k) ? "" : " off"}`}>
        <label><Marked src={thumbs.get(entry(u.slug))} size={deck.pictures.get(u.slug)?.size ?? deck.size} boxes={[u.box]} /><input type="checkbox" checked={ticked.has(k)} onChange={() => flip(k)} aria-label={`${t}: include it`} /></label>
        <button className="lnk" onClick={() => onGo(u.slug, null)} title={`Go to “${t}”`}>{t}</button>
        <small>{g.kind === "size" && u.text ? `“${u.text}”` : d.length ? `own ${overName(d)}` : ""}</small>
      </div>); })}</div>
  </aside>;
}
