// Each store against the same checks (store-checks.mjs).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, listen } from "../cli/server.mjs";
import { ServerStore } from "../src/store/server.js";
import { FILES, storeChecks } from "./store-checks.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The little of EventSource that ServerStore uses, which Node hasn't got. */
class EventSource {
  constructor(url) { this.stop = new AbortController(); this.on = {}; this.run(url).catch(() => {}); }
  addEventListener(type, fn) { this.on[type] = fn; }
  close() { this.stop.abort(); }
  async run(url) {
    const r = await fetch(url, { signal: this.stop.signal }); let buf = "";
    this.onopen?.();
    for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
      const events = (buf + chunk).split("\n\n"); buf = events.pop();
      for (const e of events) { const m = /^event: (.*)\ndata: (.*)$/.exec(e); if (m) this.on[m[1]]?.({ data: m[2] }); }
    }
  }
}

storeChecks("server store", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exd-stores-"));
  for (const deck of ["a b.deck", "sub/c.deck"]) for (const [p, text] of Object.entries(FILES)) {
    mkdirSync(join(dir, deck, p, ".."), { recursive: true });
    writeFileSync(join(dir, deck, p), text);
  }
  const { server } = createServer({ root: ROOT, version: "test", library: { config: { folders: [{ path: dir, name: "talks" }], decks: [] } } });
  const l = await listen(server, 0);
  return { store: new ServerStore({ base: l.base, EventSource }), id: "talks/a b.deck", other: "talks/sub/c.deck",
    close: async () => { await l.close(); rmSync(dir, { recursive: true, force: true }); } };
});
