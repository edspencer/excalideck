// A deck is either an .excalidraw file or a deck folder (deck.exd, slides/, …). Everything that presents, checks
// or renders a deck reads it here, and gets the same thing either way: an .excalidraw scene, one frame per slide.
import { readFileSync } from "node:fs";
import { isDeckDir, readDeck } from "../src/deck/node.js";
import { compileDeck, parseRef, toExcalidrawScene } from "../src/deck/compile.js";

export { isDeckDir };

/** The deck at `path` as .excalidraw JSON text. A folder is compiled afresh on every call, so live reload works. */
export function readDeckText(path) {
  if (isDeckDir(path)) return JSON.stringify(toExcalidrawScene(readDeck(path)));
  return readFileSync(path, "utf8");
}
/** The deck at `path` as an .excalidraw scene object. */
export const readDeckData = (path) => JSON.parse(readDeckText(path));

/**
 * What check() needs: { data, about }. In a folder, `about` says which file and step each slide is from, or that it's an
 * agenda slide made from deck.exd. An agenda drawn by hand is in a file: its first whole view stands for it, and the
 * rest are the same drawing through the camera.
 */
export function readDeckToCheck(path) {
  if (!isDeckDir(path)) return { data: readDeckData(path) };
  const deck = readDeck(path), slides = compileDeck(deck), board = deck.board && slides.find((s) => s.generated && !s.raw && !s.view);
  const about = slides.map((s) => {
    if (s === board) return { key: s.key, file: `slides/${deck.board.slug}.exd`, step: 1 };
    if (s.generated) return { key: s.key, made: true };
    const [slug, step] = parseRef(s.key);
    return { key: s.key, file: `slides/${slug}.exd`, step };
  });
  return { data: JSON.parse(JSON.stringify(toExcalidrawScene(deck, { slides }))), about };
}
