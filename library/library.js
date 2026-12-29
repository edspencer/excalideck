// The library page: every deck, as a card with a picture of its first slide. Click one to open it in the slide editor,
// /editor/?deck=<id>. Everything about one deck happens there; this page is for finding decks, making them, and
// starting a talk. An .excalidraw file can't be edited until it's converted, so its card presents it instead.
//
// Decks come through a store (src/store/): the folders in ~/.excalideck/config.json, or this browser. The pictures are in
// previews.js.
import { openStore } from "../src/store/index.js";
import { download, exportExcalidraw, exportZip, importFile } from "../src/store/transfer.js";
import { forget, preview } from "./previews.js";

const store = await openStore();
const inBrowser = store.kind === "browser";

const $ = (s) => document.querySelector(s);
const list = $("#list"), find = $("#find");
let groups = [];

const playerUrl = (id) => `/player/?deck=${encodeURIComponent(id)}&watch`;
const editorUrl = (id) => `/editor/?deck=${encodeURIComponent(id)}`;
const HOME = /^\/(Users|home)\/[^/]+(?=\/|$)/;
const tilde = (p) => (p ? p.replace(HOME, "~") : p);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const deckOf = (id) => groups.flatMap((g) => g.decks).find((d) => d.id === id);

/** Says something for a few seconds, or until something else is said. */
let noteT;
function say(text, long = false) {
  $("#note").textContent = text; $("#note").hidden = false;
  clearTimeout(noteT); noteT = setTimeout(() => ($("#note").hidden = true), long ? 9000 : 3500);
}

// ── what can be done with a deck ──────────────────────────────────────────────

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
  if (name && name !== d.name) await change(() => store.rename(d.id, name));
}
async function remove(d) {
  const kept = !d.exported ? "It has never been exported, so there's no other copy." : d.unexported ? `Your last export, ${ago(d.exported)}, is missing ${changes(d.unexported)}.` : `You exported it ${ago(d.exported)}.`;
  if (!(await ask({ title: `Delete “${d.name}”?`, text: `It's only in this browser, and deleting it can't be undone. ${kept}`, ok: "Delete", danger: true }))) return;
  await change(() => store.remove(d.id));
}
/** The folders a new deck can go in. None in the browser's store, which has no folders. */
const folders = () => groups.filter((g) => g.kind === "folder" && !g.missing);
const canCreate = () => !!store.can.create && (inBrowser || folders().length > 0);
async function create() {
  const all = folders();
  const name = await ask({ title: "New deck", input: "My deck", ok: "Create", text: all.length === 1 ? `In ${tilde(all[0].path)}` : "",
    ...(all.length > 1 ? { choices: all.map((g) => ({ value: g.name, label: `In ${g.name}: ${tilde(g.path)}` })) } : {}) });
  const folder = all.length > 1 ? $("#ask select").value : all[0]?.name;
  const id = name && (await change(() => store.create({ name, folder })));
  if (id) location.href = editorUrl(id);
}
async function example() {
  try {
    const [id] = await importFile(store, new File([await (await fetch("/examples/snapline/snapline.excalidraw")).blob()], "Example.excalidraw"));
    location.href = editorUrl(id);
  } catch (err) { say(`Couldn't open the example: ${err.message}`, true); }
}
const changes = (n) => `${n} change${n === 1 ? "" : "s"}`;
function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000), of = (n, w) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
  return m < 1 ? "just now" : m < 60 ? of(m, "minute") : m < 1440 ? of(Math.floor(m / 60), "hour") : of(Math.floor(m / 1440), "day");
}
/** For a deck that's only in this browser: when it was last exported. */
const backup = (d) => (!d.exported ? "Not exported yet" : d.unexported ? `Exported ${ago(d.exported)}, ${changes(d.unexported)} since` : `Exported ${ago(d.exported)}`);

