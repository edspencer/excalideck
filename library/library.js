// The library page: every deck in ~/.excalideck/config.json down the right, the chosen one playing in the player on
// the left. The URL is /library/?deck=<id>, so a deck in the library has a link of its own.
//
// The player is an iframe on /player/?file=/deck/<id>&watch, the same page `excalideck serve` shows, so presenting from
// here is presenting. Editing, when it comes, swaps that iframe for an editor on the same id; nothing else here changes.
const $ = (s) => document.querySelector(s);
const stage = $("#stage"), list = $("#list"), find = $("#find");
let groups = [], current = new URLSearchParams(location.search).get("deck");

const enc = (id) => id.split("/").map(encodeURIComponent).join("/");
const playerUrl = (id) => `/player/?file=${encodeURIComponent(`/deck/${enc(id)}`)}&watch`;
const HOME = /^\/(Users|home)\/[^/]+(?=\/|$)/;
const tilde = (p) => (p ? p.replace(HOME, "~") : p);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ── the sidebar ───────────────────────────────────────────────────────────────

const CLOSED = "excalideck.library.closed";
function setOpen(open) {
  document.body.classList.toggle("closed", !open);
  try { localStorage.setItem(CLOSED, open ? "" : "1"); } catch { /* private mode */ }
  focusPlayer();
}
try { if (localStorage.getItem(CLOSED)) document.body.classList.add("closed"); } catch { /* private mode */ }
$("#close").onclick = () => setOpen(false);
$("#open").onclick = () => setOpen(true);
$("#present").onclick = () => current && open(playerUrl(current), "_blank");

function render() {
  const q = find.value.trim().toLowerCase();
  const hit = (d) => !q || d.id.toLowerCase().includes(q);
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
    if (!rows && !g.missing) rows = `<div class="sub">no .excalidraw files here</div>`;
    const where = g.missing ? `missing: ${tilde(g.path)}` : g.kind === "decks" ? "listed on their own" : tilde(g.path);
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
  if (e.key === "Escape") { find.value = ""; render(); find.blur(); focusPlayer(); }
});

// ── the stage ─────────────────────────────────────────────────────────────────

let frame;
function show(id, push) {
  current = id;
  if (push) history.pushState(null, "", `?deck=${encodeURIComponent(id)}`);
  const deck = groups.flatMap((g) => g.decks).find((d) => d.id === id);
  document.title = deck ? `${deck.name} · excalideck` : "excalideck library";
  $("#present").disabled = !id;
  $("#empty").hidden = true;
  frame?.remove();
  frame = document.createElement("iframe");
  frame.title = deck?.name ?? id;
  frame.allow = "fullscreen";
  frame.src = playerUrl(id);
  frame.onload = focusPlayer;
  stage.append(frame);
  render();
}
function focusPlayer() { if (frame && document.activeElement !== find) frame.contentWindow?.focus(); }

function emptyState(doc) {
  const el = $("#empty");
  el.hidden = false;
  const none = !doc.groups.length;
  el.innerHTML = none ? `<div><h1>No decks yet</h1>
      <p>The library lists the folders and decks in <code>${esc(doc.config ?? "~/.excalideck/config.json")}</code>.</p>
      <pre>excalideck add ~/code/diagrams          # every .excalidraw under it
excalideck add "~/talks/Intro.excalidraw"  # one deck</pre></div>`
    : `<div><h1>Pick a deck</h1><p>Choose one on the right, or press <code>/</code> to find one.</p></div>`;
  if (none) setOpen(true);
}

addEventListener("popstate", () => {
  const id = new URLSearchParams(location.search).get("deck");
  if (id) show(id, false); else { current = null; frame?.remove(); frame = null; emptyState({ groups }); render(); }
});

// Keys: \ shows or hides the decks, / finds one. The player forwards the same two keys when it has focus.
function key(k) {
  if (k === "\\") { setOpen(document.body.classList.contains("closed")); return true; }
  if (k === "/") { setOpen(true); find.focus(); find.select(); return true; }
  return false;
}
addEventListener("keydown", (e) => { if (e.target !== find && !e.metaKey && !e.ctrlKey && key(e.key)) e.preventDefault(); });
addEventListener("message", (e) => { if (e.origin === location.origin && e.data?.excalideck === "key") key(e.data.key); });

// ── load ──────────────────────────────────────────────────────────────────────

async function load() {
  let doc;
  try {
    const r = await fetch("/api/decks", { cache: "no-store" });
    doc = await r.json();
    if (!r.ok) throw new Error(doc.error || r.status);
    $("#warn").textContent = "";
  } catch (err) {
    $("#warn").textContent = `Couldn't read the library: ${err.message}`;
    doc = { groups, config: null };
  }
  groups = doc.groups;
  const n = groups.reduce((s, g) => s + g.decks.length, 0);
  $("#foot").innerHTML = `${n} deck${n === 1 ? "" : "s"} · ${doc.config ? `<code>${esc(tilde(doc.config))}</code>` : "folders from the command line"}`;
  render();
  return doc;
}
const first = await load();
if (current) show(current, false); else emptyState(first);
// The list follows the config and the folders: a new deck or folder shows up without a reload.
setInterval(load, 3000);
