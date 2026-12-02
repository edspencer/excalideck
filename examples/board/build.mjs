// The board demo: an opening agenda of five topic cards. They start grey, the camera visits each in turn, and
// each one turns to colour once it's been covered. Halfway through, a card zooms up to fill the screen and opens
// into that section's own slides, then the deck comes back to the board.
//
// Build:  excalideck build examples/board/build.mjs     (or: node examples/board/build.mjs)
// Show:   excalideck serve examples/board/board.excalidraw --open
import { Deck } from "../../lib/excalideck.mjs";
import { fileURLToPath } from "node:url";

const deck = new Deck();
const board = deck.board({
  title: "The Big Picture",
  subtitle: "Five ideas, and how they fit together",
  corner: "Your Name · Talk title, 2027",
  topics: [
    { title: "Where We\nAre Today", color: "blue" },
    { title: "What's\nDriving It", color: "orange" },
    { title: "The Hidden\nRisks", color: "red" },
    { title: "What Could\nChange", color: "green" },
    { title: "What To\nDo Next", color: "violet" },
  ],
});

board.overview();             // everything grey; the title rises in, then the cards
board.focus(0);               // the camera moves to card 1, which colours in
board.focus(1);
board.focus(2);
board.zoom(2);                // card 3 fills the screen…

// …and opens into its section. A few ordinary slides:
let f = deck.frame("The hidden risks", { transition: "fade", appear: "pop" });
f.title("The hidden risks");
const row = (dim) => {
  const a = f.box("Cheap Credit", { x: 120, y: 360, w: 320, h: 150, size: 30, color: "yellow", opacity: dim ? 30 : 100 });
  const b = f.box("Leverage", { x: 600, y: 360, w: 320, h: 150, size: 30, color: "orange", opacity: dim ? 30 : 100 });
  const c = f.box("Forced Selling", { x: 1080, y: 360, w: 360, h: 150, size: 30, color: "red" });
  f.arrow(a, b, { label: "builds", labelSize: 24, opacity: dim ? 30 : 100 }); f.arrow(b, c, { label: "turns into", labelSize: 24, opacity: dim ? 30 : 100 });
  return c;
};
row(false);

f = deck.frame("Where it breaks", { appear: "pop" });
f.title("Where it breaks");
const c = row(true);
const d = f.box("Falling Prices", { x: 1080, y: 640, w: 360, h: 140, size: 30, color: "red" });
f.arrow(c, d, { label: "causes", labelSize: 24, color: "#e03131", strokeWidth: 3 });
f.caption("Section slides are ordinary excalideck slides: anything you can draw goes here.");

board.overview();             // back to the board (a fade in); cards 1–3 stay in colour
board.focus(3);
board.focus(4);
board.overview();             // all five in colour

deck.save(fileURLToPath(new URL("board.excalidraw", import.meta.url)));
