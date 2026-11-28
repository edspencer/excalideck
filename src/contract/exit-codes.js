// From cli-contract 1.0, reference/exit-codes.ts (https://github.com/edspencer/cli-contract), translated to JS.
// The exit codes every tool shares (SPEC §2). Don't renumber them.
//
// Set `process.exitCode`, never call `process.exit()`, so piped output isn't cut short.

export const EXIT = {
  /** Done; running and answering; up to date; not busy. */
  OK: 0,
  /** Failed. */
  FAILED: 1,
  /** Usage: an unknown command or flag, a bad value. The usage is printed after the message. */
  USAGE: 2,
  /** Not running: installed but not running or not answering, or no instance answers. */
  NOT_RUNNING: 3,
  /** Not installed: there's no service unit. excalideck has no service (AGENTS.md). */
  NOT_INSTALLED: 4,
  /** This install can't update itself; the right command was printed. */
  CANNOT_UPDATE: 5,
  /** Busy: refused, and why was printed. `EX_TEMPFAIL` from sysexits.h. */
  BUSY: 75,
};

/** The SPEC's name for a shared code, for messages. */
export function describeExitCode(code) {
  if (code === null) return "no exit code (killed by a signal)";
  const names = { 0: "ok", 1: "failed", 2: "usage", 3: "not running", 4: "not installed", 5: "can't update itself", 75: "busy" };
  return names[code] ? `${code} (${names[code]})` : String(code);
}
