// The agenda page. The cards are the sections. Pick a style; the board is drawn by the same player as Present, from
// the deck as compiled, so what you see here is what plays. Handles sit over each card: click to edit it, tick it to
// give it its own press in the walk-through, drag it to reorder. Every change is one write of deck.exd (`change`), so
// one undo; an agent's edits to the files show up here as they land.
import { useEffect, useMemo, useRef, useState } from "react";
import { AUTO_MIN, STYLE_LIST, STYLES, agendaPlan } from "../../src/deck/agenda.js";
import { setStyle, setTitle, setWalk, setReturn, setRouteEven, setSection, setBackground, setFooter, toSettings } from "../../src/deck/agenda-edit.js";
import { renameSection, addSection } from "../../src/deck/structure.js";
import { boardFrame, hitsOf, stylePreview, playRun, sceneOf } from "./agenda-view.js";
import { I } from "./icons.jsx";

const RET = [["auto", "Auto"], ["always", "Always"], ["never", "Never"]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DRAWING = { id: "drawing", name: "Your drawing", blurb: "The board you drew by hand. Its cards zoom to their sections, as it always has.", skipped: "Cards you don't tick are just not visited." };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// The real player in an iframe, showing a scene built here. A new scene loads behind the old one and swaps in once
// it's drawn, so edits don't flash. `live`: animated (Play, previews); otherwise a still of `frame`.
export function PlayerView({ scene, sig, frame = 0, live = false, onWin, className = "" }) {
  const [layers, setLayers] = useState([]);
  useEffect(() => {
    if (!scene) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(scene)], { type: "application/json" }));
    setLayers((L) => [...L.slice(-2), { id: Math.random().toString(36).slice(2), url, ready: false }]);
  }, [sig, frame]);
  useEffect(() => () => setLayers((L) => { L.forEach((l) => URL.revokeObjectURL(l.url)); return []; }), []);
  async function loaded(id, el) {
    const w = el.contentWindow;
    for (let t = 0; t < 100 && !w.__deck; t++) await sleep(30);
    await w.__deck?.ready; await sleep(live ? 60 : 220); // images decode
    setLayers((L) => { const i = L.findIndex((x) => x.id === id); if (i < 0) return L; L.slice(0, i).forEach((x) => URL.revokeObjectURL(x.url)); return L.slice(i).map((x) => (x.id === id ? { ...x, ready: true } : x)); });
    onWin?.(w);
  }
  return (
    <div className={`pv ${className}`}>
      {layers.map((l) => <iframe key={l.id} title="agenda" tabIndex={-1} className={l.ready ? "on" : ""} onLoad={(e) => loaded(l.id, e.currentTarget)}
        src={`/player/?${live ? "" : "static&"}nohud&file=${encodeURIComponent(l.url)}&frame=${frame + 1}`} />)}
    </div>
  );
}

// The background: one change when a colour is settled on, not one for each colour passed over in the picker
function Background({ color, own, set }) {
  const input = useRef(null), latest = useRef(set); latest.current = set;
  useEffect(() => {
    const el = input.current, on = () => latest.current("agenda background", (d) => setBackground(d, el.value));
    el.addEventListener("change", on); return () => el.removeEventListener("change", on);
  }, []);
  useEffect(() => { input.current.value = color ?? own; }, [color, own]);
  return <div className="ag-set">
    <label>Background <input ref={input} type="color" defaultValue={color ?? own} title="The agenda's background. Its text and marks change to suit." /></label>
    {color && <button className="lnk" onClick={() => set("the style's own background", (d) => setBackground(d, null))} title="Back to the style's own background">Reset</button>}
  </div>;
}

// One style's loop for the picker, drawn from your own sections and settings
function StylePreview({ deck, styleId, sig }) {
  const p = useMemo(() => { try { return stylePreview(deck, styleId); } catch { return null; } }, [sig, styleId]);
  const win = useRef(null), [i, setI] = useState(0);
  useEffect(() => {
    if (!p) return;
    const t = setTimeout(() => { const n = (i + 1) % p.n; setI(n); win.current?.__deck?.go(n); }, i === p.n - 1 ? 2200 : 1500);
    return () => clearTimeout(t);
  }, [i, p]);
  if (!p) return <div className="pv" />;
  return <PlayerView scene={p.scene} sig={sig + styleId} live onWin={(w) => { win.current = w; setI(0); }} />;
}

