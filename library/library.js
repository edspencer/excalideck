// The library page: the chosen deck playing in the player on the left, and down the right a sidebar with two pages.
// The top one is the deck's overview, its slides as a tree in one of four views. The deck chooser, every deck in
// ~/.excalideck/config.json, is a page below it: click the deck's name to get there. The URL is
// /library/?deck=<id>, so a deck in the library has a link of its own.
//
// The player is an iframe on /player/?deck=<id>&watch, the same page `excalideck serve` shows, so presenting from
// here is presenting. It tells this page which slides the deck has and which one is showing, draws the thumbnails,
// and goes to a slide when asked (all by postMessage). Edit goes to the
// slide editor, /editor/?deck=<id>: the same app, another page. All three find decks through a store (src/store/).
import { outline } from "../src/scene.js";
import { openStore } from "../src/store/index.js";
import { download, exportExcalidraw, exportZip, importFile } from "../src/store/transfer.js";

const store = await openStore();

const $ = (s) => document.querySelector(s);
const stage = $("#stage"), list = $("#list"), find = $("#find"), tree = $("#tree");
let groups = [], current = new URLSearchParams(location.search).get("deck");

const playerUrl = (id) => `/player/?deck=${encodeURIComponent(id)}&watch`;
const editorUrl = (id) => `/editor/?deck=${encodeURIComponent(id)}`;
const HOME = /^\/(Users|home)\/[^/]+(?=\/|$)/;
const tilde = (p) => (p ? p.replace(HOME, "~") : p);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const stored = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

// ── the sidebar ───────────────────────────────────────────────────────────────

const CLOSED = "excalideck.library.closed";
function setOpen(open) {
  document.body.classList.toggle("closed", !open);
  stored(CLOSED, open ? "" : "1");
  focusPlayer();
}
if (stored(CLOSED)) document.body.classList.add("closed");
for (const b of document.querySelectorAll(".close")) b.onclick = () => setOpen(false);
$("#open").onclick = () => setOpen(true);
$("#present").onclick = () => current && open(playerUrl(current), "_blank");

/** Says something for a few seconds, or until something else is said. */
let noteT;
function say(text, long = false) {
  $("#note").textContent = text; $("#note").hidden = false;
  clearTimeout(noteT); noteT = setTimeout(() => ($("#note").hidden = true), long ? 9000 : 3500);
}
const deckOf = (id) => groups.flatMap((g) => g.decks).find((d) => d.id === id);

// ── the ⋯ menu ────────────────────────────────────────────────────────────────

/** What can be done with a deck here: [label, a line about it, what it does]. */
function actions(d) {
  return [
    d.folder && ["Export as .zip", "The whole deck, as a folder of files", () => save(exportZip(store, [d]))],
    ["Export as .excalidraw", "One file, to open in Excalidraw", () => save(exportExcalidraw(store, d))],
    store.can.rename && ["Rename…", "", () => rename(d)],
    store.can.remove && ["Delete…", "", () => remove(d)],
  ].filter(Boolean);
}
/** A question in a dialog. Resolves to true, or to what was typed if there's an `input` to start from; null if not.
 * `choices`, [{ value, label }], adds a list to choose from: what was chosen is the list's value afterwards. */
