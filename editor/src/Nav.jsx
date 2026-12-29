// The slide list: the library's sidebar, with its four views, made into the editor's way round the deck. You can also
// change the talk's structure here: drag rows, right-click for the menu, or use the keys while the list has focus.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { I } from "./icons.jsx";

export const VIEWS = [["outline", "Outline", I.outline], ["filmstrip", "Filmstrip", I.filmstrip], ["strips", "Rows and strips", I.strips], ["map", "Section map", I.map]];

const NONE = new Map();
const thumbOf = (r, thumbs) => thumbs.get(r.entries[0]) ?? null;
function Thumb({ src, className = "" }) {
  return src ? <img className={className} src={src} alt="" draggable={false} /> : <span className={`ph ${className}`} />;
}
// Rename in place: double-click a row, or Enter / F2 in the list. Escape leaves it as it was.
function Rename({ r, onRename }) {
  return <input className="rename" autoFocus defaultValue={r.title} aria-label="New name" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
    onFocus={(e) => e.target.select()}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } if (e.key === "Escape") { e.target.dataset.cancel = 1; e.target.blur(); } }}
    onBlur={(e) => { onRename(r, e.target.dataset.cancel ? null : e.target.value); setTimeout(() => document.querySelector(".nav .tree")?.focus(), 0); }} />;
}