async function save(exporting) {
  try {
    const name = await download(exporting);
    await load();
    say(`Exported ${name}`);
  } catch (err) { say(`Couldn't export it: ${err.message}`, true); }
}
/** Show the menu for deck `d` under its button `b`, or, with neither, shut it. */
let menuFor = null;
function menu(d, b) {
  const m = $("#menu");
  menuFor?.setAttribute("aria-expanded", "false");
  menuFor = d ? b : null;
  m.hidden = !d;
  if (!d) return;
  b.setAttribute("aria-expanded", "true");
  m.replaceChildren(...actions(d).map(([label, about, run]) => {
    const x = document.createElement("button"), s = document.createElement("small");
    x.setAttribute("role", "menuitem"); s.textContent = about; x.append(label, ...(about ? [s] : []));
    x.onclick = () => { menu(); run(); };
    return x;
  }));
  const r = b.getBoundingClientRect(), up = r.bottom + 6 + m.offsetHeight > innerHeight;
  Object.assign(m.style, { top: `${up ? Math.max(8, r.top - 6 - m.offsetHeight) : r.bottom + 6}px`, right: `${Math.max(8, innerWidth - r.right)}px` });
  m.firstChild.focus();
}
addEventListener("click", (e) => { if (!$("#menu").contains(e.target)) menu(); });
addEventListener("scroll", () => menu(), true);
$("#menu").addEventListener("keydown", (e) => {
  const all = [...$("#menu").children], i = all.indexOf(document.activeElement);
  if (e.key === "Escape") { const b = menuFor; menu(); b?.focus(); }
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
  if (wrong.length) say(wrong.join(" · "), true); else if (got.length) say(got.length === 1 ? `Imported ${deckOf(got[0])?.name}` : `Imported ${got.length} decks`);
}
if (store.can.import) {
  $("#import").hidden = false;
  $("#import").onclick = () => $("#file").click();
  $("#file").onchange = async (e) => { const files = [...e.target.files]; e.target.value = ""; await bringIn(files); };
  const on = (type, fn) => addEventListener(type, (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); fn(e); } });
  on("dragover", () => document.body.classList.add("dropping"));
  on("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
  on("drop", (e) => { document.body.classList.remove("dropping"); bringIn([...e.dataTransfer.files]); });
}

// ── presenting ────────────────────────────────────────────────────────────────

/** Present a deck over this page. Its address is the player's while it's up, so a reload carries on; Esc or Back ends it. */
function present(id) {
  const el = document.createElement("div"), frame = document.createElement("iframe"), hint = document.createElement("p");
  el.id = "presenting"; frame.title = "Presenting"; frame.allow = "fullscreen"; frame.src = playerUrl(id);
  hint.innerHTML = "Presenting. <b>Esc</b> goes back to your decks.";
  const back = document.activeElement;
  let over = false;
  const esc = (e) => { if (e.key === "Escape" && !over) { over = true; e.stopImmediatePropagation(); history.back(); } };
  frame.onload = () => { frame.contentWindow.addEventListener("keydown", esc, true); frame.focus(); frame.contentWindow.focus(); }; // the player needs the keys
  addEventListener("keydown", esc, true);
  addEventListener("popstate", () => { removeEventListener("keydown", esc, true); el.remove(); back?.focus?.(); load(); }, { once: true });
  history.pushState(null, "", playerUrl(id));
  el.append(frame, hint); document.body.append(el);
  setTimeout(() => hint.classList.add("gone"), 2600);
}

// ── the cards ─────────────────────────────────────────────────────────────────

const previews = new Map(); // deck id → { changed, url, slides } once there's one; { changed } while it's being made, or if it can't be
const PLAY = `<svg viewBox="0 0 12 12" width="10" aria-hidden="true"><path d="M2.5 1.2 L10.5 6 L2.5 10.8Z" fill="currentColor"/></svg>`;

