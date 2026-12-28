// Reading and writing a deck folder on disk (Node only). The rest of src/deck/ is pure.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { parseDeck, printDeck } from "./deck.js";

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };
export const isDeckDir = (p) => { try { return statSync(p).isDirectory() && existsSync(join(p, "deck.exd")); } catch { return false; } };

/** The deck's text files as { path: text }. */
export function readDeckFiles(dir) {
  const files = {};
  for (const f of ["deck.exd", "styles.exd", "seeds.exd"]) if (existsSync(join(dir, f))) files[f] = readFileSync(join(dir, f), "utf8");
  const sd = join(dir, "slides");
  if (existsSync(sd)) for (const f of readdirSync(sd).sort()) if (f.endsWith(".exd")) files[`slides/${f}`] = readFileSync(join(sd, f), "utf8");
  return files;
}

/** Read a deck folder into a deck model, images included (as data: URLs). */
export function readDeck(dir) {
  const deck = parseDeck(readDeckFiles(dir));
  const idir = join(dir, "images");
  if (existsSync(idir)) for (const f of readdirSync(idir).sort()) {
    const mimeType = MIME[extname(f).toLowerCase()];
    if (mimeType) deck.images.set(f, { mimeType, dataURL: `data:${mimeType};base64,${readFileSync(join(idir, f)).toString("base64")}` });
  }
  return deck;
}

/** Write a deck model as a folder. Slide files that no longer exist are removed; images are written as files. */
export function writeDeck(dir, deck, notes) {
  const files = printDeck(deck, notes);
  mkdirSync(join(dir, "slides"), { recursive: true });
  for (const f of readdirSync(join(dir, "slides"))) if (f.endsWith(".exd") && !files[`slides/${f}`]) rmSync(join(dir, "slides", f));
  for (const f of ["styles.exd", "seeds.exd"]) if (!files[f] && existsSync(join(dir, f))) rmSync(join(dir, f));
  for (const [p, text] of Object.entries(files)) writeFileSync(join(dir, p), text);
  if (deck.images.size) {
    mkdirSync(join(dir, "images"), { recursive: true });
    for (const [name, img] of deck.images) writeFileSync(join(dir, "images", name), Buffer.from(img.dataURL.slice(img.dataURL.indexOf(",") + 1), "base64"));
  }
  return files;
}
