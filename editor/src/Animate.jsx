// The inspector's Animate tab: how a slide or step arrives (its [tags]) and the order its new shapes appear in (its
// timing line). It reads both from the deck and writes them back through `write`, one change at a time.
import { useEffect, useMemo, useState } from "react";
import { nameOf } from "./words.js";
import { I } from "./icons.jsx";

export const MOVES = [["morph", "Morph"], ["zoom", "Zoom"], ["fade", "Fade"], ["cut", "Cut"]];
const ALL_MOVES = ["morph", "zoom", "camera", "fade", "cut"];
export const APPEARS = [["fade", "Fade"], ["pop", "Pop"], ["draw", "Draw"], ["rise", "Rise"]];
const SPEEDS = [[0.6, "Fast", "fast"], [1, "Normal", null], [1.6, "Slow", "slow"]];
const HINT = { morph: "Shapes on both slides glide to their new place.", zoom: "The camera zooms into the shape both slides share.", camera: "The camera moves, as on the agenda.", fade: "The old slide fades out, this one fades in.", cut: "No animation." };

/** The tags string as settings, keeping any tag it doesn't know. */
export function readTags(tags = "") {
  const t = tags.split(/[\s,]+/).filter(Boolean), out = { move: "morph", appear: "fade", speed: 1, rest: [] };
  for (const x of t) {
    if (ALL_MOVES.includes(x) && out.move === "morph" && x !== "morph") out.move = x;
    else if (x === "morph") continue;
    else if (APPEARS.some(([k]) => k === x)) out.appear = x;
    else if (x === "slow") out.speed = 1.6; else if (x === "fast") out.speed = 0.6; else if (x === "normal") out.speed = 1;
    else if (/^speed=/.test(x) && parseFloat(x.slice(6)) > 0) out.speed = parseFloat(x.slice(6));
    else out.rest.push(x);
  }
  return out;
}
export function writeTags(s) {
  const sp = SPEEDS.find(([v]) => v === s.speed);
  return [s.move !== "morph" ? s.move : null, s.appear !== "fade" ? s.appear : null, sp ? sp[2] : `speed=${s.speed}`, ...s.rest].filter(Boolean).join(" ");
}

// A number box you can type freely in ("0.", "0.8"); it reports only valid values
function Num({ value, min = 0, step = 0.1, onValue, ...rest }) {
  const [txt, setTxt] = useState(String(value));
  useEffect(() => { if (+txt !== value) setTxt(String(value)); }, [value]);
  return <input type="number" step={step} min={min} value={txt} {...rest}
    onChange={(e) => { setTxt(e.target.value); const v = parseFloat(e.target.value); if (Number.isFinite(v) && v >= min && !(min > 0 && v === 0)) onValue(v); }}
    onBlur={() => { const v = parseFloat(txt); if (!Number.isFinite(v) || v < min || (min > 0 && v === 0)) setTxt(String(value)); }} />;
}
const seg = (opts, val, set, label) => (
  <div className="seg" role="radiogroup" aria-label={label}>{opts.map(([k, l]) => <button key={k} role="radio" aria-checked={val === k} className={val === k ? "on" : ""} onClick={() => set(k)}>{l}</button>)}</div>
);

/**
 * head: the slide's or step's header ({ tags, timing }); stepNo; els: what the canvas shows (Excalidraw elements);
 * prevIds: what the step before had (null on a slide's first step); write({ tags } | { timing }); preview([[id, s]]).
 */
