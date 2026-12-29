// The Excalideck slide editor. One slide at a time in Excalidraw; the deck is the folder's files (session.js), and
// every change is a write to them. Nothing here keeps a copy of the deck that could drift from the files.
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import { Session } from "./session.js";
import { outline, entryOf, refOf, rowFor } from "../../src/deck/outline.js";
import { openScene, generatedScene, computeSave, filesToWrite, changedIds, plainCanvas, PAGE, page } from "./editing.js";
import { compileDeck, parseRef } from "../../src/deck/compile.js";
import { fromScene, openSlide, componentRef, componentOfRef } from "../../src/deck/edit.js";
import { makeComponent, placeComponent, resetCopy, overridesOf, ownOf, copiesOn, followers, applyToComponent, SIZE, dismissRepeat, restoreRepeats, placedHere, detachCopy, renameComponent, deleteComponent, usesOf, findRepeats, applyRepeats } from "../../src/deck/components.js";
import { componentSize } from "../../src/deck/compile.js";
import { Components, MakeDialog, DeleteDialog, filesChanged, overName } from "./Components.jsx";
import { DeckComponents } from "./DeckComponents.jsx";
import { Shelf } from "./Shelf.jsx";
import { tierOf, whereUsed } from "./suggestions.js";
import { cloneDeck } from "../../src/deck/edit.js";
import { parseItem } from "../../src/deck/deck.js";
import { componentName } from "../../src/deck/components.js";
import { addStep, deleteStep } from "../../src/deck/steps.js";
import { addSlide, duplicateBlock, deleteRow, renameSlide, renameSection, moveBlock, shiftBlock, depthRange, addSection, deleteSection, slideFrom } from "../../src/deck/structure.js";
import { explainAll } from "./words.js";
import { Animate } from "./Animate.jsx";
import { drawThumbs } from "./thumbs.js";
import { asImage, newPictures } from "./pictures.js";
import { download, exportExcalidraw, exportZip } from "../../src/store/transfer.js";
import { Nav, Menu, VIEWS } from "./Nav.jsx";
import { Splitter, useWidth, useWindowWidth, CANVAS_MIN } from "./Splitter.jsx";
import { I } from "./icons.jsx";
import { Agenda } from "./Agenda.jsx";
import { DeckMenu } from "./DeckMenu.jsx";
import { isSectionStart } from "../../src/deck/agenda.js";

const NEVER = CaptureUpdateAction.NEVER;
const SURROUND = "#e8eaef";
const UI = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, clearCanvas: false, changeViewBackgroundColor: false, toggleTheme: false }, tools: { image: true } };
const INITIAL = { elements: [], appState: { viewBackgroundColor: SURROUND, currentItemFontFamily: 5 } };
const NAV = { def: 292, min: 200, max: 480 }, INSP = { def: 316, min: 264, max: 460 }, FLOAT_BELOW = 520;
const versum = (els) => els.reduce((s, e) => s + e.version, els.length * 1e6);
const busyCanvas = (as) => !!(as.editingTextElement || as.newElement || as.multiElement || as.resizingElement || as.selectionElement || as.isResizing || as.isRotating);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const STORE = (key) => `excalideck.unsaved.${key}`;
const REMIND = 100; // changes since a deck in the browser was last exported before the editor says so
const DECK = new URLSearchParams(location.search).get("deck") ?? ""; // the deck's id in the library
const LIBRARY = "/library/";

