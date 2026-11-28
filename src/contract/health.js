// From cli-contract 1.0, reference/health.ts (https://github.com/edspencer/cli-contract), translated to JS.
// Asking `/api/health` (SPEC §8): it's an HTTP request to the URL a person would open, not a pid lookup.
// Node built-ins only.

/** Asks once. Undefined means nothing answered (with a 2xx), which is an answer, not an error. */
export async function fetchHealth(o) {
  try {
    const res = await (o.fetch ?? globalThis.fetch)(new URL("/api/health", o.url).toString(), {
      signal: AbortSignal.timeout(o.timeoutMs ?? 2000),
    });
    if (!res.ok) return undefined;
    const body = await res.json();
    return { ok: body.ok === true, ...(typeof body.version === "string" ? { version: body.version } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * How long to wait before saying it didn't answer. Generous, because it's only spent when something is wrong.
 */
export const READY_TIMEOUT_MS = 20_000;

/** Polls until `/api/health` answers 2xx, or the time runs out. Each request has its own abort. */
export async function waitForReady(o) {
  const timeoutMs = o.timeoutMs ?? READY_TIMEOUT_MS;
  const intervalMs = o.intervalMs ?? 250;
  const now = o.now ?? (() => Date.now());
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const deadline = now() + timeoutMs;
  for (;;) {
    const answer = await fetchHealth({ ...o, timeoutMs: Math.max(250, Math.min(2000, deadline - now())) });
    if (answer !== undefined) return "ready";
    if (deadline - now() <= 0) return "timeout";
    await sleep(intervalMs);
  }
}
