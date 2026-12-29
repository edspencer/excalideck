// What every store (index.js) agrees on, whatever it keeps decks in: which files a deck has, and which images it takes.
// No Node and no browser here, so the server and the browser share it.

const TEXT = /^(deck|styles|seeds)\.exd$|^slides\/[^/\\]+\.exd$/;
/** Is `path` one of a deck's text files (and nothing else: no `..`, no other folder)? */
export const isDeckText = (path) => TEXT.test(path) && !path.split("/").some((p) => p.startsWith("."));

/** The first line of a new or converted deck.exd: how someone with only the folder, an agent above all, finds the guide. */
export const GUIDE_LINE = "# Editing these files, by hand or with an agent? Run `excalideck guide` first (or `npx excalideck guide`).";

/** What a new deck has in it: one empty slide. */
export const STARTER = {
  "deck.exd": GUIDE_LINE + "\nexcalideck 1\nsize 1600x900\nbackground #ffffff\n\nfirst-slide\n",
  "slides/first-slide.exd": 'slide "First slide"\n',
};

/** A deck's name as a file name, on any system. */
export const fileName = (name) => name.replace(/\.(deck|excalidraw)$/i, "").replace(/[\u0000-\u001f<>:"/\\|?*]+/g, "-").replace(/^[\s.-]+|[\s.-]+$/g, "").slice(0, 80) || "deck";

const IMAGE = /^[^/\\]+\.(png|jpe?g|gif|webp|svg)$/i;
const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };
const extOf = (name) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
/** The type of an image in a deck's images/, by its name, or null if it isn't one. */
export const imageType = (name) => (IMAGE.test(name) && !name.startsWith(".") ? TYPES[extOf(name)] : null);

export const MAX_IMAGE = 20 * 1024 * 1024;
const UPLOAD = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}\.(png|jpe?g|gif|webp)$/i;
const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));
const LOOKS = {
  png: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x),
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: (b) => ascii(b, 0, 4) === "GIF8",
  webp: (b) => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP",
};
/**
 * Why an image can't be added to a deck, as { status, error }, or null if it can: only PNG, JPEG, GIF and WebP whose
 * bytes say so, up to 20 MB. `bytes` is a Uint8Array.
 */
export function refuseImage(name, bytes) {
  if (!UPLOAD.test(name)) return { status: 400, error: "an image name like card.png (PNG, JPEG, GIF or WebP)" };
  if (!bytes.length || bytes.length > MAX_IMAGE) return { status: 413, error: "an image up to 20 MB" };
  const ext = extOf(name).replace("jpeg", "jpg");
  return LOOKS[ext](bytes) ? null : { status: 400, error: `that isn't a ${ext.toUpperCase()} image` };
}
