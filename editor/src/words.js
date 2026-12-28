// What the saving code reports, in words a person uses: a shape by its label, a property by what it looks like.
const KEY = {
  x: "position", y: "position", w: "size", h: "size", text: "text", fill: "background", stroke: "line colour", color: "text colour",
  fs: "text size", font: "font", align: "text alignment", valign: "text alignment", lh: "line spacing", lop: "text opacity",
  sw: "line width", line: "line style", rough: "sloppiness", op: "opacity", round: "corners", angle: "rotation",
  fillStyle: "fill pattern", pts: "shape", p0: "shape", from: "start", to: "end", start: "arrowhead", end: "arrowhead",
  file: "image", key: "matching name", order: "arrival order", delay: "arrival time", grid: "grid", gridColor: "grid colour",
  sat: "colour saturation", link: "link", g: "grouping", extras: "other settings", lextras: "other label settings", style: "style",
};
const NOUN = { rect: "box", rectangle: "box", oval: "oval", ellipse: "oval", diamond: "diamond", text: "text", arrow: "arrow", line: "line", draw: "drawing", freedraw: "drawing", image: "image", embed: "embed", embeddable: "embed" };
const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const uniq = (xs) => [...new Set(xs)];

/** "the “Web” box", from the shapes on the canvas (Excalidraw elements) or the format id. */
export function nameOf(id, elements = []) {
  const e = elements.find((x) => x.id === id && !x.isDeleted);
  const label = e?.type === "text" ? e.text : elements.find((x) => x.containerId === id && !x.isDeleted)?.text;
  const noun = NOUN[e?.type] ?? "shape";
  const words = label?.replace(/\s+/g, " ").trim();
  if (words) return `the “${words.length > 40 ? words.slice(0, 38) + "…" : words}” ${noun === "text" ? "text" : noun}`;
  return e ? `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}` : `a shape (${id})`;
}

/** One line from a save report, in plain words. */
export function explain(c, elements) {
  let m;
  if ((m = /^(.+?): (.+) changed both on disk and here$/.exec(c))) {
    const what = uniq(m[2].split(/,\s*/).map((k) => KEY[k] ?? k));
    return `${cap(nameOf(m[1], elements))}: its ${list(what)} changed both in the files and here`;
  }
  if ((m = /^(.+?): deleted on disk, changed here$/.exec(c))) return `${cap(nameOf(m[1], elements))} was deleted in the files, and changed here`;
  if ((m = /^(.+?): deleted here, changed on disk$/.exec(c))) return `${cap(nameOf(m[1], elements))} was deleted here, and changed in the files`;
  if ((m = /^(.+?): changed kind \((\w+) → (\w+)\)/.exec(c))) return `${cap(nameOf(m[1], elements))} became a ${NOUN[m[3]] ?? m[3]}, which can't be saved as a change: delete it and draw a new one`;
  if ((m = /^(.+?): can't delete it here$/.exec(c))) return `${cap(nameOf(m[1], elements))} can't be deleted on this step`;
  if ((m = /^would not keep (.+)$/.exec(c))) return `saving it would lose part of what you did (${detail(m[1], elements)})`;
  if ((m = /^the rest of the deck would break: (.+)$/.exec(c))) return `it would break another slide: ${m[1]}`;
  if ((m = /^the slide would break: (.+)$/.exec(c))) return `the slide wouldn't open afterwards: ${m[1]}`;
  return c;
}
function detail(x, elements) {
  let m;
  if ((m = /^order at \d+: (\S+) vs (\S+)/.exec(x))) return `which of ${nameOf(m[1], elements)} and ${nameOf(m[2], elements)} is in front`;
  if ((m = /^missing (\S+)/.exec(x))) return `${nameOf(m[1], elements)} would be missing`;
  if ((m = /^(\S+?)\.(\w+)\b/.exec(x)) && KEY[m[2]]) return `the ${KEY[m[2]]} of ${nameOf(m[1], elements)}`;
  return x;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** A whole report: the first few, in plain words, and how many more. */
export function explainAll(conflicts, elements, max = 3) {
  const lines = uniq(conflicts.map((c) => explain(c, elements)));
  return lines.length > max ? `${lines.slice(0, max).join("; ")}; and ${lines.length - max} more` : lines.join("; ");
}