export function Animate({ head, stepNo, els, prevIds, write, preview, playing, readOnly }) {
  const tags = readTags(head?.tags);
  const timing = head?.timing ?? null;
  // what arrives: on a first step everything, later what the step adds; labels ride with their shape
  const arriving = useMemo(() => {
    const top = (els || []).filter((e) => !e.isDeleted && e.id !== "__page" && !e.locked && !(e.type === "text" && e.containerId) && (!prevIds || !prevIds.has(e.id)));
    // whole components arrive as one: their parts' ids are "instance.part"
    const seen = new Set(), out = [];
    for (const e of [...top].sort((a, b) => Math.round(a.y / 60) - Math.round(b.y / 60) || a.x - b.x)) {
      const id = e.id.includes(".") ? e.id.split(".")[0] : e.id;
      if (!seen.has(id)) { seen.add(id); out.push({ id, el: e }); }
    }
    return out;
  }, [els, prevIds]);
  const [dragId, setDragId] = useState(null);

  // the order and groups, as the timing line says (anything it doesn't list goes last, in reading order)
  const groups = useMemo(() => {
    if (!timing) return null;
    const ids = new Set(arriving.map((a) => a.id)), gs = timing.groups.map((g) => g.filter((id) => ids.has(id))).filter((g) => g.length);
    const listed = new Set(gs.flat()), rest = arriving.map((a) => a.id).filter((id) => !listed.has(id));
    if (rest.length) gs.push(rest);
    return gs;
  }, [timing, arriving]);
  const flat = groups ? groups.flatMap((g, gi) => g.map((id, k) => ({ id, gi, opens: k === 0 && gi > 0 }))) : arriving.map((a) => ({ id: a.id, gi: 0, opens: false }));
  const within = timing?.within ?? 0.5, between = timing?.between ?? 1;
  const times = []; let t = 0;
  flat.forEach((x, i) => { if (i) t += x.opens ? between : within; times.push(t); });
  const auto = flat.map((_, i) => (i * Math.min(0.11, 1.3 / Math.max(1, flat.length))) * tags.speed);
  const T = timing ? times : auto, span = Math.max(1.5, (T.at(-1) ?? 0) + 0.8);
  const label = (id) => { const n = nameOf(id, els), q = /“(.*)”/.exec(n); return q ? q[1].replace(/^[•\-*]\s*/, "") : n.replace(/^(the|an?) /, "").replace(/^./, (c) => c.toUpperCase()); };

  const setTags = (patch) => write({ tags: writeTags({ ...tags, ...patch }) });
  const setTiming = (gs, w = within, b = between) => write({ timing: { within: w, between: b, groups: gs.filter((g) => g.length), pre: timing?.pre } });
  const toggleBreak = (i) => { // start a new group at flat[i], or join it to the group above
    const gs = groups.map((g) => [...g]), x = flat[i];
    if (x.opens) { gs[x.gi - 1].push(...gs[x.gi]); gs.splice(x.gi, 1); }
    else { const k = gs[x.gi].indexOf(x.id); gs.splice(x.gi + 1, 0, gs[x.gi].splice(k)); }
    setTiming(gs);
  };
  const dropOn = (overId) => { // move dragId to just before overId, in overId's group
    if (!dragId || dragId === overId) return;
    const gs = groups.map((g) => g.filter((id) => id !== dragId)), gi = gs.findIndex((g) => g.includes(overId));
    gs[gi].splice(gs[gi].indexOf(overId), 0, dragId);
    setTiming(gs); setDragId(null);
  };
  const nGroups = groups ? groups.length : 1;
  const what = stepNo > 1 ? `step ${stepNo}` : "the slide";

  return (
    <div className="pane animate">
      <h4>{stepNo > 1 ? `How step ${stepNo} arrives` : "How the slide arrives"}</h4>
      <div className="field"><span>Move</span>{seg(MOVES, tags.move === "camera" ? "zoom" : tags.move, (v) => setTags({ move: v }), "Move")}</div>
      <p className="hint">{HINT[tags.move]}</p>
      <div className="field"><span>Speed</span><div className="row2">{seg(SPEEDS.map(([v, l]) => [v, l]), SPEEDS.some(([v]) => v === tags.speed) ? tags.speed : null, (v) => setTags({ speed: v }), "Speed")}
        <label className="num" title="Any multiplier: 0.8 is a little faster">×<Num min={0.1} value={tags.speed} onValue={(v) => setTags({ speed: v })} aria-label="Speed multiplier" /></label></div></div>
      <div className="field"><span>New shapes</span>{seg(APPEARS, tags.appear, (v) => setTags({ appear: v }), "How new shapes appear")}</div>

      <h4 className="sp">{stepNo > 1 ? `What step ${stepNo} adds, in order` : "Then, in this order"}<span className="cnt">{flat.length}</span></h4>
      <div className="seg wide" role="radiogroup" aria-label="Order">
        <button role="radio" aria-checked={!timing} className={timing ? "" : "on"} onClick={() => timing && write({ timing: null })}>Reading order</button>
        <button role="radio" aria-checked={!!timing} className={timing ? "on" : ""} onClick={() => !timing && setTiming([arriving.map((a) => a.id)])}>Set timing</button>
      </div>
      {!timing ? <p className="hint">Top to bottom, left to right, a moment apart. Choose “Set timing” to group things and space them out.</p> : (
        <div className="gaps">
          <label>Within a group<span><Num value={within} onValue={(v) => setTiming(groups, v, between)} aria-label="Seconds apart within a group" /> s apart</span></label>
          <label>Between groups<span><Num value={between} onValue={(v) => setTiming(groups, within, v)} aria-label="Seconds between groups" /> s</span></label>
        </div>)}
      <div className="tl">
        <div className="tl-head"><span>{timing ? `${nGroups} group${nGroups === 1 ? "" : "s"}` : ""}</span>
          <button className={`btn sm${playing ? " on" : ""}`} disabled={!flat.length} onClick={() => preview(flat.map((x, i) => [x.id, T[i]]))} title={`Play ${what}'s timing on the canvas`}>{I.play} Preview</button></div>
        <div className="axis">{Array.from({ length: Math.floor(span) + 1 }, (_, s) => <span key={s} style={{ left: `${(s / span) * 100}%` }}>{s}s</span>)}</div>
        {flat.map((x, i) => (
          <div key={x.id}>
            {timing && i > 0 && <button className={`brk${x.opens ? " on" : ""}`} onClick={() => toggleBreak(i)} title={x.opens ? "Join this to the group above" : "Start a new group here"}>
              <span>{x.opens ? `+${between}s · new group` : `+${within}s`}</span></button>}
            <div className={`tr-row${dragId === x.id ? " dragging" : ""}`} draggable={!!timing && !readOnly}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragId(x.id); }} onDragEnd={() => setDragId(null)}
              onDragOver={(e) => { if (dragId) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); dropOn(x.id); }}>
              {timing && <span className="grip">{I.grip}</span>}
              <span className="nm" title={label(x.id)}>{label(x.id)}</span>
              <span className="lane"><i style={{ left: `${(T[i] / span) * 100}%` }} /></span>
            </div>
          </div>))}
        {!flat.length && <p className="hint">{stepNo > 1 ? `Step ${stepNo} adds nothing new.` : "Nothing on the slide yet."}</p>}
      </div>
    </div>
  );
}
