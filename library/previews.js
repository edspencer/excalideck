// What a deck looks like on the library page: a picture of its first slide, and how many slides it has. The picture is
// drawn by the real player, in a hidden iframe, one deck at a time. Both are kept in this browser until the deck changes,
// so a big deck is read once and not on every visit.
import { parseDeck } from "../src/deck/deck.js";
import { outline } from "../src/deck/outline.js";

const V = 1; // goes up when a preview would come out differently
const got = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let opening = null;
/** The kept previews. Without IndexedDB (some private windows) there are none, and each visit draws them again. */
async function kept(mode, fn) {
  try {
    opening ??= (() => { const r = indexedDB.open("excalideck.previews", 1); r.onupgradeneeded = () => r.result.createObjectStore("previews", { keyPath: "id" }); return got(r); })();
    return await fn((await opening).transaction("previews", mode).objectStore("previews"));
  } catch { return undefined; }
}
/** Forget the previews of decks that aren't there any more. */
export const forget = (ids) => kept("readwrite", async (t) => { for (const id of await got(t.getAllKeys())) if (!ids.has(id)) t.delete(id); });

/** A deck folder's slides as the editor counts them: a slide built up in steps is one, and the agenda's own aren't counted. */
export function countSlides(files) {
  return outline(parseDeck(Object.fromEntries(Object.entries(files).map(([p, f]) => [p, f.text]))), null).filter((r) => r.kind === "slide").length;
}

let frame = null, chain = Promise.resolve();
async function draw(d) {
  if (!frame) { frame = document.createElement("iframe"); frame.id = "drawing"; frame.setAttribute("aria-hidden", "true"); frame.tabIndex = -1; }
  const loaded = new Promise((ok) => { frame.onload = ok; });
  frame.src = `/player/?static&deck=${encodeURIComponent(d.id)}`;
  if (!frame.isConnected) document.body.append(frame);
  await loaded;
  const w = frame.contentWindow;
  for (let t = 0; t < 200 && !w.__deck; t++) await wait(25);
  const shown = await w.__deck.ready;
  if (!shown) return null;
  await wait(200); // let its pictures decode
  return { url: w.__deck.thumb(0, 480), shown };
}
/** A deck's preview, { url, slides }, or null if it can't be drawn. `d` is from the store's list(). */
export function preview(store, d) {
  return (chain = chain.then(async () => {
    const had = await kept("readonly", (t) => got(t.get(d.id)));
    if (had && had.v === V && had.changed === d.changed && d.changed) return had;
    const [drawn, slides] = await Promise.all([draw(d), d.folder ? store.read(d.id).then((x) => countSlides(x.files)) : null]);
    if (!drawn) return null;
    const p = { id: d.id, v: V, changed: d.changed, url: drawn.url, slides: slides ?? drawn.shown };
    await kept("readwrite", (t) => got(t.put(p)));
    return p;
  }).catch((e) => { console.warn(`${d.id}: no preview:`, e); return null; }));
}
