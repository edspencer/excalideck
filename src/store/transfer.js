// Decks in and out of a store, as files. A .zip of the deck folder is the whole deck: unzip it and it's a folder that
// `excalideck` and the editor open. An .excalidraw file is for opening in Excalidraw.
import { printDeck } from "../deck/deck.js";
import { convert } from "../deck/convert.js";
import { setPrecision } from "../deck/format.js";
import { imageType, isDeckText, MAX_IMAGE } from "./rules.js";
import { unzip, zip } from "./zip.js";

/** A deck's name as a file name, on any system. */
export const fileName = (name) => name.replace(/\.(deck|excalidraw)$/i, "").replace(/[\u0000-\u001f<>:"/\\|?*]+/g, "-").replace(/^[\s.-]+|[\s.-]+$/g, "").slice(0, 80) || "deck";

/** Save what an export resolves to as a download, and note that it was. Resolves to the file's name. */
export async function download(exporting) {
  const { name, blob, done } = await exporting, a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  await done?.();
  return name;
}

/** Everything in a deck folder, under `top`/, and what was read. */
async function folder(store, id, top) {
  const doc = await store.read(id);
  if (doc.convert) throw new Error("it isn't a deck folder yet: open it in the editor to convert it");
  const files = Object.entries(doc.files).map(([p, f]) => ({ path: `${top}/${p}`, bytes: f.text }));
  for (const n of Object.keys(doc.images)) files.push({ path: `${top}/images/${n}`, bytes: new Uint8Array(await (await store.image(id, n)).arrayBuffer()) });
  return { doc, files };
}

/** Decks as one zip, a folder each. `decks`: [{ id, name }]. Resolves to { name, blob }. */
export async function exportZip(store, decks) {
  const taken = new Set(), files = [], read = [];
  for (const d of decks) {
    let top = fileName(d.name);
    for (let n = 2, base = top; taken.has(top.toLowerCase()); n++) top = `${base}-${n}`;
    taken.add(top.toLowerCase());
    const f = await folder(store, d.id, `${top}.deck`);
    files.push(...f.files); read.push([d.id, f.doc.at]);
  }
  const blob = await zip(files);
  return { name: decks.length === 1 ? `${fileName(decks[0].name)}.deck.zip` : `excalideck-${new Date().toISOString().slice(0, 10)}.zip`, blob,
    done: async () => { for (const [id, at] of read) await store.exported?.(id, at); } };
}

export async function exportExcalidraw(store, { id, name }) {
  return { name: `${fileName(name)}.excalidraw`, blob: new Blob([await store.scene(id)], { type: "application/json" }) };
}

const PART = /^(?:(.*)\/)?(deck\.exd|styles\.exd|seeds\.exd|slides\/[^/]+\.exd|images\/[^/]+)$/;
/** The decks in a zip, [{ name, files, images }]: each folder with a deck.exd is one. */
async function fromZip(file) {
  const all = await unzip(file, { want: (p) => PART.test(p) && !p.split("/").some((x) => x.startsWith(".") || x === "__MACOSX") });
  const decks = new Map(), text = new TextDecoder("utf-8", { fatal: true });
  for (const { path } of all) { const m = PART.exec(path); if (m[2] === "deck.exd") decks.set(m[1] ?? "", { files: {}, images: {} }); }
  if (!decks.size) throw new Error("there's no deck in it (a deck has a deck.exd)");
  for (const { path, bytes } of all) {
    const m = PART.exec(path), d = decks.get(m[1] ?? "");
    if (!d) continue;
    if (isDeckText(m[2])) {
      try { d.files[m[2]] = text.decode(bytes); } catch { throw new Error(`${path} isn't text`); }
    } else {
      const n = m[2].slice("images/".length), type = imageType(n);
      if (!type) continue;
      if (bytes.length > MAX_IMAGE) throw new Error(`${path} is over 20 MB`);
      d.images[n] = new Blob([bytes], { type });
    }
  }
  return [...decks].map(([dir, d]) => ({ name: (dir.split("/").pop() || file.name.replace(/\.zip$/i, "")).replace(/\.deck$/i, ""), ...d }));
}

function fromDataURL(url) {
  const m = /^data:([^;,]*)[^,]*?(;base64)?,(.*)$/s.exec(url ?? "");
  if (!m) throw new Error("a picture in it isn't in the file");
  const s = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  return new Blob([m[2] ? Uint8Array.from(s, (c) => c.charCodeAt(0)) : s], { type: m[1] });
}
async function fromExcalidraw(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error("it isn't an .excalidraw file"); }
  if (!Array.isArray(data?.elements)) throw new Error("it isn't an .excalidraw file");
  if (!data.elements.some((e) => e.type === "frame" && !e.isDeleted)) throw new Error("it has no frames, and each frame is a slide");
  let deck, files;
  setPrecision(15); // keep every number exactly, so the deck looks the same
  try { ({ deck } = convert(data)); files = printDeck(deck); } finally { setPrecision(2); }
  const images = {};
  for (const [n, im] of deck.images) {
    if (!imageType(n)) throw new Error(`it has a kind of picture a deck can't keep (${im.mimeType})`);
    images[n] = fromDataURL(im.dataURL);
  }
  return [{ name: file.name.replace(/\.excalidraw$/i, ""), files, images }];
}

/** Add the decks in a .zip or .excalidraw file to a store. Resolves to their ids. Throws, saying why, and adds none. */
export async function importFile(store, file) {
  try {
    const decks = /\.zip$/i.test(file.name) || file.type === "application/zip" ? await fromZip(file)
      : /\.(excalidraw|json)$/i.test(file.name) ? await fromExcalidraw(file) : null;
    if (!decks) throw new Error("import a .zip that Excalideck exported, or an .excalidraw file");
    const ids = [];
    try { for (const d of decks) ids.push(await store.create(d)); }
    catch (e) { for (const id of ids) await store.remove(id); throw e; }
    return ids;
  } catch (e) { throw new Error(`Couldn't import ${file.name}: ${e.message}`); }
}
