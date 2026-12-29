// The deck's own things, between the slide list and its footer. Lines at first, pictures once there are a few.
import { I } from "./icons.jsx";
import { Pic } from "./Pictures.jsx";

const PICTURES_FROM = 4; // fewer than this look lost in a row of pictures

export function Shelf({ deck, uses, cands, on, seen, open, onHover, onDragName }) {
  const names = [...deck.components.keys()].sort((a, b) => (uses.get(b)?.slides.length ?? 0) - (uses.get(a)?.slides.length ?? 0)), n = names.length, k = cands.length;
  const all = () => open(null), found = () => open({ kind: "suggested" });
  if (n >= PICTURES_FROM) {
    return (
      <section className="shelf pics" aria-label="This deck">
        <div className="sh-head"><button className={`sh-link${on ? " on" : ""}`} onClick={all}>{I.comp} Components <span className="sh-n">{n}</span></button>
          {k > 0 && <button className={`sh-more${seen ? "" : " new"}`} onClick={found} title={`${k} suggested components`}>{I.sparkle}{k}<span className="w"> suggested</span></button>}</div>
        <div className="sh-tiles">
          {names.map((name) => <button key={name} className="sh-tile" title={name} aria-label={name} draggable onDragStart={(e) => onDragName(e, name)} onClick={() => open({ kind: "comp", id: name })} onMouseEnter={() => onHover({ kind: "comp", id: name })} onMouseLeave={() => onHover(null)} onFocus={() => onHover({ kind: "comp", id: name })} onBlur={() => onHover(null)}><Pic deck={deck} name={name} /></button>)}
        </div>
      </section>);
  }
  return (
    <section className="shelf lines" aria-label="This deck">
      <button className={`sh-row${on ? " on" : ""}`} onClick={all}><span className="ic">{I.comp}</span><span className="t">Components</span><span className={n ? "sh-n" : "sh-none"}>{n || "none yet"}</span></button>
      {k > 0 && <button className="sh-row sub" onClick={found} title="Things drawn again and again, which could be components"><span className="ic">{I.sparkle}</span><span className="t">Suggested components</span><span className={`sh-n${seen ? "" : " new"}`}>{k}</span></button>}
    </section>);
}
