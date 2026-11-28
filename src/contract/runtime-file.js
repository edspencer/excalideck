// From cli-contract 1.0, reference/runtime-file.ts (https://github.com/edspencer/cli-contract), translated to JS.
// `<home>/runtime.json`: what a running instance tells its own CLI (SPEC §4). `serve` writes it once it's listening
// and removes it on a clean exit; `busy` reads it to find the instance. Node built-ins only.

import fs from "node:fs";
import path from "node:path";

export const RUNTIME_FILE = "runtime.json";

export const runtimeFilePath = (home) => path.join(home, RUNTIME_FILE);

/** Writes the file atomically (a temporary file, then a rename), readable only by this user. */
export function writeRuntimeFile(home, info) {
  const full = {
    pid: info.pid, port: info.port, url: info.url, version: info.version,
    startedAt: info.startedAt ?? new Date().toISOString(),
  };
  fs.mkdirSync(home, { recursive: true });
  const file = runtimeFilePath(home);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(full, null, 2)}\n`, { mode: 0o600 });
  try { fs.renameSync(tmp, file); } catch (err) { fs.rmSync(tmp, { force: true }); throw err; }
  return full;
}

/** The file's contents, or null if it's missing or isn't a runtime file (a half-written or foreign file). */
export function readRuntimeFile(home) {
  let raw;
  try { raw = fs.readFileSync(runtimeFilePath(home), "utf8"); } catch { return null; }
  try {
    const v = JSON.parse(raw);
    if (Number.isInteger(v.pid) && Number.isInteger(v.port) && typeof v.url === "string" &&
        typeof v.version === "string" && typeof v.startedAt === "string") return v;
  } catch { /* fall through */ }
  return null;
}

/**
 * Removes the file, but only if it's still ours: a second instance may have started since and written its own.
 * Call it on a clean exit. Returns whether it removed anything.
 */
export function removeRuntimeFile(home, pid = process.pid) {
  const info = readRuntimeFile(home);
  if (!info || info.pid !== pid) return false;
  fs.rmSync(runtimeFilePath(home), { force: true });
  return true;
}

/** Whether a process with this pid exists. EPERM means it exists but isn't ours, which still counts. */
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === "EPERM"; }
}

/** The runtime file, if the process it names is still alive. A crashed instance leaves a stale file behind. */
export function readLiveRuntimeFile(home) {
  const info = readRuntimeFile(home);
  return info && isPidAlive(info.pid) ? info : null;
}