function ask({ title, text = "", input, ok, danger, choices = [], chosen }) {
  const d = $("#ask"), field = d.querySelector("input"), yes = d.querySelector("[value=yes]");
  d.querySelector("h2").textContent = title; d.querySelector("p").textContent = text;
  field.hidden = input === undefined; field.required = !field.hidden; field.value = input ?? "";
  const pick = d.querySelector("select");
  pick.hidden = !choices.length; pick.replaceChildren(...choices.map((c) => new Option(c.label, c.value, false, c.value === chosen)));
  yes.textContent = ok; yes.classList.toggle("danger", !!danger);
  d.returnValue = "";
  d.showModal();
  if (input !== undefined) field.select();
  return new Promise((done) => { d.onclose = () => done(d.returnValue !== "yes" ? null : input === undefined ? true : field.value.trim() || null); });
}
/** Do something to the store, then show it; or say why it didn't work. */
async function change(fn) { try { const r = await fn(); await load(); return r; } catch (err) { say(err.message, true); } }
async function rename(d) {
  const name = await ask({ title: "Rename the deck", input: d.name, ok: "Rename" });
  if (name && name !== d.name) { await change(() => store.rename(d.id, name)); titles(d.id); }
}
async function remove(d) {
  const kept = !d.exported ? "It has never been exported, so there's no other copy." : d.unexported ? `Your last export, ${ago(d.exported)}, is missing ${changes(d.unexported)}.` : `You exported it ${ago(d.exported)}.`;
  if (!(await ask({ title: `Delete “${d.name}”?`, text: `It's only in this browser, and deleting it can't be undone. ${kept}`, ok: "Delete", danger: true }))) return;
  await change(() => store.remove(d.id));
  if (current === d.id && !deckOf(d.id)) { history.replaceState(null, "", location.pathname); nothing(); }
}
/** The folders a new deck can go in. None in the browser's store, which has no folders. */
const folders = () => groups.filter((g) => g.kind === "folder" && !g.missing);
const canCreate = () => !!store.can.create && (store.kind === "browser" || folders().length > 0);
async function create() {
  const all = folders(), here = all.find((g) => g.decks.some((d) => d.id === current)) ?? all[0];
  const name = await ask({ title: "New deck", input: "My deck", ok: "Create", text: all.length === 1 ? `In ${tilde(here.path)}` : "",
    ...(all.length > 1 ? { choices: all.map((g) => ({ value: g.name, label: `In ${g.name}: ${tilde(g.path)}` })), chosen: here.name } : {}) });
  const folder = all.length > 1 ? $("#ask select").value : here?.name;
  const id = name && (await change(() => store.create({ name, folder })));
  if (id) location.href = editorUrl(id);
}
async function example() {
  try { await bringIn([new File([await (await fetch("/examples/snapline/snapline.excalidraw")).blob()], "Example.excalidraw")]); }
  catch (err) { say(`Couldn't open the example: ${err.message}`, true); }
}
const changes = (n) => `${n} change${n === 1 ? "" : "s"}`;
function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000), of = (n, w) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
  return m < 1 ? "just now" : m < 60 ? of(m, "minute") : m < 1440 ? of(Math.floor(m / 60), "hour") : of(Math.floor(m / 1440), "day");
}
/** For a deck that's only in this browser: when it was last exported. Stronger once there's a lot to lose. */
function backup() {
  const d = store.kind === "browser" && deckOf(current), el = $("#backup");
  el.hidden = !d;
  if (!d) return;
  el.classList.toggle("due", d.unexported >= 100);
  el.querySelector("span").textContent = `Only in this browser. ${!d.exported ? "Not exported yet." : d.unexported ? `Exported ${ago(d.exported)}, ${changes(d.unexported)} since.` : `Exported ${ago(d.exported)}.`}`;
}

async function save(exporting) {
  try {
    const name = await download(exporting);
    await load();
    say(`Exported ${name}`);
  } catch (err) { say(`Couldn't export it: ${err.message}`, true); }
}
function menu(open) {
  const m = $("#menu"), b = $("#more"), d = open && deckOf(current);
  b.setAttribute("aria-expanded", String(!!d));
  m.hidden = !d;
  if (!d) return;
  m.replaceChildren(...actions(d).map(([label, about, run]) => {
    const x = document.createElement("button"), s = document.createElement("small");
    x.setAttribute("role", "menuitem"); s.textContent = about; x.append(label, ...(about ? [s] : []));
    x.onclick = () => { menu(false); run(); };
    return x;
  }));
  const r = b.getBoundingClientRect();
  Object.assign(m.style, { top: `${r.bottom + 6}px`, right: `${Math.max(8, innerWidth - r.right)}px` });
  m.firstChild.focus();
}
$("#more").onclick = (e) => { e.stopPropagation(); menu($("#menu").hidden); };
addEventListener("click", (e) => { if (!$("#menu").contains(e.target)) menu(false); });
addEventListener("blur", () => menu(false)); // a click in the player
$("#menu").addEventListener("keydown", (e) => {
  const all = [...$("#menu").children], i = all.indexOf(document.activeElement);
  if (e.key === "Escape") { menu(false); $("#more").focus(); }
  else if (e.key === "ArrowDown") all[(i + 1) % all.length].focus();
  else if (e.key === "ArrowUp") all.at(i - 1).focus();
  else return;
  e.preventDefault(); e.stopPropagation();
});

