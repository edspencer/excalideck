import { createRoot } from "react-dom/client";
import "@excalidraw/excalidraw/index.css";
import "./styles.css";
import { setPrecision } from "../../src/deck/format.js";
import { openStore } from "../../src/store/index.js";
import App from "./App.jsx";

// Every number is kept as it is in the files: a converted deck keeps full precision, a hand-written one its own.
// Values the editor changes are rounded to 2 decimals where they're made (session.js).
setPrecision(15);
const root = createRoot(document.getElementById("root"));
openStore().then((store) => root.render(<App store={store} />));