export function Nav({ rows, thumbs, cur, view, setView, onOpen, changed, stats, isCurrent, onMenu, onMove, renaming, onRename, onStartRename, marks = NONE, shelf }) {
  const box = useRef();
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [drag, setDrag] = useState(null); // { from: row id, over: row id, after }
  // keep the current row in sight (scrolling the list only, never the page)
  useEffect(() => {
    const t = box.current, el = t?.querySelector(".on");
    if (!el) return;
    const a = el.getBoundingClientRect(), b = t.getBoundingClientRect();
    if (a.top < b.top) t.scrollTop -= b.top - a.top + 8; else if (a.bottom > b.bottom) t.scrollTop += a.bottom - b.bottom + 8;
  }, [cur, view]);

  // nested slides hide under a collapsed one; a section hides its slides
  const kidsOf = (k) => { const lv = level(rows[k]); let n = 0; for (let j = k + 1; j < rows.length && level(rows[j]) > lv; j++) n++; return n; };
  const visible = [];
  let hideBelow = null;
  rows.forEach((r, k) => {
    if (hideBelow != null && level(r) > hideBelow) return;
    hideBelow = collapsed.has(r.id) ? level(r) : null;
    visible.push([r, k]);
  });
  const toggle = (id) => setCollapsed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const caret = (r, k) => kidsOf(k) || (view === "strips" && r.kind === "slide" && r.steps > 1)
    ? <span className={`caret${collapsed.has(r.id) ? "" : " open"}`} onClick={(e) => { e.stopPropagation(); toggle(r.id); }}>{I.caret}</span> : <span className="caret" />;
  const dot = (r) => (changed.has(r.id) ? <span className="agent-dot" title="Changed in the files, outside the editor" /> : null);
  const badge = (r) => (r.steps > 1 ? <span className="stk" title={`${r.steps} build steps`}>{I.stack}{r.steps}</span> : null);
  const mark = (r) => (r.kind === "agenda" ? <span className="secmark" title="The agenda: open it to pick its style and settings">{I.agenda}</span>
    : r.kind === "section" ? <span className={`secmark${r.off ? " off" : ""}`} title={`${r.off ? "A section that isn't on the agenda: its slides play in their place" : "A section: open it to see its card on the agenda"}${r.skip ? ". Skipped when presenting" : ""}`}>{I.section}</span> : null);
  const cls = (r, base) => [base, `k-${r.kind}`, r.skip && "skip", isCurrent(r) && "on", marks.has(r.id) && "pink", drag?.over === r.id && drag.from !== r.id && (drag.after ? "drop-after" : "drop-before")].filter(Boolean).join(" ");
  const movable = (r) => r.kind === "slide" || r.kind === "section";
  const common = (r) => ({
    "data-row": r.id, draggable: movable(r) && renaming !== r.id,
    onClick: (e) => { if (!e.target.closest(".caret") && !e.target.closest(".rename")) onOpen(r); },
    onDoubleClick: (e) => { if (movable(r) && !e.target.closest(".caret")) onStartRename(r); },
    onContextMenu: (e) => { e.preventDefault(); onOpen(r); onMenu({ x: e.clientX, y: e.clientY, row: r }); },
    onDragStart: (e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.title); setDrag({ from: r.id }); },
    onDragOver: (e) => { if (!drag) return; e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); const after = e.clientY > b.top + b.height / 2; if (drag.over !== r.id || drag.after !== after) setDrag({ ...drag, over: r.id, after }); },
    onDrop: (e) => { e.preventDefault(); if (drag?.over) onMove(rows.find((x) => x.id === drag.from), rows.find((x) => x.id === drag.over), drag.after, collapsed); setDrag(null); },
    onDragEnd: () => setDrag(null),
  });
  const name = (r, Tag = "span", className = "t") => (renaming === r.id ? <Rename r={r} onRename={onRename} /> : <Tag className={className}>{r.title}</Tag>);

  // slides that use the component you're pointing at: a collapsed row says how many are inside it
  const inside = (k) => { let n = 0; for (let j = k + 1, e = k + 1 + kidsOf(k); j < e; j++) if (marks.has(rows[j].id)) n++; return n; };
  const hiddenIn = (r, k) => { const n = marks.size && collapsed.has(r.id) ? inside(k) : 0; return n ? <span className="mk-n" data-n={n} title={`${n} in here`}>{n}</span> : null; };
  const [off, setOff] = useState({ up: 0, down: 0, ticks: [] });
  const look = () => {
    const t = box.current; if (!t) return;
    if (!marks.size) return setOff((o) => (o.up || o.down || o.ticks.length ? { up: 0, down: 0, ticks: [] } : o));
    const b = t.getBoundingClientRect(), H = t.scrollHeight; let up = 0, down = 0; const ticks = [];
    for (const el of t.querySelectorAll("[data-row].pink, .mk-n:not(.info)")) { const r = el.getBoundingClientRect(), n = +(el.dataset.n ?? 1), mid = r.top + r.height / 2; if (mid < b.top) up += n; else if (mid > b.bottom) down += n; ticks.push((mid - b.top + t.scrollTop) / H); }
    setOff({ up, down, ticks: H > t.clientHeight + 4 ? ticks : [] });
  };
  useLayoutEffect(look, [marks, view, collapsed, rows]);
  const jump = (down) => { // to the next one out of sight
    const t = box.current, b = t.getBoundingClientRect(), els = [...t.querySelectorAll("[data-row].pink, .mk-n:not(.info)")].map((e) => e.getBoundingClientRect());
    const r = down ? els.find((e) => e.top + e.height / 2 > b.bottom) : els.filter((e) => e.top + e.height / 2 < b.top).at(-1);
    if (r) t.scrollTo({ top: t.scrollTop + r.top - b.top - t.clientHeight / 2, behavior: "smooth" });
  };

  let body;
  if (view === "outline") body = visible.map(([r, k]) => r.kind === "return"
    ? <div key={r.id} className={cls(r, "ret-mark")} {...common(r)} title="The talk goes back to the agenda here">↩ back to the agenda</div>
    : <div key={r.id} className={cls(r, "row")} style={{ paddingLeft: 4 + level(r) * 16 }} {...common(r)}>
        {caret(r, k)}{mark(r)}{name(r)}{dot(r)}{badge(r)}
        {hiddenIn(r, k)}{collapsed.has(r.id) && kidsOf(k) ? <span className="cnt">{kidsOf(k)}</span> : null}
      </div>);
  else if (view === "filmstrip") body = visible.map(([r, k]) => r.kind === "return"
    ? <div key={r.id} className={cls(r, "ret-mark")} {...common(r)}>↩ back to the agenda</div>
    : <div key={r.id} className={cls(r, "fs")} {...common(r)}>
        <div className="g">{caret(r, k)}</div>
        <div className="b" style={{ marginLeft: Math.max(0, level(r) - 1) * 14 }}>
          {r.kind === "slide"
            ? <><div className={`card${r.steps > 1 ? " stack" : ""}`}><Thumb src={thumbOf(r, thumbs)} />{r.steps > 1 && <span className="badge">{I.stack}{r.steps}</span>}{dot(r)}</div>{hiddenIn(r, k)}{name(r, "div", "cap")}</>
            : <div className="sechead">{mark(r)}{renaming === r.id ? <Rename r={r} onRename={onRename} /> : <b>{r.title}</b>}{hiddenIn(r, k)}{r.kind === "section" && <span className="cnt">{kidsOf(k)}</span>}</div>}
        </div>
      </div>);
  else if (view === "strips") body = visible.map(([r, k]) => r.kind === "slide"
    ? <div key={r.id} className={cls(r, "tr")} style={{ paddingLeft: 2 + Math.max(0, level(r) - 1) * 14 }} {...common(r)}>
        {caret(r, k)}<Thumb src={thumbOf(r, thumbs)} />{name(r)}{hiddenIn(r, k)}{dot(r)}{badge(r)}
        {r.steps > 1 && !collapsed.has(r.id) && <div className="strip">{r.strip.slice(1).map((m) => <Thumb key={m.ref} className={marks.get(r.id)?.has(m.ref) ? "mk" : ""} src={m.i >= 0 ? thumbs.get(m.i) : null} />)}</div>}
      </div>
    : r.kind === "return" ? <div key={r.id} className={cls(r, "ret-mark")} {...common(r)}>↩ back to the agenda</div>
    : <div key={r.id} className={cls(r, "row")} style={{ paddingLeft: 4 }} {...common(r)}>{caret(r, k)}{mark(r)}{name(r)}{hiddenIn(r, k)}</div>);
  else body = sectionsOf(rows).map(({ head, cells }) => (
    <div key={head.id} className={`sec${isCurrent(head) || cells.some(isCurrent) ? " cur" : ""}`}>
      <div className="h" {...(head.entries ? common(head) : {})} onClick={() => onOpen(head)}>{mark(head)}{renaming === head.id ? <Rename r={head} onRename={onRename} /> : <b>{head.title}</b>}{(() => { const n = cells.filter((x) => marks.has(x.id)).length; return n ? <span className="mk-n info">{n}</span> : null; })()}<span className="cnt">{cells.length}</span></div>
      <div className="grid">{cells.map((c) => (
        <div key={c.id} {...common(c)} className={`cell${isCurrent(c) ? " on" : ""}${marks.has(c.id) ? " pink" : ""}${drag?.over === c.id && drag.from !== c.id ? (drag.after ? " drop-after" : " drop-before") : ""}`} title={c.title}>
          <Thumb src={thumbOf(c, thumbs)} />{c.steps > 1 && <span className="bar" />}{changed.has(c.id) && <span className="agent-dot" />}
        </div>))}</div>
    </div>));

  return (
    <nav className="nav" aria-label="Slides">
      <div className="treebox">
      <div className={`tree v-${view}`} ref={box} onScroll={look} tabIndex={0} role="tree" aria-label="Slide list. Right-click a slide, or press Shift F10, for what you can do with it"
        onKeyDown={(e) => { if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") { e.preventDefault(); const el = box.current.querySelector(".on"), b = el?.getBoundingClientRect(), r = rows.find(isCurrent); if (r && b) onMenu({ x: b.left + 24, y: b.bottom, row: r }); } }}>{body}</div>
        {off.up > 0 && <button className="mk-edge up" onClick={() => jump(false)}>↑ {off.up} more</button>}
        {off.down > 0 && <button className="mk-edge down" onClick={() => jump(true)}>↓ {off.down} more</button>}
        {off.ticks.map((y, i) => <i key={i} className="mk-tick" style={{ top: `${y * 100}%` }} />)}
      </div>
      {shelf}
      <footer>
        <span className="stats">{stats}</span>
        <span className="views" role="radiogroup" aria-label="List view">{VIEWS.map(([k, name, icon], n) => (
          <button key={k} role="radio" aria-checked={k === view} aria-label={name} className={k === view ? "on" : ""} title={`${name} (⌥${n + 1})`} onClick={() => setView(k)}>{icon}</button>))}</span>
      </footer>
    </nav>
  );
}

export const level = (r) => (r.kind === "agenda" || r.kind === "section" ? 0 : Math.max(1, r.level));
function sectionsOf(rows) {
  const out = [];
  for (const r of rows) {
    if (r.kind === "agenda" || r.kind === "section") out.push({ head: r, cells: [] });
    else if (r.kind === "slide") { if (!out.length) out.push({ head: { id: "start", kind: "section", title: "Start" }, cells: [] }); out.at(-1).cells.push(r); }
  }
  return out;
}

/** What you can do with a row: the same as its keys in the list. */
export function Menu({ menu, close, act, canSection }) {
  const ref = useRef(), r = menu.row;
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  useEffect(() => {
    const off = (e) => { if (!e.target.closest(".menu")) close(); };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("mousedown", off); addEventListener("keydown", esc, true);
    setTimeout(() => ref.current?.querySelector("button:not(:disabled)")?.focus(), 0);
    return () => { removeEventListener("mousedown", off); removeEventListener("keydown", esc, true); };
  }, []);
  useLayoutEffect(() => { // keep it on screen: open upwards near the bottom
    const b = ref.current.getBoundingClientRect();
    setPos({ left: Math.min(menu.x, innerWidth - b.width - 8), top: menu.y + b.height > innerHeight - 8 ? Math.max(8, menu.y - b.height) : menu.y });
  }, [menu.x, menu.y]);
  const slide = r?.kind === "slide", sec = r?.kind === "section", fixed = !slide && !sec;
  const E = [["new", "New slide", "⇧⌘N"], ["dup", "Duplicate", "⌘D", !slide], ["rename", "Rename", "↩", fixed], ["del", sec ? "Delete section…" : "Delete", "⌫", fixed], "-",
    ["indent", "Indent", "Tab", !slide], ["outdent", "Outdent", "⇧Tab", !slide], "-", ["section", "New section above", "", !canSection || r?.kind === "agenda"]];
  const keys = (e) => {
    const bs = [...ref.current.querySelectorAll("button:not(:disabled)")], i = bs.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus(); }
  };
  return (
    <div className="menu" ref={ref} style={pos} role="menu" onKeyDown={keys}>
      {E.map((e, k) => e === "-" ? <hr key={k} /> : <button key={k} role="menuitem" disabled={e[3]} onClick={() => { close(); act(e[0], r); }}><span>{e[1]}</span>{e[2] && <kbd>{e[2]}</kbd>}</button>)}
    </div>
  );
}