$("#new").onclick = create;

// ── importing, where decks can be added from here ─────────────────────────────

async function bringIn(files) {
  const got = [], wrong = [];
  for (const f of files) try { got.push(...(await importFile(store, f))); } catch (err) { wrong.push(err.message); }
  await load();
  if (got.length) show(got.at(-1), true);
  if (wrong.length) say(wrong.join(" · "), true); else if (got.length) say(got.length === 1 ? `Imported ${deckOf(got[0])?.name}` : `Imported ${got.length} decks`);
}
/** Files dropped on `win` (this page, or the player's inside it) are imported, not played. */
function takeDrops(win) {
  const on = (type, fn) => win.addEventListener(type, (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.stopImmediatePropagation(); fn(e); } }, true);
  on("dragover", () => document.body.classList.add("dropping"));
  on("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
  on("drop", (e) => { document.body.classList.remove("dropping"); bringIn([...e.dataTransfer.files]); });
}
if (store.can.import) {
  $("#import").hidden = false;
  $("#backup button").onclick = () => { const d = deckOf(current); if (d) save(exportZip(store, [d])); };
  $("#import").onclick = () => $("#file").click();
  $("#file").onchange = async (e) => { const files = [...e.target.files]; e.target.value = ""; await bringIn(files); };
  takeDrops(window);
}

/** Shows the deck chooser (a page below the overview) or goes back up to the overview. */
function picking(on) {
  if (!current) on = true; // nothing chosen yet: the chooser is all there is
  document.body.classList.toggle("picking", on);
  $("#back").hidden = !current; $("#decks-title").hidden = !!current;
  if (on) { render(); list.querySelector("a.deck.on")?.scrollIntoView({ block: "nearest" }); }
  else { find.value = ""; focusPlayer(); }
}
$("#deck").onclick = () => picking(true);
$("#back").onclick = () => picking(false);

function render() {
  const q = find.value.trim().toLowerCase();
  const hit = (d) => !q || `${d.id} ${d.name}`.toLowerCase().includes(q);
  list.innerHTML = groups.map((g) => {
    const decks = g.decks.filter(hit);
    if (q && !decks.length) return "";
    let lastDir = null, rows = "";
    for (const d of decks) {
      if (d.dir !== lastDir && d.dir) rows += `<div class="sub">${esc(d.dir)}/</div>`;
      lastDir = d.dir;
      rows += `<a class="deck${d.id === current ? " on" : ""}${d.missing ? " gone" : ""}" href="?deck=${esc(encodeURIComponent(d.id))}"
        data-id="${esc(d.id)}" title="${esc(d.path)}">${esc(d.name)}</a>`;
    }
    if (!rows && !g.missing) rows = `<div class="sub">no decks here</div>`;
    const where = g.missing ? `missing: ${tilde(g.path)}` : g.kind === "browser" ? "kept in this browser" : g.kind === "decks" ? "listed on their own" : tilde(g.path);
    return `<section class="group${g.missing ? " missing" : ""}"><h3>${esc(g.name)} <small title="${esc(g.path ?? "")}">${esc(where)}</small></h3>${rows}</section>`;
  }).join("") || `<div class="sub">${q ? "nothing matches" : ""}</div>`;
}

list.addEventListener("click", (e) => {
  const a = e.target.closest("a.deck");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return; // cmd-click still opens it in a new tab
  e.preventDefault();
  show(a.dataset.id, true);
});
find.addEventListener("input", render);
find.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const first = list.querySelector("a.deck"); if (first) show(first.dataset.id, true); }
  if (e.key === "Escape") { if (find.value) { find.value = ""; render(); } else picking(false); find.blur(); focusPlayer(); }
});

