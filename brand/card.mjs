// The social card, as an excalideck slide: `node brand/card.mjs <out.excalidraw> <width> <height>`.
// brand/generate.mjs builds it at 1200×630 (og-image.png) and 1280×640 (social-preview.png) and renders it.
// The diagram is the drill-down, the move excalideck is known for, caught half way: a Shop box that has opened up.
import { Deck } from "../lib/excalideck.mjs";

const [file, W = "1200", H = "630"] = process.argv.slice(2);
const w = Number(W), h = Number(H);
const deck = new Deck({ width: w, height: h, seed: 7 });
const f = deck.frame("excalideck");

const left = 72;
f.text("excalideck", { x: left, y: 150, size: 96, color: "#1e1e1e" });
f.text("Excalidraw slide decks where\nthe diagram morphs from\none slide to the next", { x: left, y: 290, size: 36, color: "#495057" });
f.text("npx excalideck", { x: left, y: h - 112, size: 30, color: "#1971c2" });
f.text("excalideck.edspencer.net", { x: left, y: h - 68, size: 24, color: "#868e96" });

// The diagram, on the right.
const dx = w - 560;
const user = f.box("Customer", { x: dx, y: 380, w: 150, h: 90, shape: "ellipse", color: "orange", size: 22 });
const web = f.box("Storefront", { x: dx + 250, y: 190, w: 180, color: "blue", size: 22 });
const api = f.box("Orders", { x: dx + 250, y: 330, w: 180, color: "green", size: 22 });
const db = f.box("Orders DB", { x: dx + 250, y: 470, w: 180, shape: "ellipse", color: "violet", size: 22 });
f.region("Shop", { around: [web, api, db], pad: 40, top: 56, color: "blue", size: 26 });
f.arrow(user, web);
f.arrow(web, api);
f.arrow(api, db);

deck.save(file);
