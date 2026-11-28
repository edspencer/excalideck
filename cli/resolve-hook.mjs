const MAP = {
  excalideck: new URL("../lib/excalideck.mjs", import.meta.url).href,
  "excalideck/check": new URL("../src/check.js", import.meta.url).href,
  "excalideck/scene": new URL("../src/scene.js", import.meta.url).href,
};
export async function resolve(specifier, context, next) {
  if (MAP[specifier]) return { url: MAP[specifier], shortCircuit: true };
  return next(specifier, context);
}