// ── the overview ──────────────────────────────────────────────────────────────
// What the player said about the deck: its slides (title, depth, series), which one is showing, and thumbnails.
let deck = null;
const VIEWS = [
  ["outline", "Outline", `<path d="M2 3.5h9M5 8h9M5 12.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`],
  ["filmstrip", "Filmstrip", `<g fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="1.5" width="10" height="5.5" rx="1"/><rect x="3" y="9" width="10" height="5.5" rx="1"/></g>`],
  ["strips", "Rows and strips", `<g fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.5" y="2.5" width="5" height="3.5" rx=".8"/><rect x="1.5" y="10" width="3.2" height="3" rx=".6"/><rect x="6.4" y="10" width="3.2" height="3" rx=".6"/><rect x="11.3" y="10" width="3.2" height="3" rx=".6"/></g><path d="M8.5 4.25h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`],
  ["map", "Section map", `<g fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="9" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="1.5" y="9" width="5.5" height="5.5" rx="1"/><rect x="9" y="9" width="5.5" height="5.5" rx="1"/></g>`],
];
const VIEW = "excalideck.library.view";
let view = VIEWS.some(([v]) => v === stored(VIEW)) ? stored(VIEW) : "outline";
function setView(v) {
  view = v; stored(VIEW, v);
  $("#views").innerHTML = VIEWS.map(([k, name, svg], n) =>
    `<button data-view="${k}" class="${k === v ? "on" : ""}" title="${name} (⌥${n + 1})"><svg viewBox="0 0 16 16">${svg}</svg></button>`).join("");
  paint(true);
}
$("#views").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view); });

// Which nodes are open. Left alone, a top-level node with children is open, and so is any node holding the slide on
// screen; a click on its caret overrides that until the deck changes.
let opened = new Map();
const keyOf = (n) => `${n.steps[0]}:${deck.slides[n.steps[0]].title}`;
const holds = (n, i) => n.steps.includes(i) || n.kids.some((k) => holds(k, i));
const isOpen = (n) => opened.get(keyOf(n)) ?? (holds(n, deck.idx) || (n.level === 0 && !n.series && n.kids.length > 0));
const size = (n) => n.steps.length + n.kids.reduce((a, k) => a + size(k), 0);

const caret = (n, open) => (n.kids.length || n.series)
  ? `<span class="caret${open ? " open" : ""}" data-toggle="${esc(keyOf(n))}"><svg viewBox="0 0 10 10"><path d="M3.5 2 L7 5 L3.5 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`
  : `<span class="caret"></span>`;