/**
 * deck: the deck as the files have it; slides: compileDeck(deck); thumbs: Map order index → picture of that slide;
 * sel / setSel: the selected section; change(label, fn): one undoable write; act: the slide list's actions;
 * openSlide(order index); present(slide index); editBoard(); askDelete(section row).
 */
export function Agenda({ deck: files, slides, rows, thumbs, sel, setSel, change, moveSection, openSlide, present, editBoard, askDelete, say, undo, upload }) {
  // a hand-arranged agenda (overview/focus/zoom lines) is read through the settings that say the same; the files only
  // change when you change something here
  const [deck, handMade] = useMemo(() => { if (!files.agenda?.legacy) return [files, null]; try { return [toSettings(files).deck, null]; } catch (e) { return [files, e.message]; } }, [files]);
  const ag = deck.agenda ?? { style: "spotlight", sections: [] };
  const style = ag.style === "drawing" ? DRAWING : STYLES[ag.style] ?? STYLES.spotlight;
  const plan = useMemo(() => agendaPlan(deck), [deck]);
  const cards = plan.cards, off = plan.sections.filter((s) => s.off);
  const [picker, setPicker] = useState(false);
  const [drag, setDrag] = useState(null);
  const [editTitle, setEditTitle] = useState(false);
  const [play, setPlay] = useState(null); // { i, steps, scene }
  const stage = useRef(), [P, setP] = useState(0); // the board's width in px; 0 until measured
  const [DW, DH] = deck.size;
  useEffect(() => {
    const el = stage.current, fit = () => { const r = el.getBoundingClientRect(); setP(Math.max(320, Math.min(r.width - 32, (r.height - 18) * DW / DH))); };
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, [DW, DH]);
  useEffect(() => { const on = (e) => { if (e.key === "Escape") { setPlay(null); setSel(null); setPicker(false); } }; addEventListener("keydown", on); return () => removeEventListener("keydown", on); }, []);

  const sig = useMemo(() => JSON.stringify([ag, deck.order.length, plan.cards.map((c) => [c.id, c.n, c.refs.map((i) => deck.order[i].ref)])]), [deck]);
  const bi = useMemo(() => boardFrame(slides), [slides]);
  const hits = useMemo(() => (bi >= 0 ? hitsOf(deck, slides, bi) : []), [slides, bi]);
  const boardScene = useMemo(() => (bi >= 0 ? { scene: sceneOf(deck, slides, [bi]), sig: sigOf(slides[bi]) } : null), [slides, bi]);
  const picks = plan.picks, walkOn = !!ag.walk;
  const sec = sel && plan.sections.find((x) => x.id === sel);
  const b = P / DW, firstBox = new Map(); hits.forEach((h) => { if (!firstBox.has(h.id)) firstBox.set(h.id, h); });

  // ── changes: each is one write, so one undo ──
  const set = (label, fn) => change(label, (d) => fn(d));
  const tick = (id, on) => set(on ? "give it a press in the walk-through" : "take it out of the walk-through", (d) => {
    const p = agendaPlan(d), now = new Set(p.picks.map((k) => p.cards[k].id));
    if (on) now.add(id); else now.delete(id);
    return setWalk(d, [...now]);
  });
  async function addCard() {
    const last = cards.at(-1);
    const r = await change("add a section", (d) => { const p = agendaPlan(d), l = p.cards.at(-1); return addSection(d, { at: l ? l.end : d.order.length }); }, () => null);
    if (r) { setSel(r.id); say("Added a section and its card. Give it slides in the slide list.", ["Undo", undo]); }
    return last;
  }
  const walkHint = !walkOn || !picks.length ? `Off: one press shows the agenda, the next goes into “${cards[0]?.title ?? "the first section"}”.`
    : picks.length === cards.length ? `Every item gets its own press. ${style.skipped}` : `${picks.length} of ${cards.length} get their own press. ${style.skipped}`;
  const opt = style.option, optOn = opt ? !ag.even : false;

  function startPlay() {
    setSel(null); setPicker(false);
    if (play) return setPlay(null);
    const r = playRun(deck, slides);
    if (!r.steps.length) return say("Nothing to play yet: add a section");
    setPlay({ i: -1, ...r, sig: Math.random() });
  }
  const playWin = useRef(null);
  useEffect(() => {
    if (!play || play.i < 0) return;
    const s = play.steps[play.i];
    playWin.current?.__deck?.go(s.f);
    const t = setTimeout(() => setPlay((p) => (p && p.i + 1 < p.steps.length ? { ...p, i: p.i + 1 } : null)), s.t);
    return () => clearTimeout(t);
  }, [play?.i, play?.sig]);

  const titleBox = hits.find((h) => h.id === "title");
  return (
    <div className={`agenda${play ? " playing" : ""}`} onMouseDown={(e) => { if (!e.target.closest(".ag-pop, .ag-hit, .ag-tile, .ag-picker, .ag-stylebtn, .ag-order")) { setSel(null); setPicker(false); } }}>
      <div className="ag-bar">
        <button className={`ag-stylebtn${picker ? " on" : ""}`} onClick={() => setPicker(!picker)} title="Choose how the agenda looks and moves">
          <span className="lbl">Style</span><b>{style.name}</b><span className="chev">▾</span>
        </button>
        <span className="ag-blurb">{style.blurb}</span>
        <div className="sp" />
        {ag.style === "drawing" && deck.board && <button className="btn" onClick={editBoard} title="Open the hand-drawn board in the canvas">Edit the board</button>}
        <button className={`btn${play ? " on" : ""}`} onClick={startPlay}>{play ? <>{I.close} Stop</> : <>{I.play} Play</>}</button>
        <button className="btn" onClick={() => present(Math.max(0, slides.findIndex((s) => s.phase === "open" || s.generated)))} title="Present the deck from the agenda, with the real player">Present</button>
      </div>
      <div className="ag-bar ag-bar2">
        <label className="ag-switch" title="Give agenda items their own press before the first section">
          <input type="checkbox" checked={walkOn} onChange={(e) => { const on = e.target.checked; set(on ? "walk through the agenda" : "no walk-through", (d) => setWalk(d, on ? "all" : null)); }} /><span className="knob" />Walk through the agenda
        </label>
        {walkOn && <span className="ag-allnone"><button className="lnk" onClick={() => set("walk through all", (d) => setWalk(d, "all"))}>All</button><button className="lnk" onClick={() => set("no walk-through", (d) => setWalk(d, null))}>None</button></span>}
        <div className="ag-set">
          <span>Return between sections</span>
          <div className="seg">{RET.map(([v, l]) => <button key={v} className={(ag.ret ?? "auto") === v ? "on" : ""} aria-pressed={(ag.ret ?? "auto") === v} onClick={() => (ag.ret ?? "auto") !== v && set("return setting", (d) => setReturn(d, v))} title={v === "auto" ? `After a section of ${AUTO_MIN} or more slides; otherwise straight to the next title card` : ""}>{l}</button>)}</div>
        </div>
        {opt && <label className="chk ag-opt"><input type="checkbox" checked={optOn} onChange={(e) => { const on = e.target.checked; set(opt.label, (d) => setRouteEven(d, !on)); }} /><span>{opt.label}</span></label>}
        {style !== DRAWING && <Background color={ag.background} own={style.bg} set={set} />}
        {style !== DRAWING && <label className="ag-set">Footer <input key={ag.footer ?? ""} className="ag-footer" defaultValue={ag.footer ?? ""} placeholder="None" title="A line of text under the whole agenda"
          onBlur={(e) => { const v = e.target.value.replace(/\s+/g, " ").trim(); if (v !== (ag.footer ?? "")) set("agenda footer", (d) => setFooter(d, v)); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = ag.footer ?? ""; e.target.blur(); } }} /></label>}
      </div>
      <div className="ag-hint">{handMade ? "This agenda was arranged by hand in ways these settings can't say, so it plays as it is. Changing a setting here rewrites it from the settings." : walkHint}</div>

      <div className="ag-stage" ref={stage}>
        <div className="board" style={{ width: P, height: (P * DH) / DW }}>
          {P > 0 && boardScene && <PlayerView scene={boardScene.scene} sig={boardScene.sig} className={play ? "hidden" : ""} />}
          {play && <PlayerView scene={play.scene} sig={play.sig} live onWin={(w) => { playWin.current = w; setPlay((p) => (p && p.i < 0 ? { ...p, i: 0 } : p)); }} />}
          {!play && hits.map((h) => {
            if (h.id === "title") return editTitle || ag.style === "drawing" ? null : <div key="title" className="ag-hit title" style={{ left: h.x * b, top: h.y * b, width: h.w * b, height: h.h * b }} onClick={() => setEditTitle(true)} title="Click to edit the agenda's title" />;
            const c = cards.find((x) => x.id === h.id); if (!c) return null;
            const picked = walkOn && picks.includes(c.k);
            return (
              <div key={h.id} className={`ag-hit${sel === c.id ? " sel" : ""}${drag?.over === c.id ? " drop" : ""}`} data-sec={c.id} style={{ left: h.x * b, top: h.y * b, width: h.w * b, height: h.h * b }}
                draggable onClick={() => setSel(sel === c.id ? null : c.id)} title={`${c.title}: click to edit, drag to reorder`}
                onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDrag({ id: c.id }); setSel(null); }}
                onDragOver={(e) => { if (!drag || drag.id === c.id) return; e.preventDefault(); if (drag.over !== c.id) setDrag({ ...drag, over: c.id }); }}
                onDrop={(e) => { e.preventDefault(); const from = cards.find((x) => x.id === drag?.id); if (from && from !== c) moveSection(from.id, c.id, from.k < c.k); setDrag(null); }} onDragEnd={() => setDrag(null)}>
                {walkOn && <button className={`ag-tick${picked ? " on" : ""}`} title={picked ? "Has its own press in the walk-through. Click to skip it." : "Skipped in the walk-through. Click to give it its own press."}
                  onClick={(e) => { e.stopPropagation(); tick(c.id, !picked); }}>{picked ? I.check : null}</button>}
              </div>);
          })}
          {editTitle && titleBox && <input className="ag-titleedit" autoFocus defaultValue={ag.title ?? "Agenda"} style={{ left: titleBox.x * b, top: titleBox.y * b, width: Math.max(titleBox.w * b, 260), height: titleBox.h * b, fontSize: Math.max(14, titleBox.h * b * 0.62) }}
            onBlur={(e) => { const v = e.target.value.replace(/\s+/g, " ").trim(); if (v && v !== (ag.title ?? "Agenda")) set("agenda title", (d) => setTitle(d, v)); setEditTitle(false); }} onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") setEditTitle(false); }} />}
          {play && play.i >= 0 && <div className="ag-cap"><span className="n">{play.i + 1}/{play.steps.length}</span>{play.steps[play.i].cap}</div>}
          {!cards.length && !play && <div className="ag-empty">No cards yet. Add a section below.</div>}
        </div>
        {picker && <div className="ag-picker" onMouseDown={(e) => e.stopPropagation()}>
          <div className="ag-picker-head"><b>Agenda style</b><span>Previews use your sections and settings. Titles, pictures, order and picks carry across styles{deck.agenda?.board ? ", and your drawing stays as it is" : ""}.</span></div>
          <div className="ag-styles">{[...STYLE_LIST, ...(deck.agenda?.board ? [DRAWING] : [])].map((st) => (
            <button key={st.id} className={`ag-style${st.id === ag.style ? " on" : ""}`} onClick={() => { if (st.id !== ag.style) set(`agenda style: ${st.name}`, (d) => setStyle(d, st.id)); setPicker(false); }}>
              <StylePreview deck={deck} styleId={st.id} sig={sig} />
              <b>{st.name}{st.id === ag.style && <small> · current</small>}</b><span>{st.blurb}</span>
            </button>))}</div>
        </div>}
        {sec && !sec.off && firstBox.get(sec.id) && !play && P > 0 &&
          <CardPop key={sec.id} deck={deck} files={files} plan={plan} c={cards.find((x) => x.id === sec.id)} box={firstBox.get(sec.id)} b={b} stage={stage} thumbs={thumbs}
            close={() => setSel(null)} set={set} openSlide={openSlide} walkOn={walkOn} tick={tick} moveSection={moveSection} askDelete={askDelete} rows={rows} say={say} undo={undo} upload={upload} />}
      </div>

      <div className="ag-order" title="What the talk does, from the agenda to the last card">
        <span className="chip a">Agenda{!walkOn || !picks.length ? " · one press" : ` · walk ${picks.length === cards.length ? "all" : picks.map((k) => k + 1).join(", ")}`}</span>
        {cards.map((c, i) => <span key={c.id} className="seq">
          <span className="arrow">→</span>
          <button className={`chip${sel === c.id ? " on" : ""}${c.skip ? " skip" : ""}`} onClick={() => setSel(c.id)} title={c.skip ? "Skipped when presenting" : ""}>{i + 1}. {c.title}<small>{c.n}</small></button>
          {plan.returnsAfter(i) && <button className="ret" title={`Comes back to the agenda after “${c.title}”. Click to change.`} onClick={() => setSel(c.id)}>↩ agenda</button>}
        </span>)}
      </div>

      <div className="ag-off">
        <span className="lbl">Not on the agenda <small>They still play, in their place, without a card</small></span>
        {off.map((s) => <button key={s.id} className={`ag-tile${sel === s.id ? " on" : ""}`} onClick={() => setSel(sel === s.id ? null : s.id)}>{I.section}<span>{s.title}</span><small>{plural(s.n, "slide")}</small></button>)}
        <button className="ag-tile add" onClick={addCard} title="Add a section and its card">{I.plus}<span>Section</span></button>
      </div>
      {sec && sec.off && !play && <OffPop s={sec} close={() => setSel(null)} set={set} askDelete={askDelete} rows={rows} />}
    </div>
  );
}
const sigOf = (s) => JSON.stringify([s.w, s.h, s.raw ?? s.elements, s.view, s.phase]);