function about(d) {
  if (d.missing) return "Missing";
  const n = previews.get(d.id)?.slides;
  return [d.dir && `${d.dir}/`, !d.folder && "Single file", n !== undefined && `${n} slide${n === 1 ? "" : "s"}`, d.changed && `edited ${ago(d.changed)}`].filter(Boolean).join(" · ");
}
function card(d) {
  const id = esc(d.id), name = esc(d.name), url = previews.get(d.id)?.url;
  if (d.missing) return `<article class="card gone" data-id="${id}" title="${esc(d.path)}"><div class="pic"></div><div class="cap"><div><b>${name}</b><small>Missing: ${esc(tilde(d.path))}</small></div></div></article>`;
  return `<article class="card" data-id="${id}"><div class="pic">${url ? `<img src="${esc(url)}" alt="">` : ""}<button class="btn primary present" aria-label="Present ${name}">${PLAY} Present</button></div>
    <div class="cap"><div><a class="go" href="${esc(d.folder ? editorUrl(d.id) : playerUrl(d.id))}" title="${d.folder ? "Edit" : "Present"} ${esc(d.path ? tilde(d.path) : d.name)}">${name}</a>
      <small class="about">${esc(about(d))}</small>${inBrowser ? `<small class="backup${d.unexported >= 100 ? " due" : ""}">${esc(backup(d))}</small>` : ""}</div>
      ${d.folder ? "" : `<a class="btn convert" href="${esc(editorUrl(d.id))}">Convert to edit</a>`}
      <button class="btn more" aria-label="More for ${name}" aria-haspopup="menu" aria-expanded="false">⋯</button></div></article>`;
}

let drawn = "";
function render() {
  const q = find.value.trim().toLowerCase(), hit = (d) => !q || `${d.id} ${d.name}`.toLowerCase().includes(q);
  const plain = groups.length === 1 && groups[0].kind !== "folder"; // nothing to tell apart
  const html = groups.map((g) => {
    const decks = g.decks.filter(hit).sort((a, b) => (b.changed ?? 0) - (a.changed ?? 0) || a.name.localeCompare(b.name));
    if (q && !decks.length) return "";
    const where = g.missing ? `missing: ${tilde(g.path)}` : g.kind === "folder" ? tilde(g.path) : "listed on their own";
    return `<section>${plain ? "" : `<h2>${esc(g.name)} <small>${esc(where)}</small></h2>`}${decks.length ? `<div class="grid">${decks.map(card).join("")}</div>` : g.missing ? "" : `<p class="none">No decks here yet.</p>`}</section>`;
  }).join("") || (q ? `<p class="none">Nothing matches.</p>` : "");
  if (html === drawn) return;
  // drawn again only when something's different, and with the focus back where it was
  const at = document.activeElement?.closest?.(".card")?.dataset.id, what = at && [...document.activeElement.classList].find((c) => ["go", "convert", "more", "present"].includes(c));
  drawn = html; list.innerHTML = html;
  if (what) [...list.querySelectorAll(".card")].find((c) => c.dataset.id === at)?.querySelector(`.${what}`)?.focus();
  look.disconnect(); for (const c of list.querySelectorAll(".card:not(.gone)")) look.observe(c);
}
/** Previews are made for the cards that are on the screen, or nearly. */
const look = new IntersectionObserver((seen) => {
  for (const { isIntersecting, target } of seen) {
    const d = isIntersecting && deckOf(target.dataset.id), had = d && previews.get(d.id);
    if (!d || (had && had.changed === d.changed)) continue;
    previews.set(d.id, { ...had, changed: d.changed }); // the old picture stays until the new one's there
    preview(store, d).then((p) => { if (p && previews.get(d.id)?.changed === d.changed) { previews.set(d.id, p); render(); } });
  }
}, { rootMargin: "300px" });

list.addEventListener("click", (e) => {
  const d = deckOf(e.target.closest(".card")?.dataset.id);
  if (!d) return;
  if (e.target.closest(".more")) { e.stopPropagation(); const b = e.target.closest(".more"); menu(menuFor === b ? null : d, b); return; }
  if (e.target.closest(".present")) { present(d.id); return; }
  if (e.target.closest(".go") && !d.folder && !(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); present(d.id); } // cmd-click still opens a tab
});
find.addEventListener("input", render);
find.addEventListener("keydown", (e) => {
  if (e.key === "Enter") list.querySelector(".go")?.click();
  if (e.key === "Escape") { find.value = ""; render(); find.blur(); }
});
addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, dialog") || $("#presenting")) return;
  e.preventDefault(); find.focus(); find.select();
});

