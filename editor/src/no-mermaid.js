// Excalidraw's "Mermaid to Excalidraw" needs Mermaid, which is most of Excalidraw's weight (diagram types, layout,
// maths). Slides don't use it, so the editor leaves it out: the dialog says so instead of drawing.
export async function parseMermaidToExcalidraw() {
  throw new Error("Mermaid diagrams aren't part of the Excalideck editor. Draw it with the shape tools instead.");
}
