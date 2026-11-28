// Snapline: a made-up photo-sharing app, explained outside-in.
// Run:  node examples/snapline/build.mjs   →  examples/snapline/snapline.excalidraw
//
// Patterns worth copying:
//   • A function draws the shared layout (`system`), so the same box sits in the same place on
//     every slide that shows it. Only what changes moves — that's what makes morphs read well.
//   • Drill-down: a box on one slide and a region with the SAME LABEL on the next.
//   • Highlight: redraw the same layout with most things at low opacity and one path in red.
//   • Clones: three boxes with the same label where there used to be one.
//   • `camera`: a frame placed far away on the canvas.
// (Your own talk imports "excalideck"; this one lives inside the repo, so it points at lib/ directly.)
import { Deck, PALETTE } from "../../lib/excalideck.mjs";

const deck = new Deck();
const RED = PALETTE.red[0];

// ── 1 ── title ────────────────────────────────────────────────────────────────
{
  const f = deck.frame("Title", { appear: "rise" });
  f.text("How Snapline Works", { x: 800, y: 250, size: 96, align: "center" });
  f.text("A photo-sharing app, from the outside in", { x: 800, y: 390, size: 36, align: "center", color: "#495057" });
  f.box("Snapline", { x: 650, y: 520, w: 300, h: 150, size: 36 });
  f.caption("rise — on load the first slide builds in; each frame's name picks its own transition");
}

// ── 2 ── context ──────────────────────────────────────────────────────────────
{
  const f = deck.frame("The big picture", { transition: "morph", appear: "draw" });
  f.title("The big picture");
  const ph = f.box("Photographer", { x: 100, y: 250, w: 200, h: 110, color: "orange", shape: "ellipse" });
  const fr = f.box("Friends", { x: 100, y: 560, w: 200, h: 110, color: "orange", shape: "ellipse" });
  const s = f.box("Snapline", { x: 610, y: 360, w: 380, h: 200, size: 40 });
  const cs = f.box("Cloud Storage", { x: 1240, y: 220, w: 240, h: 110, color: "gray" });
  const push = f.box("Push\nNotifications", { x: 1240, y: 590, w: 240, h: 110, color: "gray" });
  f.arrow(ph, s, { label: "uploads photos" });
  f.arrow(fr, s, { label: "browses feed" });
  f.arrow(s, cs, { label: "stores originals" });
  f.arrow(s, push, { label: "sends alerts" });
  f.caption("morph + draw — shapes sketch themselves in; each arrow waits for both its boxes");
}

// ── 3 ── open the box ─────────────────────────────────────────────────────────
{
  const f = deck.frame("Opening the box", { transition: "morph" });
  f.title("Opening the box");
  f.region("Snapline", { x: 290, y: 120, w: 560, h: 690 }); // same label as the box on slide 2 → it grows into this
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
  f.caption("morph — the box grows into a region; arrows re-attach to the parts inside");
}

// The full system, drawn identically on slides 4, 5, 7 and 8.
//   dim: true + hot: Set of names → everything not hot fades to 22%, hot arrows turn red
//   scaled: true → three Image Resizers and an Autoscaler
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
    for (const r of rs) { f.arrow(b.bus, r); f.arrow(r, b.cs, { via: [[1300, r.cy]] }); } // bend so arrows don't cut through the stack
    const auto = f.box("Autoscaler", { x: 1080, y: 130, w: 180, h: 60, color: "gray", dashed: true });
    f.arrow(auto, rs[0], { dashed: true, color: "#868e96" });
  } else {
    b.rs = f.box("Image Resizer", { x: 1080, y: 360, w: 180, color: "teal", opacity: op("rs") });
    a("bus", "rs"); a("rs", "cs");
  }
  return b;
}

// ── 4 ── data ─────────────────────────────────────────────────────────────────
{
  const f = deck.frame("Where data lives", { transition: "morph", appear: "pop" });
  f.title("Where data lives");
  system(f);
  f.caption("morph + pop — new stores pop in left to right; the region stretches to fit");
}

// ── 5 ── highlight a path ─────────────────────────────────────────────────────
{
  const f = deck.frame("Following an upload", { transition: "morph" });
  f.title("Following an upload");
  system(f, { dim: true, hot: new Set(["ph", "api", "up", "bus", "rs", "cs", "ph-api", "api-up", "up-bus", "bus-rs", "rs-cs"]) });
  [[262, 268], [515, 345], [790, 345], [1032, 345], [1282, 230]].forEach(([x, y], i) => f.badge(i + 1, { x, y }));
  f.caption("morph — everything else dims, one path turns red; numbered badges pop in");
}

// ── 6 ── drill into a service ─────────────────────────────────────────────────
{
  const f = deck.frame("Inside Upload Service", { transition: "zoom" });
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
  f.caption("zoom — the camera dives into Upload Service; everything else flies past");
}

// ── 7 ── back out ─────────────────────────────────────────────────────────────
{
  const f = deck.frame("Back to the overview", { transition: "zoom" });
  f.title("Back to the overview");
  system(f);
  f.caption("zoom (reversed) — the detail shrinks back into its box; the system flies back in around it");
}

// ── 8 ── scale out ────────────────────────────────────────────────────────────
{
  const f = deck.frame("Scaling the resizers", { transition: "morph", appear: "pop" });
  f.title("Scaling the resizers");
  system(f, { scaled: true });
  f.caption("morph + pop — extra copies clone out of the original; the autoscaler pops in");
}

// ── 9 ── deployment, far away on the canvas ───────────────────────────────────
{
  const f = deck.frame("Where it runs", { transition: "camera", at: [3600, 2700] });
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
  f.caption("camera — flies across the board to a frame drawn somewhere else entirely");
}

// ── 10 ── end ─────────────────────────────────────────────────────────────────
{
  const f = deck.frame("Questions", { transition: "fade", at: [5400, 2700] });
  f.text("Questions?", { x: 800, y: 320, size: 120, align: "center" });
  f.text("Every slide in this talk is one frame in a single Excalidraw file", { x: 800, y: 500, size: 30, align: "center", color: "#495057" });
  f.caption("fade");
}

const out = deck.save(new URL("./snapline.excalidraw", import.meta.url).pathname);
console.log(`wrote ${out}`);
