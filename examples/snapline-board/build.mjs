// Snapline, with a topic board: the same made-up photo-sharing app as examples/snapline, told in five sections.
// Run:  node examples/snapline-board/build.mjs   →  examples/snapline-board/snapline-board.excalidraw
//
// The shape of the talk:
//   • The opener is a board of five grey topic cards. The camera visits each one as a preview (`mark: false`),
//     so they light up only while it's on them, then pulls back to the whole board.
//   • Each section starts back on the board: the cards already covered are in colour, so the audience can see
//     where they are. The camera dives into this section's card, which fills the screen and stays in colour from
//     then on, and the section's slides fade in.
//   • Inside a section, slides are ordinary excalideck slides, drawn exactly as in examples/snapline.
// (Your own talk imports "excalideck"; this one lives inside the repo, so it points at lib/ directly.)
import { Deck, PALETTE } from "../../lib/excalideck.mjs";

const deck = new Deck({ columns: 6 });
const RED = PALETTE.red[0];

const board = deck.board({
  title: "How Snapline Works",
  subtitle: "A photo-sharing app, from the outside in",
  corner: "Snapline engineering · Architecture review",
  topics: [
    { title: "The Big\nPicture", color: "orange" },
    { title: "Inside\nSnapline", color: "blue" },
    { title: "Following\nan Upload", color: "red" },
    { title: "Scaling Up", color: "teal" },
    { title: "Where It\nRuns", color: "violet" },
  ],
});

// Each section begins on the board (unless we're already there), then dives into its card.
// For the deck overview: the board is at depth 0, each card's title slide at 1, and the section's slides at 2.
function section(i, { fromBoard = false } = {}) {
  if (!fromBoard) board.overview();
  board.zoom(i, { depth: 1 });
}
const IN = { depth: 2 };

// ── the opener: preview every topic ──────────────────────────────────────────
board.tour({ mark: false, series: "opener" });   // board → card 1 → … → card 5 → board, all grey again at the end

// ── shared drawings (as in examples/snapline) ────────────────────────────────
function context(f) {
  const ph = f.box("Photographer", { x: 100, y: 250, w: 200, h: 110, color: "orange", shape: "ellipse" });
  const fr = f.box("Friends", { x: 100, y: 560, w: 200, h: 110, color: "orange", shape: "ellipse" });
  const s = f.box("Snapline", { x: 610, y: 360, w: 380, h: 200, size: 40 });
  const cs = f.box("Cloud Storage", { x: 1240, y: 220, w: 240, h: 110, color: "gray" });
  const push = f.box("Push\nNotifications", { x: 1240, y: 590, w: 240, h: 110, color: "gray" });
  f.arrow(ph, s, { label: "uploads photos" });
  f.arrow(fr, s, { label: "browses feed" });
  f.arrow(s, cs, { label: "stores originals" });
  f.arrow(s, push, { label: "sends alerts" });
}

// The full system. dim + hot: everything not hot fades, hot arrows turn red. scaled: three resizers.
function system(f, o = {}) {
  const hot = o.hot ?? new Set();
  const op = (k) => (o.dim && !hot.has(k) ? 22 : 100);
  const hotArrow = (k) => (hot.has(k) ? { color: RED, strokeWidth: 4 } : {});
  f.region("Snapline", { x: 290, y: 120, w: 1010, h: 690, opacity: o.dim ? 45 : 100 });
  const b = {
    ph: f.box("Photographer", { x: 40, y: 250, w: 190, h: 100, color: "orange", shape: "ellipse", opacity: op("ph") }),
    fr: f.box("Friends", { x: 40, y: 540, w: 190, h: 100, color: "orange", shape: "ellipse", opacity: op("fr") }),
    api: f.box("API Gateway", { x: 330, y: 360, w: 170, h: 90, opacity: op("api") }),
    auth: f.box("Auth Service", { x: 580, y: 200, w: 180, opacity: op("auth") }),
    up: f.box("Upload Service", { x: 580, y: 360, w: 180, color: "green", opacity: op("up") }),
    feed: f.box("Feed Service", { x: 580, y: 520, w: 180, opacity: op("feed") }),
    pg: f.box("Postgres", { x: 850, y: 180, w: 190, h: 100, color: "violet", shape: "ellipse", opacity: op("pg") }),
    bus: f.box("Event Bus", { x: 860, y: 360, w: 170, color: "yellow", opacity: op("bus") }),
    redis: f.box("Redis Cache", { x: 860, y: 520, w: 170, color: "red", opacity: op("redis") }),
    notif: f.box("Notification\nService", { x: 1080, y: 520, w: 180, opacity: op("notif") }),
    cs: f.box("Cloud Storage", { x: 1340, y: 150, w: 220, h: 100, color: "gray", opacity: op("cs") }),
    push: f.box("Push\nNotifications", { x: 1340, y: 620, w: 220, h: 100, color: "gray", opacity: op("push") }),
  };
  const a = (from, to) => f.arrow(b[from], b[to], { opacity: op(`${from}-${to}`), ...hotArrow(`${from}-${to}`) });
  a("ph", "api"); a("fr", "api"); a("api", "auth"); a("api", "up"); a("api", "feed");
  a("auth", "pg"); a("up", "bus"); a("feed", "redis"); a("bus", "notif"); a("notif", "push");
  if (o.scaled) {
    const rs = [240, 320, 400].map((y) => f.box("Image Resizer", { x: 1080, y, w: 180, h: 60, color: "teal" }));
    for (const r of rs) { f.arrow(b.bus, r); f.arrow(r, b.cs, { via: [[1300, r.cy]] }); }
    const auto = f.box("Autoscaler", { x: 1080, y: 130, w: 180, h: 60, color: "gray", dashed: true });
    f.arrow(auto, rs[0], { dashed: true, color: "#868e96" });
  } else {
    b.rs = f.box("Image Resizer", { x: 1080, y: 360, w: 180, color: "teal", opacity: op("rs") });
    a("bus", "rs"); a("rs", "cs");
  }
  return b;
}

