// Loaded with `node --import` by `excalideck build/dev/new` so talk scripts can
// `import { Deck } from "excalideck"` without installing anything.
import { register } from "node:module";
register("./resolve-hook.mjs", import.meta.url);