const STACK = `<svg class="stk" viewBox="0 0 14 14"><rect x="1.5" y="4.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4.5 2.5h6a1.5 1.5 0 0 1 1.5 1.5v6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const img = (i, cls = "") => `<img class="th${cls}" data-th="${i}" src="${deck.thumbs[i] || BLANK}" alt="">`;
const num = (i) => deck.slides[i].name.match(/^\s*(\d+(?:\.\d+)?)/)?.[1] ?? String(i + 1);
const title = (i) => esc(deck.slides[i].title);
const on = (i) => (i === deck.idx ? " on" : "");
const tip = (i) => `title="${esc(`${i + 1}. ${deck.slides[i].title}`)}"`;

function outlineView(nodes, out = []) {
  for (const n of nodes) {
    const i = n.steps[0], open = isOpen(n), pad = 4 + n.level * 16;
    const tail = n.series ? `${STACK}<span class="scnt">${n.steps.length}</span>` : n.kids.length && !open ? `<span class="cnt">${size(n) - 1}</span>` : "";
    out.push(`<div class="row l${n.level}${n.series && !open && n.steps.includes(deck.idx) ? " on" : on(i)}" style="padding-left:${pad}px" data-i="${i}" ${tip(i)}>${caret(n, open)}<span class="t">${title(i)}</span>${tail}<span class="n">${num(i)}</span></div>`);
    if (n.series && open && n.steps.length > 1) {
      out.push(`<div class="rail" style="--rl:${pad + 7}px">`);
      for (const s of n.steps.slice(1)) out.push(`<div class="row${on(s)}" style="padding-left:${pad + 20}px" data-i="${s}" ${tip(s)}><span class="t">${title(s)}</span><span class="n">${num(s)}</span></div>`);
      out.push(`</div>`);
    }
    if (open) outlineView(n.kids, out);
  }
  return out.join("");
}

function filmstripView(nodes, out = []) {
  for (const n of nodes) {
    const i = n.steps[0], open = isOpen(n), ind = `margin-left:${n.level * 16}px`;
    if (n.series && open) { // the steps behind a rail; the first one carries the caret and the series' title
      out.push(`<div class="srail" style="margin-left:${32 + n.level * 16}px">`);
      n.steps.forEach((s, j) => out.push(`<div class="fs l${n.level}${on(s)}" data-i="${s}" ${tip(s)} style="margin-left:-${40 + n.level * 16}px"><div class="g">${s + 1}${j ? "" : caret(n, open)}</div><div class="b" style="${ind}"><div class="card">${img(s)}</div>${j ? "" : `<div class="cap">${title(s)} <span class="scnt">· ${n.steps.length}</span></div>`}</div></div>`));
      out.push(`</div>`);
    } else {
      const stack = n.series ? " stack" : "", badge = n.series ? `<span class="badge">${STACK}${n.steps.length}</span>` : "";
      const cap = n.level < 2 || n.series ? `<div class="cap">${title(i)}${n.kids.length && !open ? ` <span class="cnt">· ${size(n) - 1}</span>` : ""}</div>` : "";
      out.push(`<div class="fs l${n.level}${n.series && n.steps.includes(deck.idx) ? " on" : on(i)}" data-i="${i}" ${tip(i)}><div class="g">${i + 1}${caret(n, open)}</div><div class="b" style="${ind}"><div class="card${stack}">${img(i)}${badge}</div>${cap}</div></div>`);
    }
    if (open) filmstripView(n.kids, out);
  }
  return out.join("");
}

function stripsView(nodes, out = []) {
  for (const n of nodes) {
    const i = n.steps[0], open = isOpen(n), pad = 2 + n.level * 14;
    if (n.series) {
      const last = n.steps.at(-1);
      out.push(`<div class="ser l${n.level}" style="padding-left:${pad}px"><div class="h l${n.level}">${caret(n, open)}<span class="t" data-i="${i}">${title(i)}</span>${STACK}<span class="scnt">${n.steps.length}</span><span class="n">${num(i)}–${num(last)}</span></div>
        <div class="strip" style="padding-left:20px">${n.steps.map((s) => `<span data-i="${s}" ${tip(s)}>${img(s, on(s))}</span>`).join("")}</div></div>`);
    } else {
      out.push(`<div class="tr l${n.level}${on(i)}" style="padding-left:${pad}px" data-i="${i}" ${tip(i)}>${caret(n, open)}${img(i)}<span class="t">${title(i)}</span>${n.kids.length && !open ? `<span class="cnt">${size(n) - 1}</span>` : ""}<span class="n">${num(i)}</span></div>`);
    }
    if (open) stripsView(n.kids, out);
  }
  return out.join("");
}

// One card per top-level node. A card is named after its first slide, unless that title repeats on another card
// (an agenda you come back to before each section): then after its first child, and the repeat is drawn faded.
function mapView(roots) {
  const titles = roots.map((r) => deck.slides[r.steps[0]].title);
  return roots.map((r, k) => {
    const repeat = titles.indexOf(titles[k]) !== titles.lastIndexOf(titles[k]);
    const name = repeat && r.kids.length && !r.series ? deck.slides[r.kids[0].steps[0]].title : titles[k];
    const cells = [];
    const walk = (n) => { n.steps.forEach((s, j) => cells.push({ s, series: !!n.series, first: j === 0, last: j === n.steps.length - 1, hub: n === r && repeat && !n.series })); n.kids.forEach(walk); };
    walk(r);
    const cur = cells.some((c) => c.s === deck.idx);
    return `<div class="sec${cur ? " cur" : ""}"><div class="h"><b data-i="${r.steps[0]}">${esc(name)}</b><span class="cnt">${cells.length}</span></div><div class="grid">${cells.map((c) =>
      `<div class="cell${on(c.s)}${c.hub ? " hub" : ""}" data-i="${c.s}" ${tip(c.s)}>${img(c.s)}${c.series ? `<span class="bar${c.first ? " s" : ""}${c.last ? " e" : ""}"></span>` : ""}</div>`).join("")}</div></div>`;
  }).join("");
}

function paint(scroll) {
  if (!deck) { tree.innerHTML = current ? `<div class="none">Loading…</div>` : ""; $("#stats").textContent = ""; return; }
  const o = deck.outline, top = tree.scrollTop;
  tree.innerHTML = !deck.slides.length ? `<div class="none">No slides</div>`
    : { outline: () => outlineView(o.roots), filmstrip: () => filmstripView(o.roots), strips: () => stripsView(o.roots), map: () => mapView(o.roots) }[view]();
  tree.scrollTop = top;
  if (scroll) tree.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  const nested = o.nodes.some((n) => n.level > 0), series = o.nodes.filter((n) => n.series).length;
  $("#stats").textContent = [`${deck.slides.length} slide${deck.slides.length === 1 ? "" : "s"}`,
    nested && `${o.roots.length} section${o.roots.length === 1 ? "" : "s"}`, series && `${series} series`].filter(Boolean).join(" · ");
}

tree.addEventListener("click", (e) => {
  const t = e.target.closest("[data-toggle]");
  if (t) {
    const n = deck.outline.nodes.find((x) => keyOf(x) === t.dataset.toggle);
    opened.set(t.dataset.toggle, !isOpen(n));
    paint(false);
    return;
  }
  const el = e.target.closest("[data-i]");
  if (el) { frame?.contentWindow.postMessage({ excalideck: "go", idx: +el.dataset.i }, location.origin); focusPlayer(); }
});

let gen = 0;
addEventListener("message", (e) => {
  if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow) return;
  const m = e.data || {};
  if (m.excalideck === "key") key(m.key);
  else if (m.excalideck === "deck") { // a deck loaded, or reloaded after a save: redraw the thumbnails too
    const thumbs = deck?.slides.length === m.slides.length ? deck.thumbs : [];
    if (deck?.id !== current) opened = new Map();
    deck = { id: current, slides: m.slides, idx: m.idx, outline: outline(m.slides), thumbs };
    paint(true);
    frame.contentWindow.postMessage({ excalideck: "thumbs", width: 480, gen: ++gen }, location.origin);
  } else if (m.excalideck === "slide" && deck) { deck.idx = m.idx; paint(true); }
  else if (m.excalideck === "thumb" && deck && m.gen === gen) {
    deck.thumbs[m.i] = m.url;
    for (const im of tree.querySelectorAll(`img[data-th="${m.i}"]`)) im.src = m.url;
  }
});

// ── the stage ─────────────────────────────────────────────────────────────────

let frame;
function titles(id) {
  const d = deckOf(id);
  document.title = d ? `${d.name} · excalideck` : "excalideck library";
  $("#deck span").textContent = d?.name ?? id.split("/").pop().replace(/\.(excalidraw|deck)$/, "");
}
/** No deck chosen: the list is all there is. */
function nothing() { current = null; frame?.remove(); frame = null; deck = null; emptyState({ groups }); render(); }
function show(id, push) {
  current = id;
  if (push) history.pushState(null, "", `?deck=${encodeURIComponent(id)}`);
  const d = deckOf(id);
  titles(id); backup();
  $("#present").disabled = $("#more").disabled = !id;
  $("#edit").href = editorUrl(id);
  $("#empty").hidden = true;
  deck = null; paint(false);
  frame?.remove();
  frame = document.createElement("iframe");
  frame.title = d?.name ?? id;
  frame.allow = "fullscreen";
  frame.src = playerUrl(id);
  frame.onload = () => { if (store.can.import) takeDrops(frame.contentWindow); focusPlayer(); };
  stage.append(frame);
  picking(false);
  render();
}
function focusPlayer() { if (frame && document.activeElement !== find) frame.contentWindow?.focus(); }

function emptyState(doc) {
  const el = $("#empty");
  el.hidden = false;
  const none = !doc.groups.length;
  if (store.kind === "browser" && none && !doc.error) {
    el.innerHTML = `<div class="start"><h1>Slide decks where the diagram moves</h1>
      <p>Draw slides in Excalidraw. Shapes that are on two slides move from one to the other when you present.</p>
      <p class="acts"><button class="btn primary" data-do="new">New deck</button><button class="btn" data-do="import">Import a deck</button><button class="btn" data-do="example">Open the example</button></p>
      <p class="fine">Decks are kept in this browser and sent nowhere. Clearing the browser's data deletes them, and Safari may
      delete them if you don't come back for a week. Export a copy of anything you'd miss.</p></div>`;
    for (const [what, run] of Object.entries({ new: create, import: () => $("#file").click(), example })) el.querySelector(`[data-do=${what}]`).onclick = run;
    picking(true);
    return;
  }
  if (doc.error) { el.innerHTML = `<div><h1>Couldn't read the library</h1><p>${esc(doc.error)}</p></div>`; picking(true); setOpen(true); return; }
  el.innerHTML = none ? `<div><h1>No decks yet</h1>
      <p>The library lists the folders and decks in <code>${esc(doc.config ?? "~/.excalideck/config.json")}</code>.</p>
      <pre>excalideck add ~/code/diagrams          # every deck under it
excalideck add "~/talks/Intro.excalidraw"  # one deck</pre></div>`
    : canCreate() && !doc.groups.some((g) => g.decks.length) ? `<div><h1>No decks yet</h1><p>Make one here, or put one in a folder on the right.</p><p><button class="btn primary" data-do="new">New deck</button></p></div>`
    : `<div><h1>Pick a deck</h1><p>Choose one on the right, or press <code>/</code> to find one.</p></div>`;
  if (!none) el.querySelector("[data-do=new]")?.addEventListener("click", create);
  picking(true);
  if (none) setOpen(true);
}