// ── 1 · The big picture ──────────────────────────────────────────────────────
section(0, { fromBoard: true });
{
  const f = deck.frame("The big picture", { ...IN, transition: "fade", appear: "draw" });
  f.title("The big picture");
  context(f);
  f.caption("Snapline is one box: people on the left, the services it leans on to the right");
}

// ── 2 · Inside Snapline ──────────────────────────────────────────────────────
section(1);
{
  let f = deck.frame("Snapline, from outside", { ...IN, series: "inside", transition: "fade" });
  f.title("Snapline, from outside");
  context(f);
  f.caption("where we left it: one box");

  f = deck.frame("Opening the box", { ...IN, series: "inside", transition: "morph" });
  f.title("Opening the box");
  f.region("Snapline", { x: 290, y: 120, w: 560, h: 690 });
  const ph = f.box("Photographer", { x: 40, y: 250, w: 190, h: 100, color: "orange", shape: "ellipse" });
  const fr = f.box("Friends", { x: 40, y: 540, w: 190, h: 100, color: "orange", shape: "ellipse" });
  const api = f.box("API Gateway", { x: 330, y: 360, w: 170, h: 90 });
  const auth = f.box("Auth Service", { x: 580, y: 200, w: 180 });
  const up = f.box("Upload Service", { x: 580, y: 360, w: 180, color: "green" });
  const feed = f.box("Feed Service", { x: 580, y: 520, w: 180 });
  const notif = f.box("Notification\nService", { x: 580, y: 680, w: 180 });
  const cs = f.box("Cloud Storage", { x: 1040, y: 220, w: 240, h: 110, color: "gray" });
  const push = f.box("Push\nNotifications", { x: 1040, y: 640, w: 240, h: 110, color: "gray" });
  f.arrow(ph, api); f.arrow(fr, api);
  f.arrow(api, auth); f.arrow(api, up); f.arrow(api, feed); f.arrow(api, notif);
  f.arrow(up, cs); f.arrow(notif, push);
  f.caption("the box grows into a region; arrows re-attach to the parts inside");

  f = deck.frame("Where data lives", { ...IN, series: "inside", transition: "morph", appear: "pop" });
  f.title("Where data lives");
  system(f);
  f.caption("the stores pop in, and the region stretches to fit");
}