// A section's own switch, the same on a card and off the agenda
function SkipSwitch({ s, set }) {
  return <label className="ag-switch sm" title="Its slides aren't shown when you present, unless you start Present on one of them">
    <input type="checkbox" checked={s.skip} onChange={(e) => { const on = e.target.checked; set(on ? "skip when presenting" : "show when presenting", (d) => setSection(d, s.id, { skip: on })); }} /><span className="knob" />Skip when presenting
  </label>;
}

// a card's settings, next to it
function CardPop({ deck, files, plan, c, box, b, stage, thumbs, close, set, openSlide, walkOn, tick, moveSection, askDelete, rows, say, undo, upload }) {
  if (!c || !stage.current) return null;
  const st = stage.current.getBoundingClientRect(), board = stage.current.querySelector(".board").getBoundingClientRect();
  const left0 = board.left - st.left + (box.x + box.w) * b + 10, fitsRight = left0 + 300 < st.width;
  const left = fitsRight ? left0 : Math.max(4, board.left - st.left + box.x * b - 310), top = Math.max(4, Math.min(board.top - st.top + box.y * b, st.height - 520));
  const ag = deck.agenda, k = c.k, last = k === plan.cards.length - 1, n = c.n;
  const autoSays = ag.ret === "always" ? "yes" : ag.ret === "never" ? "no" : n >= AUTO_MIN ? "yes" : "no";
  const want = c.def.picture ?? null, ret = c.def.ret ?? "auto";
  const ownImage = want && deck.images.has(want) ? want : null;
  const line = (ref) => files.order.findIndex((e) => e.ref === ref); // where the files have it (a hand-arranged agenda has more lines)
  const refs = c.refs.slice(0, 7).map((i) => ({ i: line(deck.order[i].ref), ref: deck.order[i].ref }));
  const cur = want === "none" ? "none" : want ?? refs[0]?.ref;
  const row = rows.find((r) => r.kind === "section" && r.section === c.id);
  const picked = walkOn && plan.picks.includes(k);
  return (
    <div className="ag-pop" style={{ left, top }} onMouseDown={(e) => e.stopPropagation()}>
      <input className="ag-name" defaultValue={c.title} autoFocus={c.title === "New section"} onFocus={(e) => c.title === "New section" && e.target.select()}
        onBlur={(e) => { const v = e.target.value.replace(/\s+/g, " ").trim(); if (v && v !== c.title) set("rename a section", (d) => renameSection(d, c.id, v)); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = c.title; e.target.blur(); } }} aria-label="Section title" />
      <div className="sub">{n ? plural(n, "slide") : "No slides yet: it's still an item"}{n > 0 && <button className="lnk" onClick={() => openSlide(line(deck.order[c.refs[0]].ref))}>Open its first slide</button>}</div>
      {walkOn && <label className="chk"><input type="checkbox" checked={picked} onChange={(e) => { const on = e.target.checked; tick(c.id, on); }} /><span>Its own press in the walk-through</span></label>}
      <h5>Picture <small>every style uses it</small></h5>
      <div className="pics">
        {ownImage && <button className={cur === ownImage ? "on" : ""} title="Its own picture" onClick={() => cur !== ownImage && set("card picture", (d) => setSection(d, c.id, { picture: ownImage }))}><img src={imageUrl(deck, ownImage)} alt="" /></button>}
        {refs.map(({ i, ref }, j) => <button key={ref} className={cur === ref ? "on" : ""} title={(deck.pictures.get(ref.split(":")[0])?.title ?? ref) + (j === 0 ? " (its first slide: the default)" : "")}
          onClick={() => cur !== ref && set("card picture", (d) => setSection(d, c.id, { picture: j === 0 && !ownImage ? null : ref }))}>{thumbs.get(i) ? <img src={thumbs.get(i)} alt="" /> : <span>{j + 1}</span>}</button>)}
        <button className={`up${cur === "none" ? " on" : ""}`} onClick={() => cur !== "none" && set("card picture", (d) => setSection(d, c.id, { picture: "none" }))}><span>None</span></button>
        <label className="up upload" title="A picture of your own: PNG, JPEG, GIF or WebP. It goes in the deck's images/ folder.">
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; const name = await upload(f, c.title || c.id); if (name) set("card picture", (d) => setSection(d, c.id, { picture: name })); }} />
          <span>Upload…</span></label>
      </div>
      <h5>Back to the agenda after it</h5>
      {last ? <p className="hint">It's the last item, so the talk doesn't come back.</p> : <>
        <div className="seg wide">{[["auto", `Auto (${autoSays})`], ["yes", "Yes"], ["no", "No"]].map(([v, l]) => <button key={v} className={ret === v ? "on" : ""} aria-pressed={ret === v} onClick={() => ret !== v && set("return after a section", (d) => setSection(d, c.id, { ret: v }))}>{l}</button>)}</div>
        <p className="hint">{ret === "auto" ? (!ag.ret ? `Auto comes back after ${AUTO_MIN} or more slides. This has ${n}.` : `Follows “${ag.ret === "always" ? "Always" : "Never"}” above.`) : "Just this section."}</p>
      </>}
      <h5>When presenting</h5>
      <SkipSwitch s={c} set={set} />
      <div className="pop-acts">
        <span className="mv">
          <button className="btn sm ghost" disabled={k === 0} title="Move it and its slides earlier" onClick={() => moveSection(c.id, plan.cards[k - 1].id, false)}>←</button>
          <button className="btn sm ghost" disabled={last} title="Move it and its slides later" onClick={() => moveSection(c.id, plan.cards[k + 1].id, true)}>→</button>
        </span>
        <button className="btn sm" onClick={async () => { close(); const r = await set("take a card off the agenda", (d) => setSection(d, c.id, { off: true })); if (r) say(`Took “${c.title}” off the agenda. Its slides still play.`, ["Undo", undo]); }}>Take off</button>
        <button className="btn sm ghost danger" onClick={() => { close(); if (row) askDelete(row); }}>Delete…</button>
      </div>
    </div>
  );
}
const imageUrl = (deck, name) => deck.images.get(name)?.dataURL;

function OffPop({ s, close, set, askDelete, rows }) {
  const row = rows.find((r) => r.kind === "section" && r.section === s.id);
  return (
    <div className="ag-pop off" onMouseDown={(e) => e.stopPropagation()}>
      <b>{s.title}</b>
      <div className="sub">{plural(s.n, "slide")}, played in its place without an agenda item or title card.</div>
      <SkipSwitch s={s} set={set} />
      <div className="pop-acts">
        <button className="btn sm primary" onClick={() => { set("put a card on the agenda", (d) => setSection(d, s.id, { off: false })); close(); }}>Put on the agenda</button>
        <button className="btn sm ghost danger" onClick={() => { close(); if (row) askDelete(row); }}>Delete section…</button>
      </div>
    </div>
  );
}
