// Pictures put on the canvas (dropped, pasted, or with the image tool). Excalidraw keeps their bytes to itself under an
// id of its own; a deck keeps them in images/, under a name. Before a save, each new one is stored there and the canvas
// told its name.
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** The pictures on the canvas that the deck hasn't got, by id; `null` for one whose bytes Excalidraw is still reading. */
export function newPictures(elements, files, images) {
  const out = new Map();
  for (const e of elements) if (e.type === "image" && !e.isDeleted && !images.has(e.fileId)) out.set(e.fileId, files[e.fileId] ?? null);
  return out;
}

/** A picture as a file for images/: { name, blob }. A kind a deck doesn't take (SVG, say) is drawn as a PNG. */
export async function asImage({ id, dataURL }) {
  let blob = await (await fetch(dataURL)).blob();
  if (!EXT[blob.type]) blob = await toPNG(dataURL);
  return { name: `picture-${id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}.${EXT[blob.type]}`, blob };
}

async function toPNG(dataURL) {
  const im = new Image();
  im.src = dataURL;
  await im.decode();
  const w = im.naturalWidth || 800, h = im.naturalHeight || 600, k = Math.max(1, Math.min(4, 2000 / Math.max(w, h))); // drawn large: it can't be sharpened later
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("it can't be read"))), "image/png"));
}
