// Where the decks are kept. The library, the editor and the player reach decks only through a store, so the same three
// pages work on whatever is behind it. Every store has:
//
//   list()                  { groups: [{ name, path, kind, missing, decks: [{ id, name, dir, path, folder, changed, … }] }], config }
//                           `folder`: it's a deck folder, not an .excalidraw file. `changed`: when it last did, in ms
//   read(id)                { name, key, files: { path: { text, hash } }, images: { name: version } }, or { convert }
//                           for a deck the editor has to convert first. `key` is the deck's own, whatever its id: what a
//                           page keeps in this browser about a deck is filed by it. Throws if there's no such deck
//   scene(id)               the deck as .excalidraw text, for the player
//   write(id, writes)       writes: { path: { base: hash | null, text: string | null } } (null: a new file; delete it).
//                           All of it or none of it, and only if every file is still at its `base`.
//                           { ok: true, files: { path: hash } }, { ok: false, stale: [paths] } or { ok: false, error }.
//                           Throws only if the store can't be reached
//   image(id, name)         a Blob. Throws if there isn't one
//   addImage(id, name, blob)  never over a different image of the same name. Throws, saying why
//
// These it may lack. A page checks for the method, or `can`, and does without:
//
//   watch(id, { changed, online, offline })
//                           calls changed({ files: { path: hash }, images }) when the deck changes, from anyone (this
//                           page too), and once on connecting. Returns a function that stops it. Without it, a change
//                           from elsewhere is found out about when a write comes back stale
//   convert(id)             make a deck folder of an .excalidraw deck. Resolves to the new deck's id
//   create({ name, folder, files, images })
//                           a new deck. Resolves to its id. It has one empty slide, or, if the store `can` import, what
//                           it's given as { path: text } and { name: Blob }; throws if that doesn't read as a deck. A
//                           store of folders makes it in `folder`, the name of a list() group of kind "folder", and
//                           throws if there's something by that name already
//   rename(id, name), remove(id)
//   exported(id, at)        a full copy of the deck was exported, as it was at `at` (which read() gives). list() then
//                           gives each deck's `exported`, when that was, and `unexported`, how many changes since
//
// test/store.test.mjs runs the same checks against each store.
import { ServerStore } from "./server.js";

/**
 * This page's store: the local server's decks, or, on a page that says
 * `<meta name="excalideck-store" content="browser">`, the ones kept in this browser.
 */
export async function openStore() {
  const kind = globalThis.document?.querySelector('meta[name="excalideck-store"]')?.content;
  if (kind === "browser") return new (await import("./browser.js")).BrowserStore();
  return new ServerStore();
}