// ── 3 · Following an upload ──────────────────────────────────────────────────
section(2);
{
  let f = deck.frame("The whole system", { ...IN, series: "upload", transition: "fade" });
  f.title("Following an upload");
  system(f);

  f = deck.frame("Following an upload", { ...IN, series: "upload", transition: "morph" });
  f.title("Following an upload");
  system(f, { dim: true, hot: new Set(["ph", "api", "up", "bus", "rs", "cs", "ph-api", "api-up", "up-bus", "bus-rs", "rs-cs"]) });
  [[262, 268], [515, 345], [790, 345], [1032, 345], [1282, 230]].forEach(([x, y], i) => f.badge(i + 1, { x, y }));
  f.caption("one path in red, in five steps");

  f = deck.frame("Inside Upload Service", { ...IN, transition: "zoom" });
  f.title("Inside Upload Service");
  f.region("Upload Service", { x: 300, y: 140, w: 960, h: 680, color: "green" });
  const api = f.box("API Gateway", { x: 60, y: 400, w: 170, h: 90 });
  const val = f.box("Request Validator", { x: 350, y: 395, w: 200, h: 90, color: "green" });
  const rl = f.box("Rate Limiter", { x: 350, y: 610, w: 200, color: "gray", dashed: true });
  const sign = f.box("Presigned URL\nSigner", { x: 650, y: 200, w: 210, h: 90, color: "green" });
  const meta = f.box("Metadata Writer", { x: 650, y: 395, w: 210, h: 90, color: "green" });
  const pub = f.box("Event Publisher", { x: 970, y: 395, w: 210, h: 90, color: "green" });
  const cs = f.box("Cloud Storage", { x: 1340, y: 190, w: 220, h: 100, color: "gray" });
  const bus = f.box("Event Bus", { x: 1360, y: 400, w: 180, color: "yellow" });
  const pg = f.box("Postgres", { x: 1340, y: 640, w: 200, h: 100, color: "violet", shape: "ellipse" });
  f.arrow(api, val); f.arrow(rl, val, { dashed: true, color: "#868e96" });
  f.arrow(val, sign); f.arrow(val, meta); f.arrow(meta, pub);
  f.arrow(sign, cs); f.arrow(pub, bus); f.arrow(meta, pg);
  f.caption("the camera dives into Upload Service");

  f = deck.frame("Back to the system", { ...IN, transition: "zoom" });
  f.title("Back to the system");
  system(f);
}

// ── 4 · Scaling up ───────────────────────────────────────────────────────────
section(3);
{
  let f = deck.frame("One resizer", { ...IN, series: "resizers", transition: "fade" });
  f.title("Scaling the resizers");
  system(f);

  f = deck.frame("Scaling the resizers", { ...IN, series: "resizers", transition: "morph", appear: "pop" });
  f.title("Scaling the resizers");
  system(f, { scaled: true });
  f.caption("extra copies clone out of the original; the autoscaler pops in");
}

// ── 5 · Where it runs: far away on the canvas, so the camera flies there ────
section(4);
{
  const f = deck.frame("Where it runs", { ...IN, transition: "camera", at: [12000, 6000] });
  f.title("Where it runs");
  const cdn = f.box("Global CDN", { x: 500, y: 140, w: 600, h: 80, color: "cyan", size: 24 });
  f.region("us-east-1", { x: 70, y: 270, w: 700, h: 540, color: "gray" });
  f.region("eu-west-1", { x: 830, y: 270, w: 700, h: 540, color: "gray" });
  f.region("Kubernetes Cluster", { x: 100, y: 330, w: 430, h: 270, size: 20 });
  f.region("Kubernetes Cluster", { x: 860, y: 330, w: 430, h: 270, size: 20 });
  const [api1] = f.row(["API pods", "Worker pods"], { x: 130, y: 420, w: 170, gap: 30 });
  const [api2] = f.row(["API pods", "Worker pods"], { x: 890, y: 420, w: 170, gap: 30 });
  const p1 = f.box("Postgres Primary", { x: 540, y: 650, w: 200, h: 100, color: "violet", shape: "ellipse", size: 18 });
  const p2 = f.box("Postgres Replica", { x: 860, y: 650, w: 200, h: 100, color: "violet", shape: "ellipse", size: 18 });
  f.box("Object Storage", { x: 110, y: 660, w: 240, h: 90, color: "gray" });
  f.box("Object Storage", { x: 1250, y: 660, w: 240, h: 90, color: "gray" });
  f.arrow(cdn, api1); f.arrow(cdn, api2);
  f.arrow(p1, p2, { dashed: true, label: "replication" });
  f.caption("two regions, each a Kubernetes cluster");
}

// ── the end: the board once more, every card covered ─────────────────────────
board.overview({ name: "Recap", at: [13800, 6000] });
{
  const f = deck.frame("Questions", { transition: "fade", at: [15600, 6000] });
  f.text("Questions?", { x: 800, y: 320, size: 120, align: "center" });
  f.text("Every slide in this talk is one frame in a single Excalidraw file", { x: 800, y: 500, size: 30, align: "center", color: "#495057" });
}

const out = deck.save(new URL("./snapline-board.excalidraw", import.meta.url).pathname);
console.log(`wrote ${out}`);
