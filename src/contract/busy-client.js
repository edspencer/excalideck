// From cli-contract 1.0, reference/busy-client.ts (https://github.com/edspencer/cli-contract), translated to JS.
// The CLI's side of the busy check (SPEC §4): find the running instance through `<home>/runtime.json`, ask its
// `/api/busy`, and map the answer to exit 0 (idle), 75 (busy) or 3 (nothing answers). Node built-ins only.

import { EXIT } from "./exit-codes.js";
import { readLiveRuntimeFile } from "./runtime-file.js";

/**
 * Asks the running instance whether it's busy. There's no fallback to a default port: an instance that's running
 * wrote `runtime.json`, and guessing a port would ask whatever else is listening there.
 */
export async function checkBusy(o) {
  const base = o.url ?? readLiveRuntimeFile(o.home)?.url;
  if (!base) return { state: "not-running" };
  const url = new URL("/api/busy", base).toString();
  const doFetch = o.fetch ?? globalThis.fetch;
  let res;
  try {
    res = await doFetch(url, { signal: AbortSignal.timeout(o.timeoutMs ?? 3000), headers: { accept: "application/json" } });
  } catch {
    // Refused, reset or timed out: nothing is answering, which §4 calls not running.
    return { state: "not-running" };
  }
  if (!res.ok) return { state: "unknown", url, detail: `HTTP ${res.status}` };
  let body;
  try { body = await res.json(); } catch { return { state: "unknown", url, detail: "the answer isn't JSON" }; }
  if (!isBusyAnswer(body)) return { state: "unknown", url, detail: "the answer has no boolean `busy`" };
  return { state: body.busy ? "busy" : "idle", url, answer: body };
}

function isBusyAnswer(v) {
  if (typeof v !== "object" || v === null || typeof v.busy !== "boolean") return false;
  if (v.counts === undefined) return true;
  return typeof v.counts === "object" && v.counts !== null && Object.values(v.counts).every((n) => Number.isInteger(n) && n >= 0);
}

/** `2 renders and 1 save are running`, from the non-zero counts; '' if there are none. */
export function describeCounts(counts = {}, nouns = {}) {
  const parts = Object.entries(counts).filter(([, n]) => n > 0).map(([kind, n]) => {
    const [one, many] = nouns[kind] ?? [kind, `${kind}s`];
    return `${n} ${n === 1 ? one : many}`;
  });
  if (parts.length === 0) return "";
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  const total = Object.values(counts).reduce((a, n) => a + (n > 0 ? n : 0), 0);
  return `${list} ${total === 1 ? "is" : "are"} running`;
}

/** The sentence for a person (SPEC §4). */
export function busyMessage(name, result, nouns = {}) {
  switch (result.state) {
    case "not-running": return `${name} isn't running.`;
    case "idle": return `${name} isn't busy.`;
    case "busy": {
      const what = describeCounts(result.answer.counts, nouns);
      return what ? `${name} is busy: ${what}.` : `${name} is busy.`;
    }
    default: return `Something answered at ${result.url}, but not as ${name}'s busy check (${result.detail}).`;
  }
}

/** 0 idle, 75 busy, 3 nothing answers, 1 an answer that isn't a busy answer. */
export function busyExitCode(result) {
  switch (result.state) {
    case "idle": return EXIT.OK;
    case "busy": return EXIT.BUSY;
    case "not-running": return EXIT.NOT_RUNNING;
    default: return EXIT.FAILED;
  }
}

const base = (busyUrl) => busyUrl.replace(/\/api\/busy$/, "");

/** What `<tool> busy --json` prints: valid against cli-contract's `schemas/busy.schema.json`. */
export function busyJson(result) {
  if (result.state === "not-running") return { running: false, busy: false };
  if (result.state === "unknown") return { running: true, busy: false, url: base(result.url), error: result.detail };
  return {
    running: true, busy: result.answer.busy, url: base(result.url),
    ...(result.answer.version !== undefined ? { version: result.answer.version } : {}),
    counts: result.answer.counts ?? {},
  };
}

/** `<tool> busy [--json]`. Returns the exit code; the caller sets `process.exitCode`. */
export async function runBusyCommand(o) {
  const result = await checkBusy(o);
  const message = busyMessage(o.name, result, o.nouns);
  o.out.result(busyJson(result));
  if (result.state === "unknown") o.out.error(message);
  else o.out.say(message);
  return busyExitCode(result);
}