export default function App({ store }) {
  const S = useRef(null); if (!S.current) S.current = new Session(store, DECK);
  const session = S.current;
  const [phase, setPhase] = useState("loading");
  const [offer, setOffer] = useState(null);
  const [, bump] = useReducer((x) => x + 1, 0);
  const [cur, setCur] = useState(null); // { kind: "slide", slug, step } | { kind: "board" } | { kind: "agenda", sel? } | { kind: "generated", entry } | { kind: "component", name, back, mark }
  const [view, setViewRaw] = useState(() => localStorage.getItem("excalideck.editor.view") || "outline");
  const [navW, setNavW] = useWidth("excalideck.editor.nav", NAV.def, NAV.min, NAV.max);
  const [inspW, setInspW] = useWidth("excalideck.editor.inspector", INSP.def, INSP.min, INSP.max);
  const winW = useWindowWidth();
  // Excalidraw's phone layout (on narrow windows) has no style panel to dock: its own style button is on the canvas
  const [phone, setPhone] = useState(false);
  useEffect(() => { const t = setTimeout(() => setPhone(!!document.querySelector(".excalidraw--mobile")), 50); return () => clearTimeout(t); }, [winW]);
  const [inspector, setInspector] = useState(() => localStorage.getItem("excalideck.editor.inspectorShown") !== "0");
  const [status, setStatus] = useState({ kind: "saved" });
  const [clash, setClashRaw] = useState(null);
  const [scope, setScopeRaw] = useState("later");
  const [toast, setToastRaw] = useState(null);
  const [thumbs, setThumbs] = useState(new Map());
  const [changedRows, setChangedRows] = useState(new Set());
  const [flash, setFlash] = useState(null);
  const [vs, setVs] = useState(null); // what the canvas shows: for overlays
  const [present, setPresent] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const [backup, setBackup] = useState("idle"); // the reminder to export a deck that's only in this browser: idle | busy | later
  const [showNew, setShowNew] = useState(true);
  const [menu, setMenu] = useState(null); // { x, y, row }
  const [renaming, setRenaming] = useState(null); // a row id
  const [ask, setAsk] = useState(null); // a question in a dialog: { kind, ... }
  const [tab, setTabRaw] = useState(() => localStorage.getItem("excalideck.editor.tab") || "style");
  const setTab = (t) => { setTabRaw(t); localStorage.setItem("excalideck.editor.tab", t); };
  const [playing, setPlaying] = useState(false);
  // components: what's picked on their page, and what's pointed at (its slides are marked in the list)
  const [csel, setCsel] = useState(null); // on the components page: { kind: "comp" | "cand", id } | { kind: "suggested" }
  const [hover, setHover] = useState(null);
  const [cameFrom, setCameFrom] = useState(null); // a slide opened from the components page: its name, for the way back
  const SEEN = `excalideck.editor.suggestionsSeen.${DECK}`, [seen, setSeen] = useState(() => +(localStorage.getItem(SEEN) || 0)); // how many suggestions you've looked at
  const lastSlide = useRef(null);
  const copiesWere = useRef({}); // what each copy on the open slide said for itself when it was opened: { ref, own: Map(id → Map) }
  const api = useRef(null), wrap = useRef(), ed = useRef(null), pointer = useRef(false), timer = useRef(), chain = useRef(Promise.resolve());
  const curRef = useRef(cur); curRef.current = cur;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const clashRef = useRef(null);

  const say = useCallback((text, action, kind = "") => {
    const id = Math.random();
    setToastRaw({ id, text, action, kind });
    setTimeout(() => setToastRaw((t) => (t?.id === id ? null : t)), action ? 9000 : 5000);
  }, []);
  const setClash = (v) => { clashRef.current = v; setClashRaw(v); };
  const setView = (v) => { setViewRaw(v); localStorage.setItem("excalideck.editor.view", v); };

  // ── the deck, and what's worked out from it ──
  const deck = session.deck;
  const slides = useMemo(() => { try { return deck ? compileDeck(deck) : []; } catch (e) { return []; } }, [deck]);
  const rows = useMemo(() => (deck ? outline(deck, slides) : []), [deck, slides]);
  useEffect(() => { if (deck && slides.length) drawThumbs(deck, slides, setThumbs); }, [deck, slides]);
  // the thumbnails by manifest line (a deck with a built-in agenda has slides of its own between the lines)
  const lineThumbs = useMemo(() => new Map([...thumbs].filter(([i]) => slides[i]?.entry != null && !slides[i].generated).map(([i, u]) => [slides[i].entry, u])), [thumbs, slides]);

  // ── loading ──
  useEffect(() => {
    session.load().then((r) => {
      if (r.convert) { setOffer(r.convert); setPhase("convert"); return; }
      document.title = `${session.name.replace(/\.deck$/, "")} · Excalideck editor`;
      session.listen();
      setPhase("ready");
      const kept = localStorage.getItem(STORE(session.key));
      if (kept) try { setRecovery(JSON.parse(kept)); } catch { localStorage.removeItem(STORE(session.key)); }
      const first = session.deck.order.findIndex((e) => e.ref);
      const [slug, step] = parseRef(session.deck.order[first]?.ref ?? [...session.deck.pictures.keys()][0]);
      setCur({ kind: "slide", slug, step });
    }).catch((e) => { setPhase("error"); setStatus({ kind: "error", text: e.message }); });
    return session.on(onSession);
  }, []);
  async function convertNow() {
    setPhase("loading");
    try { location.replace(`/editor/?deck=${encodeURIComponent(await store.convert(DECK))}`); } // the new folder has an id of its own
    catch (e) { setPhase("convert"); setOffer((o) => ({ ...o, error: e.message })); }
  }
  async function exportCopy(as = "zip") {
    setBackup("busy");
    try {
      await flush();
      const d = { id: DECK, name: session.name }, name = await download(as === "zip" ? exportZip(store, [d]) : exportExcalidraw(store, d));
      if (as === "zip") session.unexported = 0; // the .excalidraw file isn't the whole deck
      say(`Exported ${name}`);
    }
    catch (e) { say(`Couldn't export it: ${e.message}`, null, "bad"); }
    setBackup("idle");
  }
  /** Leave for another page, saving first. What can't be saved is asked about by the browser as the page goes. */
  async function leaveFor(url) { await flush(); location.href = url; }
  function toLibrary(ev) {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return; // a new tab: this one stays
    ev.preventDefault();
    leaveFor(LIBRARY);
  }

  // ── which slide is open, and its scene ──
  const refNow = (c = curRef.current) => (!c ? null : c.kind === "slide" ? refOf(c.slug, c.step) : c.kind === "board" ? session.deck.board?.slug : c.kind === "component" ? componentRef(c.name) : null);
  function fit(w, h) {
    const a = api.current; if (!a) return;
    const { width, height } = a.getAppState();
    if (!width || !height) return;
    const z = Math.min((0.92 * width) / w, (0.86 * height) / h, 2);
    a.updateScene({ appState: { zoom: { value: z }, scrollX: width / (2 * z) - w / 2, scrollY: height / (2 * z) - h / 2 + 8 / z }, captureUpdate: NEVER });
  }
  /** Put the open slide on the canvas: afresh (new slide: fit, clear selection), or in place (keep selection and view). */
  function load({ inPlace = false, select = null } = {}) {
    const a = api.current, c = curRef.current, d = session.deck;
    if (!a || !c || !d) return;
    let scene, info;
    try {
      if (c.kind === "agenda" || c.kind === "components") { // the agenda page covers the canvas: nothing to edit on it
        a.updateScene({ elements: [], appState: { viewModeEnabled: true, selectedElementIds: {} }, captureUpdate: NEVER }); a.history.clear();
        ed.current = { readOnly: true, agenda: true, size: d.size, dirty: false, external: false }; bump(); return;
      }
      if (c.kind === "generated") { scene = generatedScene(d, compileDeck(d)[c.entry]); info = { readOnly: true }; }
      else { const ref = refNow(c); scene = openScene(d, ref); info = { ref, opened: scene.opened }; }
    } catch (e) { say(`Can't open that slide: ${e.message}`, null, "bad"); return; }
    const as = a.getAppState();
    const sel = select ?? (inPlace ? as.selectedElementIds : {});
    a.addFiles(Object.values(scene.files));
    a.updateScene({ elements: scene.elements, appState: { viewModeEnabled: !!info.readOnly, viewBackgroundColor: SURROUND, selectedElementIds: sel, ...(inPlace ? {} : { editingGroupId: null }) }, captureUpdate: NEVER });
    a.history.clear(); loads.current++;
    ed.current = { ...info, size: scene.size, base: d, baseText: { ...session.texts }, basePrint: info.readOnly ? null : session.printed(d), lastDeck: d, lastOpened: info.opened,
      synced: versum(a.getSceneElementsIncludingDeleted()), dirty: false, external: false };
    if (c.kind === "slide" && (!inPlace || copiesWere.current.ref !== info.ref)) copiesWere.current = { ref: info.ref, own: ownNow(d, info.ref) };
    if (!inPlace) { fit(...scene.size); setScopeRaw("later"); }
    bump();
  }
  useEffect(() => { if (phase === "ready" && api.current && cur) load(); }, [phase, cur?.kind, cur?.slug, cur?.step, cur?.entry, cur?.name]);
  const onApi = useCallback((a) => { if (!api.current) { api.current = a; window.__exd = { api: a, session, ed }; /* for tests and debugging */ setTimeout(() => { if (curRef.current) load(); }, 0); } }, []);

  /** Go somewhere else, saving first. */
  async function go(next) {
    await flush();
    setFlash(null); setHover(null); setCameFrom(null);
    setCur(next);
    if (next.kind === "slide") setChangedRows((s) => { const n = new Set(s); for (const r of rows) if (r.strip?.some((m) => m.slug === next.slug)) n.delete(r.id); return n; });
  }
  function openRow(r) {
    if (r.kind === "slide") {
      const c = curRef.current;
      if (c?.kind === "slide" && r.strip.some((m) => m.slug === c.slug && m.step === c.step)) return; // already here (whichever step)
      return go({ kind: "slide", slug: r.strip[0].slug, step: r.strip[0].step });
    }
    // the agenda, a section and a return all open the agenda page: a section with its card picked
    const c = curRef.current, sel = r.kind === "section" ? r.section : null;
    if (c?.kind === "agenda") return setCur({ kind: "agenda", sel });
    return go({ kind: "agenda", sel });
  }
  const isCurrent = useCallback((r) => {
    const c = cur; if (!c) return false;
    if (r.kind === "slide") return c.kind === "slide" && rowFor(rows, c.slug, c.step) === r;
    if (r.kind === "agenda") return c.kind === "board" || (c.kind === "agenda" && !c.sel);
    if (r.kind === "section") return c.kind === "agenda" && c.sel === r.section;
    return false;
  }, [cur, rows]);

  // ── saving ──
  const onChange = useCallback((els, as) => {
    const e = ed.current;
    if (!e || e.readOnly || e.previewing) { trackView(els, as); return; }
    if (guardPage(els)) return;
    const v = versum(els);
    if (v !== e.synced) {
      e.dirty = true;
      setStatus((s) => (s.kind === "pending" || s.kind === "clash" || s.kind === "paused" ? s : { kind: "pending" }));
      schedule();
      keepUnsaved(els);
    }
    trackView(els, as);
  }, []);
  function schedule(ms = 600) { clearTimeout(timer.current); timer.current = setTimeout(trySave, ms); }
  function trySave() {
    const a = api.current, e = ed.current;
    if (!a || !e || (!e.dirty && !e.external)) return;
    if (pointer.current || busyCanvas(a.getAppState())) return schedule(300); // never swap the canvas under a drag or while typing
    if (!e.dirty) { const theirs = e.pendingFlash; load({ inPlace: true }); if (theirs?.length) showFlash(theirs); return; } // only their change: show it
    save();
  }
  /** Save now if anything's pending; resolves once it's on disk (or refused). */
  function flush() { clearTimeout(timer.current); return ed.current?.dirty ? save() : chain.current; }
  function save(opts = {}) { chain.current = chain.current.then(() => doSave(opts)).catch((err) => { console.error(err); setStatus({ kind: "error", text: err.message }); }); return chain.current; }

  async function doSave({ prefer } = {}) {
    const a = api.current, e = ed.current;
    if (!a || !e || e.readOnly || (!e.dirty && !prefer)) return;
    if (session.error) { setStatus({ kind: "paused", text: `The deck's files don't read right now, so saving is paused: ${session.error}` }); return; }
    setStatus({ kind: "saving" });
    if (!(await storePictures(a, e))) return schedule(300);
    if (ed.current !== e) return; // another slide was opened meanwhile
    const v0 = versum(a.getSceneElementsIncludingDeleted()), canvas = a.getSceneElements();
    const three = e.external || prefer;
    let res;
    try {
      res = three ? computeSave({ base: e.lastDeck, opened: e.lastOpened, canvas, current: session.deck, prefer })
        : computeSave({ base: e.base, opened: e.opened, canvas, scope: scopeRef.current });
    } catch (err) { res = { saved: false, report: { conflicts: [err.message] } }; }
    if (!res.saved) {
      const c = res.report.conflicts, both = three && c.some((x) => /changed both|deleted here|deleted on disk/.test(x));
      const words = explainAll(c, canvas);
      e.synced = v0; e.dirty = versum(a.getSceneElementsIncludingDeleted()) !== v0;
      setClash({ both, words, canvas });
      setStatus({ kind: "clash", text: `Not saved: ${words}` });
      keepUnsaved(canvas, true);
      return;
    }
    const files = three
      ? filesToWrite({ disk: session.texts, baseText: session.texts, basePrint: session.printed(session.deck), outPrint: session.printed(res.deck) })
      : filesToWrite({ disk: session.texts, baseText: e.baseText, basePrint: e.basePrint, outPrint: session.printed(res.deck) });
    const ref = e.ref, cn = componentOfRef(ref), title = cn ?? res.deck.pictures.get(parseRef(ref)[0])?.title ?? ref;
    const w = await session.write(files, { label: cn ? `edit the component “${cn}”` : `edit “${title}”`, ref });
    if (!w.ok) {
      if (w.stale?.length) { e.external = true; setStatus({ kind: "pending", text: "Someone changed the files: merging" }); return; } // the external event retries
      setStatus({ kind: "error", text: `Not saved: ${w.error}` }); e.dirty = true; schedule(3000); return;
    }
    const changedMeanwhile = versum(a.getSceneElementsIncludingDeleted()) !== v0;
    const renamed = Object.entries(res.report.renamed || {}).filter(([k, v]) => k !== v);
    e.lastDeck = session.deck; e.lastOpened = openSlide(session.deck, ref);
    if (three) {
      // merged with someone else's change: start this step afresh from what's on disk now, showing their change
      setClash(null);
      if (!changedMeanwhile) { const theirs = e.pendingFlash; load({ inPlace: true, select: mapSel(a.getAppState().selectedElementIds, renamed) }); if (theirs?.length) showFlash(theirs); }
      else { ed.current.external = true; schedule(); }
    } else if (res.report.copies && !changedMeanwhile) {
      // a copy moved, resized or was pasted: its use line changed, so the canvas starts again from the files (a
      // paste's parts get their new names), and from them as the new starting point (or it'd be pasted twice)
      load({ inPlace: true, select: mapSel(a.getAppState().selectedElementIds, renamed) });
    } else if (res.report.copies) { ed.current.external = true; schedule();
    } else if ((renamed.length || res.report.reshaped) && !changedMeanwhile) {
      const keep = { ...ed.current };
      load({ inPlace: true, select: mapSel(a.getAppState().selectedElementIds, renamed) });
      Object.assign(ed.current, { base: keep.base, baseText: keep.baseText, basePrint: keep.basePrint, opened: keep.opened }); // the chip still covers the whole visit
    } else { e.synced = v0; e.dirty = changedMeanwhile; }
    if (!ed.current.dirty) { setStatus({ kind: "saved" }); localStorage.removeItem(STORE(session.key)); }
    else schedule();
    if (res.report.alsoChanges?.length && !three) e.also = res.report.alsoChanges;
    bump();
  }
  /** Put new pictures on the canvas into the deck's images/. False if it should be tried again in a moment. */
  async function storePictures(a, e) {
    const found = newPictures(a.getSceneElements(), a.getFiles(), session.images), had = new Set(e.opened.elements.map((x) => x.fileId));
    for (const id of found.keys()) if (had.has(id)) found.delete(id); // the slide came with it missing: nothing to store
    if (!found.size) return true;
    if ([...found.values()].includes(null) && (e.waits = (e.waits ?? 0) + 1) < 20) return false; // still being read
    const names = new Map();
    for (const [id, file] of found) if (file) {
      const { name, blob } = await asImage(file);
      try { await session.addImage(name, blob); } catch (err) { throw new Error(`Not saved: couldn't store a picture (${err.message})`); }
      names.set(id, name);
    }
    e.waits = 0;
    if (ed.current !== e) return true;
    if (pointer.current || busyCanvas(a.getAppState())) return false; // it's stored; name it once the canvas is still
    a.addFiles([...names].map(([id, name]) => ({ ...found.get(id), id: name, mimeType: session.images.get(name).mimeType, dataURL: session.images.get(name).dataURL })));
    a.updateScene({ elements: a.getSceneElementsIncludingDeleted().map((x) => (names.has(x.fileId) ? { ...x, fileId: names.get(x.fileId), status: "saved", version: x.version + 1 } : x)), captureUpdate: NEVER });
    return true;
  }
  const mapSel = (sel, renamed) => { const m = new Map(renamed); return Object.fromEntries(Object.keys(sel || {}).map((id) => [m.get(id) ?? m.get(id.replace(/\.t$/, "")) ?? id, true])); };
  const unsavedT = useRef(0);
  function keepUnsaved(els, now = false) { // so a crashed or closed tab can offer the work back
    if (!now && Date.now() - unsavedT.current < 800) return;
    unsavedT.current = Date.now();
    const e = ed.current; if (!e || e.readOnly) return;
    try { localStorage.setItem(STORE(session.key), JSON.stringify({ ref: e.ref, at: Date.now(), opened: e.lastOpened, canvas: els.filter((x) => x.id !== PAGE && !x.isDeleted) })); } catch { /* full: the server copy is what counts */ }
  }

  // The white page is the slide's edge: if it's been unlocked, moved or deleted, put it back.
  function guardPage(els) {
    const e = ed.current, pg = els.find((x) => x.id === PAGE);
    if (!e || (pg && !pg.isDeleted && pg.locked && pg.x === 0 && pg.y === 0 && Math.abs(pg.width - e.size[0]) < 0.5 && Math.abs(pg.height - e.size[1]) < 0.5)) return false;
    const a = api.current, rest = a.getSceneElementsIncludingDeleted().filter((x) => x.id !== PAGE);
    a.updateScene({ elements: [page(e.size[0], e.size[1], session.deck.background), ...rest], captureUpdate: NEVER });
    e.synced = versum(a.getSceneElementsIncludingDeleted());
    return true;
  }

  // ── someone else changed the files ──
  function onSession(ev) {
    if (ev.type === "offline") { setStatus((s) => ({ kind: "error", text: "The editor's server isn't answering. Your work stays here; it saves when it's back." })); return; }
    if (ev.type === "online") { setStatus((s) => (s.kind === "error" ? { kind: ed.current?.dirty ? "pending" : "saved" } : s)); if (ed.current?.dirty) schedule(100); return; }
    if (ev.type !== "external" || !ev.paths?.length) return;
    bump();
    if (session.error) { setStatus({ kind: "paused", text: `The deck's files don't read right now, so saving is paused: ${session.error}` }); return; }
    const d = session.deck, c = curRef.current, e = ed.current;
    // which slides changed: mark them in the list
    const touched = new Set(ev.paths.filter((p) => p.startsWith("slides/")).map((p) => p.slice(7, -4)));
    setChangedRows((s) => { const n = new Set(s); for (const r of outline(d, null)) if (r.kind === "slide" && r.strip.some((m) => touched.has(m.slug)) && !(c?.kind === "slide" && r.strip.some((m) => m.slug === c.slug))) n.add(r.id); return n; });
    say(`${store.kind === "browser" ? "Changed in another tab" : "Changed in the files"}: ${ev.paths.length > 3 ? plural(ev.paths.length, "file") : ev.paths.join(", ")}`, null, "agent");
    if (!c) return;
    // is the open slide still there?
    if (c.kind === "slide" && (!d.pictures.has(c.slug) || c.step > d.pictures.get(c.slug).steps.length + 1)) {
      const gone = !d.pictures.has(c.slug);
      say(gone ? "The slide you had open was deleted in the files" : "The step you had open was deleted in the files", null, "agent");
      if (e?.dirty) say("Your unsaved change on it is kept: it's offered back next time you open the editor", null, "bad");
      const first = d.order.find((x) => x.ref);
      return setCur(gone ? (first ? { kind: "slide", slug: parseRef(first.ref)[0], step: parseRef(first.ref)[1] } : null) : { ...c, step: d.pictures.get(c.slug).steps.length + 1 });
    }
    if (!e || e.readOnly) return load({ inPlace: true });
    let theirs = [];
    try { theirs = changedIds(e.lastOpened, openSlide(d, e.ref)); } catch { /* it no longer opens: the save below says why */ }
    // merge with what's pending here, or just show theirs, once the canvas is still (never under a drag or typing)
    e.external = true; e.pendingFlash = [...new Set([...(e.pendingFlash || []), ...theirs])];
    if (!clashRef.current) schedule(e.dirty ? 50 : 0);
  }
  function showFlash(ids) { setFlash({ ids: new Set(ids), at: Date.now() }); setTimeout(() => setFlash((f) => (f && Date.now() - f.at >= 4000 ? null : f)), 4200); }
  async function settle(prefer) {
    setClash(null);
    ed.current.dirty = true;
    await save({ prefer });
  }
  /** Put what's on the canvas on a slide of its own, after this one, and drop it here: nothing is lost either way. */
  async function copyToNew() {
    const a = api.current, e = ed.current, c = curRef.current; if (!a || !e || c?.kind !== "slide") return;
    const els = fromScene(plainCanvas(a.getSceneElements().filter((x) => x.id !== PAGE)));
    const d = session.deck, row = rowFor(rows, c.slug, c.step);
    const title = `${d.pictures.get(c.slug)?.title ?? c.slug} (my version)`;
    clearTimeout(timer.current); e.dirty = false; e.external = false; setClash(null);
    const r = await change("copy my version to a new slide", (x, find) => slideFrom(x, { at: find(row)?.end ?? x.order.length, depth: row ? row.level : 0, title, elements: els, seeds: d.seeds.get(refOf(c.slug, c.step)), size: d.pictures.get(c.slug)?.size }), (r) => at(r.ref));
    if (r) { setStatus({ kind: "saved" }); localStorage.removeItem(STORE(session.key)); say(`Your version is on a new slide, “${title}”. The slide you were on is as the files have it.`, ["Undo", () => undoRedo("undo")]); }
    else { e.dirty = true; setStatus({ kind: "clash", text: "Not saved" }); }
  }
  /** Drop what couldn't be saved: back to the files. */
  function dropMine() {
    setClash(null); clearTimeout(timer.current);
    if (ed.current) { ed.current.dirty = false; ed.current.external = false; }
    load({ inPlace: true }); setStatus({ kind: "saved" }); localStorage.removeItem(STORE(session.key));
  }

  // ── undo and redo: writes of the files' earlier text ──
  async function undoRedo(dir) {
    if (present) return;
    const e = ed.current;
    if (e?.dirty) {
      await flush();
      if (ed.current?.dirty && dir === "undo") { // it couldn't be saved: undo it on the canvas
        dropMine();
        return say("Undid your unsaved change");
      }
    }
    await chain.current;
    const r = await session.step(dir);
    if (r.nothing) return say(dir === "undo" ? "Nothing to undo" : "Nothing to redo");
    if (!r.ok) return say(`Can't ${dir}: ${r.why || r.error || "the files changed"}`, null, "bad");
    say(`${dir === "undo" ? "Undid" : "Redid"}: ${r.entry.label}`);
    bump();
    const target = r.entry.goto ?? r.entry.ref, c = curRef.current;
    if (c?.kind === "component" && !session.deck.components.has(c.name)) { setCur(c.back); return; }
    if (target && target !== refNow() && !componentOfRef(target)) {
      const [slug, step] = parseRef(target);
      if (session.deck.pictures.has(slug)) { setCur(target === session.deck.board?.slug ? { kind: "board" } : { kind: "slide", slug, step: Math.min(step, session.deck.pictures.get(slug).steps.length + 1) }); return; }
    }
    if (c?.kind === "slide" && !session.deck.pictures.has(c.slug)) { const f = session.deck.order.find((x) => x.ref); if (f) setCur({ kind: "slide", slug: parseRef(f.ref)[0], step: parseRef(f.ref)[1] }); return; }
    if (c?.kind === "slide" && c.step > session.deck.pictures.get(c.slug).steps.length + 1) { setCur({ ...c, step: session.deck.pictures.get(c.slug).steps.length + 1 }); return; }
    load({ inPlace: true });
  }

  // ── build steps, and the talk's structure: each is one write of the files, so one undo ──
  /**
   * Change the deck (fn: (deck, find) → { deck, ... }), with what to call it for undo; then show `then` (a place) or
   * stay. `find(row)` is that row in the deck as it is now: if someone changes the files just as this writes, it's
   * worked out again on theirs, so their change and this one both land.
   */
  async function change(label, fn, then) {
    await flush();
    if (ed.current?.dirty) return say("Not done: your change on this slide isn't saved yet", null, "bad");
    let r;
    for (let tries = 0; ; tries++) {
      const d0 = session.deck, now = outline(d0, null), find = (row) => row && now.find((x) => x.id === row.id);
      try { r = fn(d0, find); } catch (e) { say(`Can't ${label}: ${e.message}`, null, "bad"); return null; }
      if (!r || r.deck === d0 || r.moved === false) return null;
      const files = filesToWrite({ disk: session.texts, baseText: session.texts, basePrint: session.printed(d0), outPrint: session.printed(r.deck) });
      const w = await session.write(files, { label, ref: refNow() });
      if (w.ok) break;
      if (!w.stale?.length || tries >= 3) { say(`Not done: ${w.stale?.length ? "the files kept changing; try again in a moment" : w.error}`, null, "bad"); return null; }
      await session.sync(); // theirs first, then this again on top
    }
    bump();
    const c = curRef.current, d = session.deck;
    const place = typeof then === "function" ? then(r, d) : then;
    const stillThere = c?.kind === "slide" ? d.pictures.has(c.slug) && c.step <= d.pictures.get(c.slug).steps.length + 1 : c?.kind === "board" ? !!d.board : c?.kind === "agenda" || c?.kind === "components" ? true : c?.kind === "generated" ? c.entry < d.order.length : c?.kind === "component" ? d.components.has(c.name) : false;
    if (place) setCur(place);
    else if (stillThere) load({ inPlace: true }); // the slide's file may have changed: start from it as it is now
    else { const f = d.order.find((x) => x.ref); setCur(f ? { kind: "slide", slug: parseRef(f.ref)[0], step: parseRef(f.ref)[1] } : null); }
    return r;
  }
  const at = (ref) => { const [slug, step] = parseRef(ref); return { kind: "slide", slug, step }; };
  async function newStep() {
    const c = curRef.current; if (c?.kind !== "slide") return;
    const row = rowFor(rows, c.slug, c.step), k = row ? row.strip.findIndex((m) => m.slug === c.slug && m.step === c.step) : 0;
    const r = await change(`add step ${k + 2}`, (d) => addStep(d, c.slug, c.step), { kind: "slide", slug: c.slug, step: c.step + 1 });
    if (r) { say(`Added step ${k + 2}, a copy of step ${k + 1}. What you change here shows from step ${k + 2} on.`); focusCanvas(); }
  }
  /** Delete one step of the open row: a step of its slide, or (in a series) a slide of its own. */
  async function removeStep(m, k, row) {
    const c = curRef.current; if (c?.kind !== "slide") return;
    const pic = session.deck.pictures.get(m.slug), own = pic.steps.length === 0;
    const label = `delete step ${k + 1}`, rest = row.strip.filter((x) => x !== m);
    const stay = c.slug === m.slug && c.step === m.step ? rest[Math.min(k, rest.length - 1)] : { slug: c.slug, step: c.slug === m.slug && c.step > m.step ? c.step - 1 : c.step };
    const r = await change(label, (d, find) => { if (!own) return deleteStep(d, m.slug, m.step); const i = find(row)?.strip.find((x) => x.slug === m.slug && x.step === m.step)?.i ?? -1; return i >= 0 ? deleteRow(d, i, i + 1) : null; },
      () => (stay ? { kind: "slide", slug: stay.slug, step: stay.slug === m.slug && !own && stay.step > m.step ? stay.step - 1 : stay.step } : null));
    if (r) say(`Deleted step ${k + 1}.${k < row.strip.length - 1 ? " The steps after it look as they did." : ""}`, ["Undo", () => undoRedo("undo")]);
  }

  // the slide list's actions: the same from the menu, the keys, and dragging
  const sectionAbove = (d, i) => { for (let j = i; j >= 0; j--) if (isSectionStart(d.order[j])) return j; return -1; };
  async function act(what, row) {
    const d = session.deck; if (!row) return;
    if (what === "new") {
      // after a slide and what's under it; in a section, at its top; after the agenda, at the top of the first section
      const r = await change("add a slide", (x, find) => {
        const w = find(row) ?? row, firstSec = x.order.findIndex(isSectionStart);
        const atI = w.kind === "slide" ? w.end : w.kind === "section" ? w.start + 1 : firstSec >= 0 ? firstSec + 1 : x.order.length;
        const next = x.order[atI];
        const depth = w.kind === "slide" ? w.level : next?.ref ? next.depth : sectionAbove(x, atI - 1) >= 0 ? 1 : 0;
        return addSlide(x, { at: atI, depth });
      }, (r) => at(r.ref));
      if (r) { say("Added a slide", ["Undo", () => undoRedo("undo")]); setTimeout(() => setRenaming(`slide:${r.ref}`), 80); }
    } else if (what === "dup" && row.kind === "slide") {
      const kids = rows.filter((x) => x.start > row.start && x.start < row.end && x.kind === "slide").length;
      const r = await change(`duplicate “${row.title}”`, (x, find) => { const w = find(row); return w ? duplicateBlock(x, w.start, w.end) : null; }, (r) => at(r.refs[0]));
      if (r) say(`Duplicated “${row.title}”${kids ? ` with the ${kids} slide${kids === 1 ? "" : "s"} under it` : ""}`, ["Undo", () => undoRedo("undo")]);
    } else if (what === "del") {
      if (row.kind === "section") return setAsk({ kind: "delsec", row, n: rows.filter((x) => x.kind === "slide" && x.start > row.start && x.start < row.end).length });
      if (row.kind !== "slide") return say("The agenda stays: change it on its page, or take sections off it there.", null, "bad");
      const kids = rows.filter((x) => x.kind === "slide" && x.start > row.start && x.start < row.end).length;
      const r = await change(`delete “${row.title}”`, (x, find) => { const w = find(row); return w ? deleteRow(x, w.start, w.entries.at(-1) + 1) : null; });
      if (r) say(`Deleted “${row.title}”${kids ? `. The ${kids} slide${kids === 1 ? "" : "s"} under it moved up a level` : ""}`, ["Undo", () => undoRedo("undo")]);
    } else if (what === "rename") setRenaming(row.id);
    else if (what === "indent" || what === "outdent") {
      if (row.kind !== "slide") return;
      const delta = what === "indent" ? 1 : -1, room = (x, w) => { const [min, max] = depthRange(x.order, w.start), dep = x.order[w.start].depth; return dep + delta > max ? "max" : dep + delta < min ? (min ? "sec" : "top") : null; };
      const no = room(d, row);
      if (no === "max") return say("Can't indent further: it would have no slide to sit under");
      if (no) return say(no === "sec" ? "Already at the top of its section. To start a section, use New section above." : "Already at the top level");
      await change(what, (x, find) => { const w = find(row); return w && !room(x, w) ? shiftBlock(x, w.start, w.end, delta) : null; });
    } else if (what === "section") {
      const r = await change("add a section", (x, find) => { const w = find(row) ?? row; return addSection(x, { at: w.start >= 0 ? w.start : x.order.length }); }, () => null);
      if (r) { say("Added a section, with a card on the agenda", ["Undo", () => undoRedo("undo")]); setTimeout(() => setRenaming(`section:${r.id}`), 80); }
    }
  }
  async function deleteSectionNow(row, slides) {
    setAsk(null);
    const r = await change(`delete “${row.title}”`, (x) => deleteSection(x, row.section, { slides }));
    if (r) say(slides === "delete" ? `Deleted “${row.title}” and its slides` : `Deleted “${row.title}”. Its slides joined the section before`, ["Undo", () => undoRedo("undo")]);
  }
  async function rename(row, text) {
    setRenaming(null);
    const t = String(text ?? "").replace(/\s+/g, " ").trim();
    if (!t || t === row.title) return;
    if (row.kind === "slide") await change("rename", (x) => renameSlide(x, row.strip[0].slug, t));
    else if (row.kind === "section") await change("rename", (x) => renameSection(x, row.section, t));
  }
  /** Drop `from` before or after `over`. A slide takes what's under it; a section takes its slides, between sections. */
  async function moveRow(from0, over0, after, collapsed) {
    if (!from0 || !over0 || from0 === over0) return;
    if (from0.kind !== "section" && over0.kind === "agenda") return say("Slides go in sections, under the agenda");
    const r = await change(`move “${from0.title}”`, (d, find) => {
      const from = find(from0), over = find(over0), rs = outline(d, null);
      if (!from || !over) return null;
      let to, depth;
      if (from.kind === "section") {
        const secOf = (r) => { const k = rs.findIndex((x) => x.id === r.id); for (let j = k; j >= 0; j--) if (rs[j].kind === "section") return rs[j]; return null; };
        const s = over.kind === "section" ? over : secOf(over);
        if (!s) { const first = rs.find((r) => r.kind === "section"); if (!first) return null; to = first.start; }
        else to = after || over.id !== s.id ? s.end : s.start;
        depth = 0;
      } else {
        const into = after && over.kind === "section"; // just after a section's title: its first slide
        const open = after && over.kind === "slide" && !collapsed?.has(over.id) && over.end > over.entries.at(-1) + 1; // onto a slide with slides under it, shown: its first
        to = into ? over.start + 1 : open ? over.entries.at(-1) + 1 : after ? (over.kind === "return" ? over.start + 1 : over.end) : over.start;
        if (to >= from.start && to <= from.end) return null;
        const before = to > from.start ? d.order.slice(0, to).filter((_, j) => j < from.start || j >= from.end) : d.order.slice(0, to);
        const [min, max] = depthRange([...before, { depth: from.level }], before.length);
        const want = into ? 1 : open ? (d.order[over.start].depth + 1) : over.kind === "slide" ? d.order[over.start].depth : from.level;
        depth = Math.max(min, Math.min(max, want));
      }
      return moveBlock(d, from.start, from.end, to, depth);
    });
    const n = from0.end - from0.start - from0.entries.length;
    if (r) say(`Moved “${from0.title}”${n > 0 ? ` and the ${n} ${from0.kind === "section" ? "slides in it" : "under it"}` : ""}`, ["Undo", () => undoRedo("undo")]);
  }

  // ── the Animate tab: a slide's or step's [tags] and timing line ──
  function headOf(d, c) { const p = c?.kind === "slide" ? d?.pictures.get(c.slug) : null; return !p ? null : c.step === 1 ? p : p.steps[c.step - 2]; }
  async function writeHead(patch) {
    const c = curRef.current;
    await change(patch.timing !== undefined ? "change the timing" : "change how it arrives", (d) => {
      const x = { ...d, pictures: new Map(d.pictures) }, p = structuredClone(d.pictures.get(c.slug)); x.pictures.set(c.slug, p);
      const h = c.step === 1 ? p : p.steps[c.step - 2];
      if (patch.tags !== undefined) h.tags = patch.tags;
      if (patch.timing !== undefined) { if (patch.timing) h.timing = patch.timing; else delete h.timing; }
      return { deck: x };
    });
  }
  /** Play the step's arrival on the canvas, then put everything back as it was (none of it is saved). */
  function preview(list) {
    const a = api.current, e = ed.current; if (!a || !e || playing) return;
    const before = a.getSceneElementsIncludingDeleted(), byId = new Map(before.map((x) => [x.id, x]));
    const timesOf = new Map();
    for (const [id, t] of list) for (const x of before) if (x.id === id || x.id.startsWith(id + ".") || (x.containerId && (x.containerId === id || x.containerId.startsWith(id + ".")))) timesOf.set(x.id, t);
    const sp = 1, dur = 0.45 * sp, end = Math.max(0, ...list.map((l) => l[1])) + dur + 0.4;
    e.previewing = true; setPlaying(true);
    const t0 = performance.now();
    const frame = () => {
      const t = (performance.now() - t0) / 1000;
      if (t > end || !ed.current?.previewing) {
        a.updateScene({ elements: before, captureUpdate: NEVER });
        ed.current.synced = versum(a.getSceneElementsIncludingDeleted()); ed.current.previewing = false; setPlaying(false); return;
      }
      a.updateScene({ elements: before.map((x) => { const at = timesOf.get(x.id); if (at == null) return x; const k = Math.max(0, Math.min(1, (t - at) / dur)); return { ...x, opacity: Math.round(byId.get(x.id).opacity * k), version: x.version + 1 }; }), captureUpdate: NEVER });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  function setScope(v) {
    if (v === scopeRef.current) return;
    scopeRef.current = v; setScopeRaw(v);
    if (ed.current && !ed.current.readOnly) { ed.current.dirty = true; save(); }
  }
  const focusCanvas = () => setTimeout(() => wrap.current?.querySelector(".excalidraw")?.focus({ preventScroll: true }), 60);

  // ── present ──
  async function startPresent(fromStart) {
    await flush();
    const c0 = curRef.current, c1 = c0?.kind === "component" ? c0.back : c0, c = c1?.kind === "components" ? lastSlide.current : c1, d = session.deck, S = compileDeck(d);
    const ofLine = (j) => S.findIndex((s) => s.entry === j && (!s.generated || s.enter)); // the slide a manifest line makes
    let i = 0;
    if (!fromStart && c) {
      if (c.kind === "generated") i = ofLine(c.entry);
      else if (c.kind === "board" || c.kind === "agenda") i = c.sel ? S.findIndex((s) => s.enter && s.section === c.sel) : S.findIndex((s) => s.generated);
      else { let j = entryOf(d, c.slug, c.step); for (let s = c.step - 1; j < 0 && s >= 1; s--) j = entryOf(d, c.slug, s); i = ofLine(Math.max(0, j)); }
    }
    if (ed.current?.dirty) say("Presenting what's saved: your latest change couldn't be saved yet", null, "bad");
    setPresent({ frame: Math.max(0, i) + 1 });
  }
  async function presentAt(i) { await flush(); setPresent({ frame: i + 1 }); }
  function endPresent(idx) {
    setPresent(null);
    const d = session.deck, s = compileDeck(d)[idx], e = s?.entry != null ? d.order[s.entry] : null;
    if (e?.ref && !s.generated) { const [slug, step] = parseRef(e.ref); setCur({ kind: "slide", slug, step }); }
    else if (s) setCur({ kind: "agenda", sel: s.section && d.agenda?.sections.some((x) => x.id === s.section && !x.off) ? s.section : null });
    focusCanvas();
  }
  // ── components ──
  const selIds = () => Object.keys(api.current?.getAppState().selectedElementIds || {}).filter((id) => id !== PAGE);
  /** Make a component from what's selected: it becomes one copy of it, looking the same. */
  async function makeNow(name) {
    const ids = ask.ids; setAsk(null);
    const ref = refNow();
    const r = await change(`make the component “${name}”`, (d) => makeComponent(d, ref, ids, name));
    if (r) { selectCopy(r.id); say(`Made the component “${r.name}”. What you selected is a copy of it now, and looks the same.`, ["Undo", () => undoRedo("undo")]); setTab("comps"); }
  }
  function selectCopy(id) {
    setTimeout(() => { const a = api.current; if (!a) return; const els = a.getSceneElements().filter((x) => x.customData?.excalideck?.use?.i === id); if (!els.length) return;
      a.updateScene({ appState: { selectedElementIds: Object.fromEntries(els.map((x) => [x.id, true])), selectedGroupIds: { [els[0].groupIds.at(-1)]: true } }, captureUpdate: NEVER }); }, 60);
  }
  /** Place a copy: with its middle at x,y on the slide (the middle of the slide if not given). */
  async function placeNow(name, x, y) {
    const c = curRef.current; if (!c || (c.kind !== "slide" && c.kind !== "component") || ed.current?.readOnly) return say("Open a slide to place a copy on", null, "bad");
    const [w, h] = componentSize(session.deck, name), [W, H] = ed.current.size;
    const r = await change(`place the component “${name}”`, (d) => placeComponent(d, refNow(), name, Math.round((x ?? W / 2) - w / 2), Math.round((y ?? H / 2) - h / 2)));
    if (r) { selectCopy(r.id); say(`Placed a copy of “${name}”`, ["Undo", () => undoRedo("undo")]); }
  }
  function dropOnCanvas(ev) {
    const name = ev.dataTransfer?.getData("text/x-excalideck-component"); if (!name) return;
    ev.preventDefault(); ev.stopPropagation();
    const as = api.current.getAppState(), r = wrap.current.getBoundingClientRect();
    placeNow(name, (ev.clientX - (as.offsetLeft ?? r.left)) / as.zoom.value - as.scrollX, (ev.clientY - (as.offsetTop ?? r.top)) / as.zoom.value - as.scrollY);
  }
  async function resetNow(part) {
    const s = selCopy; if (!s) return;
    const r = await change(part && part !== SIZE ? `reset “${part}” on a copy of “${s.c}”` : `reset a copy of “${s.c}”`, (d) => resetCopy(d, refNow(), s.i, part));
    if (r) { selectCopy(s.i); say(part === SIZE ? "This copy is the component's size again" : part ? `“${part}” looks like the component again` : "This copy looks like the component again", ["Undo", () => undoRedo("undo")]); }
  }
  const ownNow = (d, ref) => new Map([...copiesOn(d, ref)].map(([id, u]) => [id, ownOf(u)]));
  /** Give the component what a copy says for itself, so every copy that follows it changes too. */
  async function applyCopy(x) {
    const ref = refNow(), n = followers(session.deck, ref, x.i, x.keys), words = wordsOf(x.keys);
    const r = await change(`change the ${words} of “${x.c}”`, (d) => applyToComponent(d, ref, x.i, x.keys));
    if (r) { copiesWere.current = { ref, own: ownNow(session.deck, ref) }; selectCopy(x.i); const kept = n.others - n.follow; say(`Changed “${x.c}”: ${n.follow} other ${n.follow === 1 ? "copy" : "copies"} changed too${kept ? `. ${kept} kept ${kept === 1 ? "its" : "their"} own ${words}` : ""}`, ["Undo", () => undoRedo("undo")]); }
  }
  function keepCopy() { copiesWere.current = { ref: refNow(), own: ownNow(session.deck, refNow()) }; bump(); }
  const wordsOf = (keys) => overName(keys.map((k) => (k === SIZE ? "size" : k)));
  async function detachNow() {
    const s = selCopy; if (!s) return;
    const r = await change(`detach a copy of “${s.c}”`, (d) => detachCopy(d, refNow(), s.i));
    if (r) say(`Detached: plain shapes now, looking the same. Changes to “${s.c}” won't reach them.`, ["Undo", () => undoRedo("undo")]);
  }
  async function editComponent(name) {
    await flush();
    const c = curRef.current, back = c?.kind === "component" ? c.back : c;
    setHover(null); setCsel({ kind: "comp", id: name });
    setCur({ kind: "component", name, back, mark: session.undoStack.length });
  }
  async function leaveComponent(discard) {
    const c = curRef.current; if (c?.kind !== "component") return;
    await flush();
    if (discard) { while (session.undoStack.length > c.mark) { const r = await session.step("undo"); if (!r.ok) { say(`Couldn't undo it all: ${r.why || r.error}`, null, "bad"); break; } } bump(); }
    setCur(c.back ?? null);
    if (discard) say(`Put “${c.name}” back as it was`);
  }
  async function renameComp(from, to) {
    const r = await change(`rename the component “${from}”`, (d) => renameComponent(d, from, to));
    if (r && r.name !== from) { setCsel((s) => (s?.id === from ? { kind: "comp", id: r.name } : s)); if (curRef.current?.kind === "component" && curRef.current.name === from) setCur({ ...curRef.current, name: r.name }); say(`Renamed it “${r.name}”`, ["Undo", () => undoRedo("undo")]); }
  }
  async function deleteComp(name, uses) {
    setAsk(null);
    const r = await change(`delete the component “${name}”`, (d) => deleteComponent(d, name, { uses }));
    if (r) say(uses === "delete" ? `Deleted “${name}” and its copies` : `Deleted “${name}”. Its copies are plain shapes now, looking the same.`, ["Undo", () => undoRedo("undo")]);
  }
  function previewRepeats(g, chosen, name) {
    try { const r = applyRepeats(session.deck, g, chosen, name); return { deck: r.deck, name: r.name, made: r.made, files: filesChanged(session.deck, r.deck) }; }
    catch (err) { return { error: err.message }; }
  }
  async function applyRepeatsNow(g, chosen, name) {
    const r = await change(`make the component “${name}” from repeats`, (d) => applyRepeats(d, g, chosen, name));
    if (r) { say(`Made “${r.name}”: ${r.made} shapes are copies of it now, looking the same.`, ["Undo", () => undoRedo("undo")]); setHover(null); setCsel({ kind: "comp", id: r.name }); }
  }
  /** Open the deck's components: a page in place of the canvas, or the modal. */
  async function openDeckComps(sel) {
    setHover(null); setCsel(sel); setSeen(likely.length); localStorage.setItem(SEEN, likely.length);
    if (curRef.current?.kind === "components") return;
    await go({ kind: "components" });
  }
  function closeDeckComps() {
    setHover(null);
    const l = lastSlide.current, f = session.deck.order.find((x) => x.ref);
    if (l && session.deck.pictures.has(l.slug)) go(l); else if (f) go(at(f.ref));
  }
  async function goFromComps(ref, copy) {
    await go(at(ref)); setCameFrom(csel);
    if (copy) setTimeout(() => selectCopy(copy), 150);
  }
  async function placeFromComps(name) {
    const l = lastSlide.current; if (!l) return;
    await go(l);
    setTimeout(() => placeNow(name), 200);
  }
  async function newBlank(text) {
    const name = componentName(text);
    if (session.deck.components.has(name)) return say(`There's already a component called “${name}”`, null, "bad");
    const r = await change(`make the component “${name}”`, (d0) => { const d = cloneDeck(d0); d.components.set(name, { name, w: 280, h: 140, items: [parseItem(`rect body ${JSON.stringify(text.trim())} 0,0 280x140`)], pre: [""] }); return { deck: d, name }; });
    if (r) editComponent(name);
  }
  async function newFromSlide() {
    setTab("comps");
    if (curRef.current?.kind === "components") closeDeckComps();
    say("Select shapes on the slide, then press Make component on the right");
  }
  const dragName = (e, name) => { e.dataTransfer.setData("text/x-excalideck-component", name); e.dataTransfer.effectAllowed = "copy"; };

  /** Put a picture in the deck's images/ (named after `base`, never over another), and load it. Returns its name. */
  async function uploadImage(file, base) {
    const ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[file.type];
    if (!ext) { say("Pick a PNG, JPEG, GIF or WebP picture", null, "bad"); return null; }
    const stem = String(base).toLowerCase().normalize("NFKD").replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|-+$/g, "").slice(0, 60) || "card";
    let name = `${stem}.${ext}`, k = 2; while (session.deck.images.has(name)) name = `${stem}-${k++}.${ext}`;
    try { await session.addImage(name, file); } catch (e) { say(`Couldn't add the picture: ${e.message}`, null, "bad"); return null; }
    bump();
    return name;
  }
  /** Move a section and its slides before or after another one (the agenda page's drag and arrows). */
  function moveSection(fromId, toId, after) {
    const r = (id) => rows.find((x) => x.kind === "section" && x.section === id);
    return moveRow(r(fromId), r(toId), after);
  }

  // ── keys ──
  useEffect(() => {
    const typing = (t) => t && ((/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !["checkbox", "radio", "button"].includes(t.type)) || t.isContentEditable);
    const on = (e) => {
      if (present) return;
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      if (mod && !e.altKey && (k === "z" || k === "y")) {
        if (typing(e.target)) return; // the text box's own undo
        e.preventDefault(); e.stopPropagation();
        undoRedo(k === "y" || e.shiftKey ? "redo" : "undo");
        return;
      }
      if (mod && k === "s") { e.preventDefault(); e.stopPropagation(); flush(); return; }
      if (mod && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); startPresent(e.shiftKey); return; }
      if (e.altKey && !mod && /^Digit[1-4]$/.test(e.code)) { e.preventDefault(); e.stopPropagation(); setView(VIEWS[+e.code.slice(5) - 1][0]); return; }
      const inTree = document.activeElement?.closest?.(".tree") && !typing(e.target) && !menu && !ask;
      if (inTree) {
        const r = rows.find(isCurrent);
        const run = (what) => { e.preventDefault(); e.stopPropagation(); act(what, r); };
        if ((e.key === "Enter" || e.key === "F2") && !mod) return run("rename");
        if ((e.key === "Delete" || e.key === "Backspace") && !mod) return run("del");
        if (e.key === "Tab" && !mod) return run(e.shiftKey ? "outdent" : "indent");
        if (mod && k === "d") return run("dup");
        if (mod && e.shiftKey && k === "n") return run("new");
      }
      if (document.activeElement?.closest?.(".tree") && (e.key === "ArrowDown" || e.key === "ArrowUp") && !mod) {
        e.preventDefault(); e.stopPropagation();
        const ids = [...document.querySelectorAll(".tree [data-row]")].map((n) => n.dataset.row), here = ids.findIndex((id) => isCurrent(rows.find((r) => r.id === id) || {}));
        const next = rows.find((r) => r.id === ids[Math.max(0, Math.min(ids.length - 1, here + (e.key === "ArrowDown" ? 1 : -1)))]);
        if (next) openRow(next);
      }
    };
    addEventListener("keydown", on, true);
    // Keys pressed in the editor's own panels are theirs: don't let Excalidraw (listening on the document) move a
    // selected shape when you arrow through the slide list or a divider.
    const fence = (e) => {
      if (!e.target.closest?.(".nav, .insp, .dc, .splitter, .top, .steps, .dialog, .banner, .menu") || e.target.closest(".excalidraw")) return;
      // a tool key (R, O, T, 1…) pressed in the slide list is for the canvas: let Excalidraw have it, and the keyboard
      // goes to the canvas. The list keeps its own keys (arrows, Enter, F2, Delete, Tab, Shift F10).
      const toolKey = e.target.closest(".tree") && !typing(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey && /^[a-z0-9]$/i.test(e.key) && !menu && !ask && !ed.current?.readOnly;
      if (toolKey) {
        const ex = wrap.current?.querySelector(".excalidraw"); e.stopPropagation(); e.preventDefault();
        if (ex) { ex.focus({ preventScroll: true }); ex.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, code: e.code, shiftKey: e.shiftKey, bubbles: true, cancelable: true })); }
        return;
      }
      e.stopPropagation();
    };
    document.body.addEventListener("keydown", fence);
    const unload = (e) => { if (ed.current?.dirty || status.kind === "saving") { e.preventDefault(); e.returnValue = ""; } };
    addEventListener("beforeunload", unload);
    return () => { removeEventListener("keydown", on, true); document.body.removeEventListener("keydown", fence); removeEventListener("beforeunload", unload); };
  });
  useEffect(() => {
    const down = (e) => { if (e.target.closest?.(".excalidraw")) pointer.current = true; };
    const up = () => { if (pointer.current) { pointer.current = false; if (ed.current?.dirty) schedule(250); } };
    addEventListener("pointerdown", down, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
    return () => { removeEventListener("pointerdown", down, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", up, true); };
  }, []);

  // ── the canvas refits when the panels change size ──
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    let t;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { api.current?.refresh(); if (ed.current) fit(...ed.current.size); }, 60); });
    ro.observe(el); return () => { ro.disconnect(); clearTimeout(t); };
  }, [phase]);

  // what the canvas shows, for overlays (one update per frame at most, and only when something we draw depends on it)
  const raf = useRef(), loads = useRef(0);
  function trackView(els, as) {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => setVs((v) => {
      const sel = Object.keys(as.selectedElementIds || {}), ver = versum(els), tool = as.activeTool?.type;
      if (v && v.scrollX === as.scrollX && v.scrollY === as.scrollY && v.zoom === as.zoom.value && v.ver === ver && v.sel.join() === sel.join() && v.tool === tool && v.editing === !!as.editingTextElement && v.w === as.width && v.ld === loads.current) return v;
      return { ld: loads.current, scrollX: as.scrollX, scrollY: as.scrollY, zoom: as.zoom.value, sel, ver, tool, editing: !!as.editingTextElement, w: as.width, els };
    }));
  }

  // ── the Style tab: Excalidraw's own style panel, docked in the inspector ──
  const styleable = !!vs && !ed.current?.readOnly && (vs.sel.length > 0 || vs.editing || !["selection", "hand", "eraser", "laser", "lasso"].includes(vs.tool));
  const slotRef = useRef(), [slot, setSlot] = useState(null), slotNow = useRef(null);
  const showSlot = inspector && cur?.kind !== "components" && styleable && tab === "style";
  useLayoutEffect(() => {
    const put = (v) => { const o = slotNow.current; if (o === v || (o && v && o.top === v.top && o.h === v.h)) return; slotNow.current = v; setSlot(v); };
    const el = slotRef.current;
    if (!showSlot || !el) { put(null); return; }
    const measure = () => { const r = el.getBoundingClientRect(); put({ top: Math.round(r.top), h: Math.round(r.height) }); };
    measure(); const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect();
  }, [showSlot]);

  // ── derived for display ──
  const c = cur, e = ed.current;
  const pic = c?.kind === "slide" ? deck?.pictures.get(c.slug) : null;
  const row = rows.find(isCurrent);
  const strip = c?.kind === "slide" && row?.strip ? row.strip : [];
  const k = strip.findIndex((m) => m.slug === c?.slug && m.step === c?.step), n = strip.length;
  const own = pic ? pic.steps.length + 1 : 0; // this slide's own steps, which a change can reach
  const sectionOf = (r) => { const k = rows.indexOf(r); for (let j = k; j >= 0; j--) if (rows[j].kind === "section") return rows[j]; return null; };
  const title = c?.kind === "slide" ? pic?.title ?? c.slug : c?.kind === "board" ? "Agenda board" : c?.kind === "agenda" ? (c.sel ? deck?.agenda?.sections.find((x) => x.id === c.sel)?.title : "Agenda") : c?.kind === "generated" ? slides[c.entry]?.title : c?.kind === "component" ? `Component “${c.name}”` : c?.kind === "components" ? "Components" : "";
  const crumbs = c?.kind === "components" ? ["Components"] : c?.kind === "component" ? ["Components", c.name] : c?.kind === "agenda" ? ["Agenda", c.sel ? title : null].filter(Boolean) : [row && sectionOf(row)?.title, row?.kind === "slide" ? row.title : title, n > 1 ? `step ${k + 1} of ${n}` : null].filter(Boolean);
  const live = useMemo(() => {
    if (!vs || !e || e.readOnly || own < 2) return [];
    try { return changedIds(e.opened, { elements: plainCanvas(vs.els.filter((x) => x.id !== PAGE && !x.isDeleted)) }); } catch { return []; }
  }, [vs?.ver, vs?.ld, e?.opened, own]);
  const removedToo = useMemo(() => {
    if (!vs || !e || e.readOnly || own < 2) return 0;
    const now = new Set(vs.els.filter((x) => !x.isDeleted).map((x) => x.id));
    return fromScene(e.opened.elements).filter((x) => !now.has(x.id)).length;
  }, [vs?.ver, vs?.ld, e?.opened, own]);
  const nChanged = live.length + removedToo;
  // components: the copy selected (all of one copy's parts, and nothing else), what could become one, where each is used
  const selCopy = useMemo(() => {
    if (!vs || !e || e.readOnly || !vs.sel.length) return null;
    const by = new Map(vs.els.map((x) => [x.id, x])), tags = vs.sel.map((id) => by.get(id)?.customData?.excalideck?.use);
    if (tags.some((t) => !t) || new Set(tags.map((t) => t.i)).size !== 1) return null;
    const { i, c: comp } = tags[0], ref = e.ref;
    const own = placedHere(deck, ref, i);
    const use = own ? copiesOn(deck, ref).get(i) : null, keys = use ? [...ownOf(use).keys()].filter((k) => !k.endsWith(".hidden")) : [];
    return { i, c: comp, own, over: own ? overridesOf(deck, ref, i).map((o) => ({ ...o, keys: o.keys.filter((k) => k !== "seed") })).filter((o) => o.hidden || o.keys.length) : [], size: use?.w != null ? [use.w, use.h] : null, keys, ...(keys.length ? followers(deck, ref, i, keys) : {}) };
  }, [vs?.sel.join(), vs?.ver, vs?.ld, deck, e?.ref]);
  // a copy just given something of its own (dragged to a new size, coloured…): say so, and offer it to the component
  const copyAsk = useMemo(() => {
    if (c?.kind !== "slide" || !deck || !e?.ref || e.readOnly || copiesWere.current.ref !== e?.ref || e?.dirty) return null;
    const out = [];
    for (const [i, u] of copiesOn(deck, e.ref)) {
      const was = copiesWere.current.own.get(i) ?? new Map(), keys = [...ownOf(u)].filter(([k, v]) => was.get(k) !== v && !k.endsWith(".hidden")).map(([k]) => k);
      if (keys.length) out.push({ i, c: u.comp, keys, ...followers(deck, e.ref, i, keys) });
    }
    return out.find((x) => x.i === selCopy?.i) ?? out.at(-1) ?? null;
  }, [deck, e?.ref, e?.dirty, selCopy, copiesWere.current]);
  const makeCount = useMemo(() => {
    if (!vs || !e || e.readOnly || c?.kind !== "slide" || c.step !== 1) return 0;
    const by = new Map(vs.els.map((x) => [x.id, x]));
    return vs.sel.map((id) => by.get(id)).filter((x) => x && !x.isDeleted && !(x.type === "text" && x.containerId)).length;
  }, [vs?.sel.join(), vs?.ver, vs?.ld, c?.kind, c?.step]);
  const uses = useMemo(() => { try { return deck ? whereUsed(deck, slides) : new Map(); } catch (err) { console.error(err); return new Map(); } }, [deck, slides]);
  const groups = useMemo(() => { try { return deck ? findRepeats(deck) : []; } catch { return []; } }, [deck]);
  const dismissed = useMemo(() => new Set(deck?.dismissed?.map((x) => x.key)), [deck]);
  const likely = useMemo(() => groups.filter((g) => tierOf(g) === "likely" && !dismissed.has(g.key)), [groups, dismissed]);
  if (c?.kind === "slide") lastSlide.current = c;
  const lastTitle = lastSlide.current && deck?.pictures.get(lastSlide.current.slug)?.title;
  // the slides to mark in the list: what's pointed at, or else what's open on the page or being edited
  const target = hover ?? (c?.kind === "component" ? { kind: "comp", id: c.name } : c?.kind === "components" ? csel : null);
  const marks = useMemo(() => {
    const m = new Map(); if (!target?.id) return m;
    const g = target.kind === "cand" ? groups.find((x) => x.key === target.id) : null, refs = target.kind === "comp" ? uses.get(target.id)?.refs : null, slugs = g && new Set(g.uses.map((u) => u.slug));
    if (!refs && !slugs) return m;
    for (const r of rows) if (r.kind === "slide") { const hit = r.strip.filter((x) => (refs ? refs.has(x.ref) : slugs.has(x.slug))); if (hit.length) m.set(r.id, new Set(hit.map((x) => x.ref))); }
    return m;
  }, [target?.kind, target?.id, uses, groups, rows]);
  const here = c?.kind === "slide" ? [...uses].map(([n, u]) => [n, u.refs.has(refOf(c.slug, c.step)) ? [...new Set((slides.find((x) => x.key === refOf(c.slug, c.step))?.elements ?? []).filter((x) => x.part?.comp === n).map((x) => x.part.instance))] : []]).filter(([, l]) => l.length) : [];
  const goRef = (ref) => { const [slug, step] = parseRef(ref); if (deck.pictures.has(slug)) go({ kind: "slide", slug, step }); };
  // a change reaches this slide's own steps (a series' other slides are files of their own)
  const k0 = k - (c?.step ?? 1) + 1, sn = (j) => k0 + j; // a step of this slide, as numbered in the strip
  const scopeOpts = !c || c.kind !== "slide" || own < 2 ? [] : c.step === own ? [["later", `Step ${sn(c.step)} only`], ["all", own === n ? `All ${own} steps` : `Steps ${sn(1)}–${sn(own)}`]]
    : c.step === 1 ? [["only", `Step ${sn(1)} only`], ["later", own === n ? `All ${own} steps` : `Steps ${sn(1)}–${sn(own)}`]]
    : [["only", `Step ${sn(c.step)} only`], ["later", `Steps ${sn(c.step)}–${sn(own)}`], ["all", own === n ? `All ${own} steps` : `Steps ${sn(1)}–${sn(own)}`]];
  const sc = scopeOpts.some(([v]) => v === scope) ? scope : "later";
  const prevIds = useMemo(() => {
    const p = k > 0 ? strip[k - 1] : null;
    if (c?.kind !== "slide" || !p || !deck) return null;
    try { return new Set(openSlide(deck, refOf(p.slug, p.step)).elements.map((x) => x.id)); } catch { return null; }
  }, [deck, c?.slug, c?.step, k, strip[k - 1]?.slug]);
  const toView = (x, y) => [(x + vs.scrollX) * vs.zoom, (y + vs.scrollY) * vs.zoom];
  const bbox = (x) => { if (x.points) { const xs = x.points.map((p) => p[0] + x.x), ys = x.points.map((p) => p[1] + x.y); return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; } return [x.x, x.y, x.width, x.height]; };
  const box = (x, pad, cls, label) => { const [bx, by, bw, bh] = bbox(x), [vx, vy] = toView(bx, by); return <div key={cls + x.id} className={cls} style={{ left: vx - pad, top: vy - pad, width: bw * vs.zoom + 2 * pad, height: bh * vs.zoom + 2 * pad }}>{label && <span>{label}</span>}</div>; };
  const stats = deck ? `${plural(rows.filter((r) => r.kind === "slide").length, "slide")} · ${plural(rows.filter((r) => r.kind === "section").length, "section")} · ${plural(rows.filter((r) => r.kind === "slide" && r.steps > 1).length, "build-up")}` : "";
  const room = (other) => () => innerWidth - other - CANVAS_MIN;

  if (phase === "loading") return <div className="loading">Opening the deck…</div>;
  if (phase === "error") return <div className="loading"><p>Couldn't open the deck: {status.text}. <a href={LIBRARY}>All decks</a></p></div>;
  if (phase === "convert") return (
    <div className="convert">
      <div className="dialog" role="dialog" aria-labelledby="cv-h">
        <h3 id="cv-h">Convert {offer.file} into a deck folder?</h3>
        <p className="hint">The editor works on a deck folder: a small text file per slide, which you and an AI agent can both edit. It goes beside the file, as <b>{offer.target}/</b>. {offer.exists ? "It's there already, from an earlier conversion: it opens as it is." : "Every number and every shape's wobble is kept, so it looks and moves the same."}</p>
        <p className="hint"><b>{offer.file}</b> itself isn't changed.</p>
        {offer.error && <p className="hint" role="alert">Couldn't convert it: {offer.error}</p>}
        <div className="acts"><a className="btn" href={LIBRARY}>All decks</a><button className="btn primary" autoFocus onClick={convertNow}>{offer.exists ? `Open ${offer.target}` : "Convert and edit"}</button></div>
      </div>
    </div>);

  // the widths you set are kept; on a narrower window the panels give way so the canvas keeps CANVAS_MIN
  // too narrow for three columns: the inspector floats over the canvas's right side instead of squeezing it
  const onPage = c?.kind === "components", inspShown = inspector && !onPage;
  const floatInsp = inspShown && winW - NAV.min - INSP.min < FLOAT_BELOW;
  const navShown = Math.min(navW, Math.max(NAV.min, winW - (inspShown && !floatInsp ? INSP.min : 0) - CANVAS_MIN));
  const insp = !inspShown ? 0 : floatInsp ? Math.min(inspW, Math.max(INSP.min, winW - navShown - 120)) : Math.min(inspW, Math.max(INSP.min, winW - navShown - CANVAS_MIN));
  const compProps = { deck, uses, groups, dismissed, sel: csel, setSel: setCsel, onHover: setHover, onClose: closeDeckComps, thumbs: lineThumbs, entry: (slug) => entryOf(deck, slug, 1), lastTitle, preview: previewRepeats,
    onEdit: editComponent, onRename: renameComp, onDelete: askDelete, onGo: goFromComps, onPlace: placeFromComps, onMake: applyRepeatsNow, onBlank: newBlank, onFromSlide: newFromSlide,
    onDismiss: async (g) => { setHover(null); setCsel(null); if (await change("dismiss a suggestion", (d) => dismissRepeat(d, g.key))) say("Dismissed: it won't be suggested again in this deck", ["Undo", () => undoRedo("undo")]); },
    onRestore: (keys) => change("bring back dismissed suggestions", (d) => restoreRepeats(d, keys)) };
  function askDelete(n) { setAsk({ kind: "delcomp", name: n, n: usesOf(deck, n).length, slides: uses.get(n)?.slides.length ?? 0, inside: usesOf(deck, n).some((x) => x.comp) }); }
  return (
    <div className={`app${cur?.kind === "component" ? " is-original" : ""}${inspShown ? "" : " no-insp"}${floatInsp ? " float-insp" : ""}${inspShown && slot ? " dock-style" : phone ? "" : " hide-style"}`}
      style={{ "--nav": `${navShown}px`, "--insp": `${insp}px`, "--inspcol": `${floatInsp ? 0 : insp}px`, ...(slot ? { "--st-top": `${slot.top}px`, "--st-h": `${slot.h}px` } : {}) }}>
      <header className="top">
        <div className="deckcell"><a className="btn icon ghost" href={LIBRARY} onClick={toLibrary} title="All decks" aria-label="All decks">{I.back}</a><DeckMenu store={store} id={DECK} name={deck?.title || session.name.replace(/\.deck$/, "")} title={`Editing the deck folder ${session.name}`} go={leaveFor} exportAs={exportCopy} /></div>
        <div className="crumbs">{crumbs.map((t, i) => <span key={i} className={i === crumbs.length - 1 ? "last" : ""}>{t}</span>)}</div>
        <div className="hdr-toast" aria-live="polite">{toast && <div key={toast.id} className={`toast ${toast.kind}`} title={toast.text}>{toast.kind === "agent" && <span className="agent-dot" />}<span className="tx">{toast.text}</span>{toast.action && <button onClick={() => { toast.action[1](); setToastRaw(null); }}>{toast.action[0]}</button>}</div>}</div>
        <Status status={status} />
        <span className="ur">
          <button className="btn icon" title="Undo (⌘Z)" aria-label="Undo" disabled={!session.undoStack.length && !e?.dirty} onClick={() => undoRedo("undo")}>{I.undo}</button>
          <button className="btn icon" title="Redo (⇧⌘Z)" aria-label="Redo" disabled={!session.redoStack.length} onClick={() => undoRedo("redo")}>{I.redo}</button>
        </span>
        <button className={`btn icon${inspector ? " on" : ""}`} title={inspector ? "Hide the inspector" : "Show the inspector"} aria-pressed={inspector} disabled={cur?.kind === "components"} onClick={() => { setInspector(!inspector); localStorage.setItem("excalideck.editor.inspectorShown", inspector ? "0" : "1"); }}>{I.panel}</button>
        <button className="btn primary" onClick={() => startPresent(false)} title="Present from this slide (⌘⏎). From the start: ⇧⌘⏎">{I.play} Present</button>
      </header>

      <Nav rows={rows} thumbs={lineThumbs} cur={cur} view={view} setView={setView} onOpen={openRow} changed={changedRows} stats={stats} isCurrent={isCurrent}
        onMenu={setMenu} onMove={moveRow} renaming={renaming} onRename={rename} onStartRename={(r) => setRenaming(r.id)} marks={marks}
        shelf={deck && <Shelf deck={deck} uses={uses} cands={likely} seen={likely.length <= seen} on={onPage} open={openDeckComps} onHover={setHover} onDragName={dragName} />} />
      {menu && <Menu menu={menu} close={() => setMenu(null)} act={act} canSection={!!deck} />}
      <Splitter side="left" label="Resize the slide list" width={navShown} setWidth={setNavW} def={NAV.def} min={NAV.min} max={NAV.max} room={room(insp)} />

      <main className="center">
        {session.unexported >= REMIND && backup !== "later" && <div className="banner warn">
          <span>This deck is only in this browser. It has {session.unexported} changes that aren't in any copy you've exported.</span>
          <button className="btn sm" disabled={backup === "busy"} onClick={() => exportCopy()}>Export a copy</button>
          <button className="btn sm ghost" onClick={() => setBackup("later")}>Not now</button>
        </div>}
        {recovery && <div className="banner warn">
          <span>Work on “{session.deck?.pictures.get(parseRef(recovery.ref)[0])?.title ?? recovery.ref}” from {new Date(recovery.at).toLocaleTimeString()} wasn't saved before the editor closed.</span>
          <button className="btn sm" onClick={() => restore(recovery)}>Restore it</button>
          <button className="btn sm ghost" onClick={() => { localStorage.removeItem(STORE(session.key)); setRecovery(null); }}>Discard</button>
        </div>}
        {session.error && <div className="banner bad"><span>The deck's files don't read right now (someone may be half-way through editing them), so saving is paused. Your work stays here. <code>{session.error}</code></span></div>}
        {clash && <div className="banner clash" role="alert">
          <span><b>{clash.both ? "Not saved: this slide changed in the files while you were editing it." : "Not saved."}</b> {clash.words}.</span>
          {clash.both && <button className="btn sm" onClick={() => settle("mine")} title="Save what's here over what changed in the files">Keep mine</button>}
          <button className="btn sm" onClick={clash.both ? () => settle("theirs") : dropMine} title="Show the slide as the files have it">{clash.both ? "Use the file's" : "Undo my change"}</button>
          {c?.kind === "slide" && <button className="btn sm" onClick={copyToNew} title="Put what's here on a new slide after this one, and leave this one as the files have it">Copy mine to a new slide</button>}
        </div>}
        {c?.kind === "component" && <div className="banner orig-banner" role="status">
          <span>{I.comp} <b>Editing the component “{c.name}”.</b> {(() => { const n = usesOf(deck, c.name).length, sl = uses.get(c.name)?.slides.length ?? 0; return n ? `Every copy changes with it: ${n === 1 ? "1 copy" : `${n} copies`} on ${plural(sl, "slide")}, except where a copy has its own.` : "It isn't used on any slide yet."; })()}</span>
          <button className="btn sm ghost" onClick={() => leaveComponent(true)} disabled={session.undoStack.length <= c.mark && !e?.dirty} title="Put the component back as it was when you started editing it">Discard</button>
          <button className="btn sm primary" onClick={() => leaveComponent(false)}>Done</button>
        </div>}
        <div className="canvas" ref={wrap} onDragOverCapture={(ev) => { if (ev.dataTransfer.types.includes("text/x-excalideck-component")) { ev.preventDefault(); ev.dataTransfer.dropEffect = "copy"; } }} onDropCapture={dropOnCanvas}>
          <Excalidraw excalidrawAPI={onApi} initialData={INITIAL} onChange={onChange} UIOptions={UI} />
          {vs && c?.kind === "slide" && k > 0 && showNew && prevIds && !playing && vs.els.filter((x) => !x.isDeleted && x.id !== PAGE && !prevIds.has(x.id) && !(x.type === "text" && x.containerId)).map((x) => box(x, 4, "ov-new"))}
          {vs && selCopy && !playing && (() => { const ps = vs.els.filter((x) => !x.isDeleted && x.customData?.excalideck?.use?.i === selCopy.i && !(x.type === "text" && x.containerId)); if (!ps.length) return null;
            const bs = ps.map(bbox), x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1])), x1 = Math.max(...bs.map((b) => b[0] + b[2])), y1 = Math.max(...bs.map((b) => b[1] + b[3]));
            return box({ id: selCopy.i, x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, 8, "ov-comp", `${selCopy.c}${selCopy.over.length ? " · own changes" : ""}`); })()}
          {vs && flash && vs.els.filter((x) => flash.ids.has(x.id)).map((x) => box(x, 6, "ov-agent", "Changed in the files"))}
          {onPage && deck && <DeckComponents {...compProps} />}
          {cameFrom && c?.kind === "slide" && <button className="btn sm dc-back" onClick={() => openDeckComps(cameFrom)}>{I.back} Back to components</button>}
          {c?.kind === "agenda" && deck && <Agenda deck={deck} slides={slides} rows={rows} thumbs={lineThumbs} sel={c.sel ?? null} setSel={(sel) => setCur((x) => (x?.kind === "agenda" ? { ...x, sel } : x))}
            change={change} moveSection={moveSection} openSlide={(j) => { const [slug, step] = parseRef(deck.order[j].ref); go({ kind: "slide", slug, step }); }}
            present={presentAt} editBoard={() => go({ kind: "board" })} askDelete={(row) => act("del", row)} say={say} undo={() => undoRedo("undo")} upload={uploadImage} />}
          {e?.readOnly && !e.agenda && <div className="ro-banner">
            <span>{c?.kind === "generated" ? "Made by Excalideck from the agenda board, so it isn't edited here." : ""}</span>
            {deck?.board && <button className="btn sm" onClick={() => go({ kind: "board" })}>Edit the board</button>}
          </div>}
          {copyAsk && !playing && <div className="scope-chip copy-chip" role="group" aria-label="What your change reaches">
            <span>{I.comp} This copy of <b>{copyAsk.c}</b> has its own {wordsOf(copyAsk.keys)} now.</span>
            <button className="btn sm" onClick={keepCopy}>Keep it to this copy</button>
            <button className="btn sm pink" onClick={() => applyCopy(copyAsk)} title={copyAsk.others - copyAsk.follow ? `The other ${copyAsk.others - copyAsk.follow} have their own ${wordsOf(copyAsk.keys)}, and keep it` : ""}>{copyAsk.others === 0 ? "Change the component" : copyAsk.follow === copyAsk.others ? `Change all ${copyAsk.others + 1} copies` : `Change the component (${copyAsk.follow} of ${copyAsk.others} other copies follow)`}</button>
          </div>}
          {nChanged > 0 && c?.kind === "slide" && own > 1 && (
            <div className="scope-chip" role="group" aria-label="Which steps your change reaches">
              <span>{nChanged === 1 ? "1 change" : `${nChanged} changes`} on step {k + 1}. Show {nChanged === 1 ? "it" : "them"} on:</span>
              <div className="seg">{scopeOpts.map(([v, l]) => <button key={v} className={sc === v ? "on" : ""} aria-pressed={sc === v} onClick={() => setScope(v)}>{l}</button>)}</div>
            </div>)}
        </div>
        {c?.kind === "slide" && pic && (
          <div className="steps">
            {n > 1 ? <>
              <span className="lbl">Build</span>
              {strip.map((m, j) => {
                const here = j === k, img = lineThumbs.get(entryOf(deck, m.slug, m.step));
                return (
                  <div key={`${m.slug}:${m.step}`} className={`step${here ? " on" : ""}`}>
                    <button className="pick" onClick={() => { if (!here) go({ kind: "slide", slug: m.slug, step: m.step }); focusCanvas(); }} title={`Step ${j + 1}${m.i < 0 ? " (not shown in the talk)" : ""}`} aria-label={`Step ${j + 1}`} aria-current={here}>
                      {img ? <img src={img} alt="" /> : <span className="ph" />}<span className="no">{j + 1}</span>
                    </button>
                    <button className="x" title={`Delete step ${j + 1}`} aria-label={`Delete step ${j + 1}`} onClick={() => removeStep(m, j, row)}>{I.close}</button>
                  </div>);
              })}
              <button className="step add" onClick={newStep} title={`Add a step after step ${k + 1}`}>{I.plus}<span>Step</span></button>
              <div className="sp" />
              {k > 0 && <label className="shownew"><input type="checkbox" checked={showNew} onChange={(ev) => setShowNew(ev.target.checked)} /><span className="sw" />Outline what step {k + 1} adds</label>}
            </> : <>
              <button className="btn ghost add-build" onClick={newStep}>{I.plus} Add build step</button>
              <span className="hint">Show this slide in steps. Each step keeps only what it adds or changes.</span>
            </>}
          </div>)}
      </main>

      {inspShown && !floatInsp && <Splitter side="right" label="Resize the inspector" width={insp} setWidth={setInspW} def={INSP.def} min={INSP.min} max={INSP.max} room={room(navShown)} />}
      {inspShown && (
        <aside className="insp" aria-label="Inspector">
          <div className="tabs insp-tabs" role="tablist">{[["style", "Style"], ["animate", "Animate"], ["comps", "Components"]].map(([t, l]) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{l}</button>))}</div>
          {tab === "comps" ? (deck && <Components deck={deck} uses={uses} here={here} sel={selCopy} makeCount={makeCount} editing={c?.kind === "component" ? c.name : null} suggested={likely.length}
              onMake={() => setAsk({ kind: "make", ids: selIds() })} onPlace={(n) => { setHover(null); placeNow(n); }} onEdit={editComponent} onDetach={detachNow} onReset={resetNow} onApply={() => applyCopy(selCopy)} sizeKey={SIZE} onHover={setHover} onPick={(n, copies) => { const i = selCopy?.c === n ? copies.indexOf(selCopy.i) : -1; selectCopy(copies[(i + 1) % copies.length]); }} onAll={openDeckComps} onDragName={dragName} />)
          : tab === "animate" ? <div className="pane anim">
              {c?.kind === "slide" && headOf(deck, c) ? <Animate head={headOf(deck, c)} stepNo={k >= 0 ? k + 1 : c.step} els={vs?.els} prevIds={prevIds} write={writeHead} preview={preview} playing={playing} readOnly={!!e?.readOnly} />
                : <p className="hint">{c?.kind === "agenda" ? "The agenda moves by itself, in the style you pick on the page: the walk-through, each section's title card, and the returns. There's nothing to time here. Press Play on the page to see it; in Present, A shows the agenda from any slide." : c?.kind === "board" ? "The agenda board's cards zoom to their sections; it has no arrival of its own to set." : c?.kind === "component" ? "A component arrives with the slide or step its copy is on: set that on the slide. Its parts keep their names, so they morph from slide to slide." : "Made by Excalideck from the agenda board, so its animation is set there."}</p>}
            </div>
            : styleable && phone ? <div className="pane"><p className="hint">The window is narrow, so the colours, stroke and text are behind the palette button in the bar under the canvas. Hide the inspector (top right) to see the whole slide.</p></div>
            : styleable ? <div className="style-slot" ref={slotRef} />
            : <div className="pane"><p className="hint">{c?.kind === "agenda" ? "Pick a style on the page. Every style uses your sections' titles and pictures." : e?.readOnly ? "This slide is made for you, so there's nothing to style here." : "Select something on the slide, or pick a drawing tool, to set its colour, stroke and text."}</p>
                {e && !e.readOnly && <SaveNote status={status} />}</div>}
        </aside>)}

      {ask?.kind === "delsec" && <div className="dialog-back" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setAsk(null); }}>
        <div className="dialog" role="dialog" aria-labelledby="ds-h" onKeyDown={(ev) => { if (ev.key === "Escape") { ev.stopPropagation(); setAsk(null); } }}>
          <h3 id="ds-h">Delete the section “{ask.row.title}”?</h3>
          <p className="hint">{ask.n ? `It has ${plural(ask.n, "slide")}. Keep them, and they join the section before it; or delete them with it.` : "It has no slides of its own."} Its card leaves the agenda board. You can undo this.</p>
          <div className="acts">
            <button className="btn ghost" onClick={() => setAsk(null)}>Cancel</button>
            {ask.n > 0 && <button className="btn" onClick={() => deleteSectionNow(ask.row, "delete")}>Delete the slides too</button>}
            <button className="btn primary" autoFocus onClick={() => deleteSectionNow(ask.row, "keep")}>{ask.n ? "Keep the slides" : "Delete it"}</button>
          </div>
        </div>
      </div>}
      {ask?.kind === "make" && api.current && <MakeDialog api={api.current} ids={ask.ids} onCancel={() => setAsk(null)} onMake={makeNow} />}
      {ask?.kind === "delcomp" && (ask.inside ? <div className="dialog-back" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setAsk(null); }}><div className="dialog" role="dialog"><h3>“{ask.name}” is inside another component</h3><p className="hint">Delete or detach it there first: edit that component, select its copy of “{ask.name}”, and press Detach.</p><div className="acts"><button className="btn primary" autoFocus onClick={() => setAsk(null)}>OK</button></div></div></div>
        : <DeleteDialog name={ask.name} n={ask.n} slides={ask.slides} onCancel={() => setAsk(null)} onDelete={(how) => deleteComp(ask.name, how)} />)}
      {present && <Present frame={present.frame} onEnd={endPresent} />}
    </div>
  );

  async function restore(rec) {
    setRecovery(null);
    const [slug, step] = parseRef(rec.ref);
    if (!session.deck.pictures.has(slug) && rec.ref !== session.deck.board?.slug) { say("That slide isn't in the deck any more, so its unsaved work can't go back", null, "bad"); return; }
    await go(rec.ref === session.deck.board?.slug ? { kind: "board" } : { kind: "slide", slug, step });
    setTimeout(() => {
      const a = api.current; if (!a || !ed.current) return;
      a.updateScene({ elements: [page(...ed.current.size, session.deck.background), ...rec.canvas], captureUpdate: NEVER });
      Object.assign(ed.current, { lastOpened: rec.opened, external: true, dirty: true });
      save();
    }, 120);
  }
}

