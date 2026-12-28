// The slide list: the library's sidebar, with its four views, made into the editor's way round the deck.
import { useEffect, useRef, useState } from "react";
import { I } from "./icons.jsx";

export const VIEWS = [["outline", "Outline", I.outline], ["filmstrip", "Filmstrip", I.filmstrip], ["strips", "Rows and strips", I.strips], ["map", "Section map", I.map]];

const thumbOf = (r, thumbs) => thumbs.get(r.entries[0]) ?? null;
function Thumb({ src, className = "" }) {
  return src ? <img className={className} src={src} alt="" draggable={false} /> : <span className={`ph ${className}`} />;
}

export function Nav({ rows, thumbs, cur, view, setView, onOpen, changed, stats, isCurrent }) {
  const box = useRef();
  const [collapsed, setCollapsed] = useState(() => new Set());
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
  const caret = (r, k) => kidsOf(k) || (view === "strips" && r.kind === "slide" && r.entries.length > 1)
    ? <span className={`caret${collapsed.has(r.id) ? "" : " open"}`} onClick={(e) => { e.stopPropagation(); toggle(r.id); }}>{I.caret}</span> : <span className="caret" />;
  const dot = (r) => (changed.has(r.id) ? <span className="agent-dot" title="Changed in the files, outside the editor" /> : null);
  const badge = (r) => (r.steps > 1 ? <span className="stk" title={`${r.steps} build steps`}>{I.stack}{r.steps}</span> : null);
  const mark = (r) => (r.kind === "agenda" ? <span className="secmark" title="Made by Excalideck from the agenda board">{I.agenda}</span>
    : r.kind === "section" ? <span className="secmark" title="A section: its title card is made from the agenda board">{I.section}</span> : null);
  const cls = (r, base) => [base, `k-${r.kind}`, isCurrent(r) && "on"].filter(Boolean).join(" ");
  const common = (r) => ({ "data-row": r.id, onClick: (e) => { if (!e.target.closest(".caret")) onOpen(r); } });

  let body;
  if (view === "outline") body = visible.map(([r, k]) => r.kind === "return"
    ? <div key={r.id} className={cls(r, "ret-mark")} {...common(r)} title="The talk goes back to the agenda here">↩ back to the agenda</div>
    : <div key={r.id} className={cls(r, "row")} style={{ paddingLeft: 4 + level(r) * 16 }} {...common(r)}>
        {caret(r, k)}{mark(r)}<span className="t">{r.title}</span>{dot(r)}{badge(r)}
        {collapsed.has(r.id) && kidsOf(k) ? <span className="cnt">{kidsOf(k)}</span> : null}
      </div>);
  else if (view === "filmstrip") body = visible.map(([r, k]) => r.kind === "return"
    ? <div key={r.id} className={cls(r, "ret-mark")} {...common(r)}>↩ back to the agenda</div>
    : <div key={r.id} className={cls(r, "fs")} {...common(r)}>
        <div className="g">{caret(r, k)}</div>
        <div className="b" style={{ marginLeft: Math.max(0, level(r) - 1) * 14 }}>
          {r.kind === "slide"
            ? <><div className={`card${r.steps > 1 ? " stack" : ""}`}><Thumb src={thumbOf(r, thumbs)} />{r.steps > 1 && <span className="badge">{I.stack}{r.steps}</span>}{dot(r)}</div><div className="cap">{r.title}</div></>
            : <div className="sechead">{mark(r)}<b>{r.title}</b>{r.kind === "section" && <span className="cnt">{kidsOf(k)}</span>}</div>}
        </div>
      </div>);
  else if (view === "strips") body = visible.map(([r, k]) => r.kind === "slide"
    ? <div key={r.id} className={cls(r, "tr")} style={{ paddingLeft: 2 + Math.max(0, level(r) - 1) * 14 }} {...common(r)}>
        {caret(r, k)}<Thumb src={thumbOf(r, thumbs)} /><span className="t">{r.title}</span>{dot(r)}{badge(r)}
        {r.entries.length > 1 && !collapsed.has(r.id) && <div className="strip">{r.entries.slice(1).map((i) => <Thumb key={i} src={thumbs.get(i)} />)}</div>}
      </div>
    : r.kind === "return" ? <div key={r.id} className={cls(r, "ret-mark")} {...common(r)}>↩ back to the agenda</div>
    : <div key={r.id} className={cls(r, "row")} style={{ paddingLeft: 4 }} {...common(r)}>{caret(r, k)}{mark(r)}<span className="t">{r.title}</span></div>);
  else body = sectionsOf(rows).map(({ head, cells }) => (
    <div key={head.id} className={`sec${isCurrent(head) || cells.some(isCurrent) ? " cur" : ""}`}>
      <div className="h" data-row={head.id} onClick={() => onOpen(head)}>{mark(head)}<b>{head.title}</b><span className="cnt">{cells.length}</span></div>
      <div className="grid">{cells.map((c) => (
        <div key={c.id} data-row={c.id} className={`cell${isCurrent(c) ? " on" : ""}`} onClick={() => onOpen(c)} title={c.title}>
          <Thumb src={thumbOf(c, thumbs)} />{c.steps > 1 && <span className="bar" />}{changed.has(c.id) && <span className="agent-dot" />}
        </div>))}</div>
    </div>));

  return (
    <nav className="nav" aria-label="Slides">
      <div className={`tree v-${view}`} ref={box} tabIndex={0} role="tree" aria-label="Slide list">{body}</div>
      <footer>
        <span className="stats">{stats}</span>
        <span className="views" role="radiogroup" aria-label="List view">{VIEWS.map(([k, name, icon], n) => (
          <button key={k} role="radio" aria-checked={k === view} aria-label={name} className={k === view ? "on" : ""} title={`${name} (⌥${n + 1})`} onClick={() => setView(k)}>{icon}</button>))}</span>
      </footer>
    </nav>
  );
}

const level = (r) => (r.kind === "agenda" || r.kind === "section" ? 0 : Math.max(1, r.level));
function sectionsOf(rows) {
  const out = [];
  for (const r of rows) {
    if (r.kind === "agenda" || r.kind === "section") out.push({ head: r, cells: [] });
    else if (r.kind === "slide") { if (!out.length) out.push({ head: { id: "start", kind: "section", title: "Start", entries: [] }, cells: [] }); out.at(-1).cells.push(r); }
  }
  return out;
}
