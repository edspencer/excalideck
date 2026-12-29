// The deck's name at the top left, and its menu: go to another deck, or export this one.
import { useEffect, useRef, useState } from "react";

const SHOWN = 7; // the rest are a click away, in the library

/** `go(url)` saves, then leaves; `exportAs("zip" | "excalidraw")`. */
export function DeckMenu({ store, id, name, title, go, exportAs }) {
  const [open, setOpen] = useState(false), [decks, setDecks] = useState(null), ref = useRef(), button = useRef();
  useEffect(() => {
    if (!open) return;
    let here = true;
    store.list().then((doc) => {
      const all = doc.groups.flatMap((g) => g.decks.filter((d) => d.id !== id && d.folder && !d.missing).map((d) => ({ ...d, where: [g.kind === "folder" && g.name, d.dir].filter(Boolean).join("/") })));
      if (here) setDecks(all.sort((a, b) => (b.changed ?? 0) - (a.changed ?? 0)).slice(0, SHOWN));
    }).catch(() => here && setDecks([]));
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); button.current?.focus(); } };
    addEventListener("mousedown", off); addEventListener("keydown", esc, true);
    setTimeout(() => ref.current?.querySelector(".menu button")?.focus(), 0);
    return () => { here = false; removeEventListener("mousedown", off); removeEventListener("keydown", esc, true); };
  }, [open]);
  const keys = (e) => {
    const bs = [...ref.current.querySelectorAll(".menu button")], i = bs.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus(); }
    e.stopPropagation(); // the slide's own keys stay out of it
  };
  const item = (key, label, run, more) => <button key={key} role="menuitem" onClick={() => { setOpen(false); run(); }}><span>{label}{more?.about && <small>{more.about}</small>}</span>{more?.side && <kbd>{more.side}</kbd>}</button>;
  const twice = (d) => decks.some((x) => x !== d && x.name === d.name) || d.name === name;
  return (
    <div className="deckmenu" ref={ref}>
      <button className="deckname" ref={button} aria-haspopup="menu" aria-expanded={open} title={title} onClick={() => setOpen(!open)}>
        <span>{name}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 L6 7.5 L9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
      {open && <div className="menu" role="menu" onKeyDown={keys}>
        {decks?.length > 0 && <p>Switch to</p>}
        {decks?.map((d) => item(d.id, d.name, () => go(`/editor/?deck=${encodeURIComponent(d.id)}`), { side: twice(d) && d.where }))}
        {item("all", "All decks…", () => go("/library/"))}
        <hr />
        {item("zip", "Export as .zip", () => exportAs("zip"), { about: "The whole deck, as a folder of files" })}
        {item("one", "Export as .excalidraw", () => exportAs("excalidraw"), { about: "One file, to open in Excalidraw" })}
      </div>}
    </div>
  );
}