function Status({ status }) {
  const t = { saved: "Saved", saving: "Saving…", pending: "Unsaved changes", error: "Not saved", clash: "Not saved", paused: "Not saved" }[status.kind];
  return <span className={`saved s-${status.kind}`} title={status.text || (status.kind === "saved" ? "Everything you see is in the deck's files" : "")} role="status">{t}</span>;
}
function SaveNote({ status }) {
  if (status.kind === "saved" || status.kind === "saving" || status.kind === "pending") return null;
  return <p className="hint bad">{status.text}</p>;
}

function Present({ frame, onEnd }) {
  const ref = useRef(), [hint, setHint] = useState(true), done = useRef(false);
  const end = () => { if (done.current) return; done.current = true; onEnd(ref.current?.contentWindow?.__deck?.idx ?? frame - 1); };
  useEffect(() => { const t = setTimeout(() => setHint(false), 2600); return () => clearTimeout(t); }, []);
  const onLoad = () => {
    const w = ref.current.contentWindow;
    w.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); end(); } }, true);
    document.activeElement?.blur(); ref.current.focus(); w.focus(); // the player needs the keys, not whatever had them
  };
  useEffect(() => { const on = (e) => { if (e.key === "Escape") end(); }; addEventListener("keydown", on); return () => removeEventListener("keydown", on); }, []);
  return (
    <div className="present">
      <iframe ref={ref} src={`/player/?deck=${encodeURIComponent(DECK)}&frame=${frame}`} onLoad={onLoad} title="Presenting" />
      <div className={`present-hint${hint ? "" : " gone"}`}>Presenting. <kbd>Esc</kbd> goes back to editing where you stopped.</div>
    </div>
  );
}
