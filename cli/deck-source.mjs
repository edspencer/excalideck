// A deck is either an .excalidraw file or a deck folder (deck.exd, slides/, …). Everything that presents, checks
// or renders a deck reads it here, and gets the same thing either way: an .excalidraw scene, one frame per slide.
import { readFileSync } from "node:fs";
import { isDeckDir, readDeck } from "../src/deck/node.js";
import { toExcalidrawScene } from "../src/deck/compile.js";

export { isDeckDir };

/** The deck at `path` as .excalidraw JSON text. A folder is compiled afresh on every call, so live reload works. */
export function readDeckText(path) {
  if (isDeckDir(path)) return JSON.stringify(toExcalidrawScene(readDeck(path)));
  return readFileSync(path, "utf8");
}
/** The deck at `path` as an .excalidraw scene object. */
export const readDeckData = (path) => JSON.parse(readDeckText(path));