addEventListener("popstate", () => {
  const id = new URLSearchParams(location.search).get("deck");
  if (id) show(id, false); else nothing();
});

// Keys: \ shows or hides the sidebar, / finds a deck, ⌥1–⌥4 switch the overview's view. The player forwards the
// same keys when it has focus (Excalidraw's own number keys are its tools, hence the ⌥).
function key(k) {
  if (k === "\\") { setOpen(document.body.classList.contains("closed")); return true; }
  if (k === "/") { setOpen(true); picking(true); find.focus(); find.select(); return true; }
  const v = /^view([1-4])$/.exec(k);
  if (v) { setOpen(true); setView(VIEWS[v[1] - 1][0]); return true; }
  return false;
}
addEventListener("keydown", (e) => {
  if (e.target === find || e.metaKey || e.ctrlKey) return;
  const k = e.altKey ? (/^Digit[1-4]$/.test(e.code) ? `view${e.code.slice(5)}` : "") : e.key;
  if (key(k)) e.preventDefault();
});

// ── load ──────────────────────────────────────────────────────────────────────

async function load() {
  let doc;
  try {
    doc = await store.list();
    $("#warn").textContent = "";
  } catch (err) {
    $("#warn").textContent = `Couldn't read the library: ${err.message}`;
    doc = { groups, config: null, error: err.message };
  }
  groups = doc.groups;
  $("#new").hidden = !canCreate();
  const n = groups.reduce((s, g) => s + g.decks.length, 0);
  const count = `${n} deck${n === 1 ? "" : "s"}`;
  if (store.kind === "browser") {
    if (!$("#foot button")) { $("#foot").innerHTML = `<span class="stats"></span><button class="btn">Export all</button>`; $("#foot button").onclick = () => save(exportZip(store, groups.flatMap((g) => g.decks))); }
    $("#foot .stats").textContent = `${count}, only in this browser`; $("#foot button").disabled = !n;
    backup();
  } else $("#foot").innerHTML = `${count} · ${doc.config ? `<code>${esc(tilde(doc.config))}</code>` : "folders from the command line"}`;
  if (document.body.classList.contains("picking")) render();
  return doc;
}
setView(view);
const first = await load();
if (current) show(current, false); else emptyState(first);
// The list follows the config and the folders: a new deck or folder shows up without a reload.
setInterval(load, 3000);