function emptyState(doc) {
  const el = $("#empty"), n = groups.reduce((s, g) => s + g.decks.length, 0);
  el.hidden = n > 0 || (!!doc.error && !!groups.length);
  const html = el.hidden ? "" : doc.error ? `<h1>Couldn't read the library</h1><p>${esc(doc.error)}</p>`
    : inBrowser ? `<h1>Slide decks where the diagram moves</h1>
      <p>Draw slides in Excalidraw. Shapes that are on two slides move from one to the other when you present.</p>
      <p class="acts"><button class="btn primary" data-do="new">New deck</button><button class="btn" data-do="import">Import a deck</button><button class="btn" data-do="example">Open the example</button></p>
      <p class="fine">Decks are kept in this browser and sent nowhere. Clearing the browser's data deletes them, and Safari may
      delete them if you don't come back for a week. Export a copy of anything you'd miss.</p>`
    : canCreate() ? `<h1>No decks yet</h1><p>Make one here, or put one in a folder below.</p><p class="acts"><button class="btn primary" data-do="new">New deck</button></p>`
    : `<h1>No decks yet</h1>
      <p>The library lists the folders and decks in <code>${esc(doc.config ?? "~/.excalideck/config.json")}</code>.</p>
      <pre>excalideck add ~/code/diagrams          # every deck under it
excalideck add "~/talks/Intro.excalidraw"  # one deck</pre>`;
  if (el.dataset.html === html) return;
  el.dataset.html = html; el.innerHTML = html;
  for (const [what, run] of Object.entries({ new: create, import: () => $("#file").click(), example })) el.querySelector(`[data-do=${what}]`)?.addEventListener("click", run);
}

// ── load ──────────────────────────────────────────────────────────────────────

async function load() {
  let doc;
  try { doc = await store.list(); } catch (err) { doc = { groups, config: null, error: err.message }; }
  if (!doc.groups) doc.groups = groups;
  $("#warn").hidden = !doc.error || !groups.length;
  $("#warn").textContent = doc.error ? `Couldn't read the library: ${doc.error}` : "";
  groups = doc.groups;
  $("#new").hidden = !canCreate();
  const n = groups.reduce((s, g) => s + g.decks.length, 0), count = `${n} deck${n === 1 ? "" : "s"}`;
  if (inBrowser) {
    if (!$("#foot button")) { $("#foot").innerHTML = `<span></span><button class="btn">Export all</button>`; $("#foot button").onclick = () => save(exportZip(store, groups.flatMap((g) => g.decks))); }
    $("#foot").hidden = !n;
    $("#foot span").textContent = `${count}, only in this browser. Export a copy of anything you'd miss.`;
  } else $("#foot").innerHTML = `${count} · ${doc.config ? `<code>${esc(tilde(doc.config))}</code>` : "folders from the command line"}`;
  emptyState(doc);
  render();
  return doc;
}
const first = await load();
if (!first.error) forget(new Set(groups.flatMap((g) => g.decks.map((d) => d.id))));
// /library/?deck=<id> was a deck's address here once: it's the editor's now, or, for a file, the player's
const asked = new URLSearchParams(location.search).get("deck");
if (asked) {
  const d = deckOf(asked);
  if (d && !d.missing) location.replace(d.folder ? editorUrl(asked) : playerUrl(asked));
  else { history.replaceState(null, "", location.pathname); say("That deck isn't in the library", true); }
}
// The list follows the config and the folders: a new deck or folder shows up without a reload.
setInterval(() => { if (!document.hidden && !$("#presenting") && $("#menu").hidden) load(); }, 3000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
