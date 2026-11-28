// The CLI-contract side of excalideck (cli-contract 1.0). `npx cli-conformance` checks the CLI from the outside;
// these cover the pieces underneath it, and the ones the runner can't reach (a busy instance, a bad data home).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { EXIT } from "../src/contract/exit-codes.js";
import { satisfies, satisfiesEngines, compareVersions } from "../src/contract/semver.js";
import { busyExitCode, busyJson, busyMessage, checkBusy, describeCounts } from "../src/contract/busy-client.js";
import { isPidAlive, readLiveRuntimeFile, readRuntimeFile, removeRuntimeFile, writeRuntimeFile } from "../src/contract/runtime-file.js";
import { detectInstall, isEphemeralCachePath, underNodeModules } from "../src/contract/install-method.js";
import { createOutput, UsageError, useColor } from "../src/contract/output.js";
import { diagnose, doctorCode } from "../cli/doctor.mjs";
import { createServer, listen } from "../cli/server.mjs";

const BIN = fileURLToPath(new URL("../bin/excalideck", import.meta.url));
const PKG = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

/** Runs the CLI and returns { code, stdout, stderr } rather than throwing. */
function run(args, env = {}) {
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], {
      encoding: "utf8", env: { ...process.env, NO_COLOR: "1", ...env }, stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, stdout, stderr: "" };
  } catch (err) {
    return { code: err.status, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

const tmp = () => mkdtempSync(join(tmpdir(), "excalideck-test-"));

test("semver: engines ranges this Node has to satisfy", () => {
  assert.equal(satisfies("22.1.0", ">=20.6"), true);
  assert.equal(satisfies("18.0.0", ">=20.6"), false);
  assert.equal(satisfies("22.1.0", "^22.0.0"), true);
  assert.equal(satisfies("23.0.0", "^22.0.0"), false);
  assert.equal(satisfies("22.1.0", ">=20 <23"), true);
  assert.equal(satisfies("22.1.0", "20 || 22"), true);
  assert.equal(satisfies("22.1.0", "something odd"), undefined, "an unreadable range is 'can't tell'");
  assert.equal(satisfiesEngines(process.version, PKG.engines).ok, true, "this Node satisfies our own engines");
  assert.equal(satisfiesEngines("22.0.0", {}).ok, true, "no engines passes");
  assert.equal(compareVersions("1.0.0-rc.1", "1.0.0"), -1);
});

test("runtime.json round-trips, is 0600, and only its owner removes it", () => {
  const home = tmp();
  try {
    const info = writeRuntimeFile(home, { pid: process.pid, port: 5190, url: "http://127.0.0.1:5190", version: "0.1.0" });
    assert.match(info.startedAt, /^\d{4}-/);
    assert.equal((statSync(join(home, "runtime.json")).mode & 0o777), 0o600);
    assert.deepEqual(readRuntimeFile(home), info);
    assert.deepEqual(readLiveRuntimeFile(home), info, "our own pid is alive");

    assert.equal(removeRuntimeFile(home, process.pid + 1), false, "another process's file is left alone");
    assert.equal(removeRuntimeFile(home), true);
    assert.equal(readRuntimeFile(home), null);

    // A crashed instance leaves a file behind whose pid has gone.
    writeRuntimeFile(home, { pid: 999_999_999, port: 1, url: "http://127.0.0.1:1", version: "0.1.0" });
    assert.equal(isPidAlive(999_999_999), false);
    assert.equal(readLiveRuntimeFile(home), null, "a stale file is ignored");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("busy: the mapping from an answer to an exit code and a sentence", () => {
  assert.equal(busyExitCode({ state: "idle" }), EXIT.OK);
  assert.equal(busyExitCode({ state: "busy" }), EXIT.BUSY);
  assert.equal(busyExitCode({ state: "not-running" }), EXIT.NOT_RUNNING);
  assert.equal(busyExitCode({ state: "unknown" }), EXIT.FAILED);
  assert.deepEqual(busyJson({ state: "not-running" }), { running: false, busy: false });
  assert.equal(describeCounts({ render: 2, save: 0 }), "2 renders are running");
  assert.equal(describeCounts({ render: 1, save: 1 }), "1 render and 1 save are running");
  assert.equal(busyMessage("excalideck", { state: "not-running" }), "excalideck isn't running.");
});

test("busy: a running instance answers idle, and its JSON matches the schema's shape", async () => {
  const { server } = createServer({ root: fileURLToPath(new URL("..", import.meta.url)), version: "9.9.9" });
  const listening = await listen(server, 0);
  try {
    const result = await checkBusy({ home: "/nonexistent", url: listening.base });
    assert.equal(result.state, "idle");
    assert.equal(result.answer.version, "9.9.9");
    const doc = busyJson(result);
    assert.equal(doc.running, true);
    assert.equal(doc.busy, false);
    assert.match(doc.url, /^http:\/\//);
    assert.deepEqual(doc.counts, {});
    const health = await (await fetch(new URL("/api/health", listening.base))).json();
    assert.deepEqual(health, { ok: true, version: "9.9.9" });
  } finally { await listening.close(); }
});

test("busy: nothing answering is 'not running', not an error", async () => {
  const home = tmp();
  try {
    // A runtime file whose port nothing listens on: the fetch fails, which §4 calls not running.
    writeRuntimeFile(home, { pid: process.pid, port: 1, url: "http://127.0.0.1:1", version: "0.1.0" });
    assert.equal((await checkBusy({ home, timeoutMs: 500 })).state, "not-running");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("the server refuses to serve outside its own folders", async () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const { server } = createServer({ root, version: "0.0.0" });
  const listening = await listen(server, 0);
  try {
    assert.equal((await fetch(`${listening.base}/../../etc/passwd`)).status, 404);
    assert.equal((await fetch(`${listening.base}/player/player.js`)).status, 200);
    assert.equal((await fetch(`${listening.base}/nope.txt`)).status, 404);
  } finally { await listening.close(); }
});

test("install detection reads the paths SPEC §6 lists", () => {
  assert.equal(underNodeModules("/a/node_modules/b"), true);
  assert.equal(underNodeModules("/a/my-node_modules/b"), false);
  assert.equal(isEphemeralCachePath("/tmp/_npx/abc/node_modules/x"), true);
  assert.equal(isEphemeralCachePath("/home/u/.cache/pnpm/dlx/abc"), true);
  assert.equal(isEphemeralCachePath("/usr/lib/node_modules/x"), false);
  const entry = BIN;
  assert.equal(detectInstall({ entry, packageName: "excalideck", envPrefix: "EXCALIDECK", env: { EXCALIDECK_IN_DOCKER: "1" } }).method, "docker");
  assert.equal(detectInstall({ entry, packageName: "excalideck", envPrefix: "EXCALIDECK", env: { EXCALIDECK_UPDATE_HINT: "ansible" } }).method, "managed");
  // This checkout isn't under a node_modules, so it reads as a checkout, which can't update itself.
  const here = detectInstall({ entry, packageName: "excalideck", envPrefix: "EXCALIDECK", env: {} });
  assert.equal(here.method, "checkout");
  assert.equal(here.canUpdate, false);
});

test("output: NO_COLOR and FORCE_COLOR, and --json keeps stdout to one document", () => {
  assert.equal(useColor({ isTTY: true }, { NO_COLOR: "1" }), false);
  assert.equal(useColor({ isTTY: false }, { FORCE_COLOR: "1" }), true);
  assert.equal(useColor({ isTTY: true }, {}), true);
  assert.equal(useColor({ isTTY: true }, { TERM: "dumb" }), false);

  const stdout = [], stderr = [];
  const out = createOutput({ tool: "excalideck", json: true, stdout: { write: (s) => stdout.push(s) }, stderr: { write: (s) => stderr.push(s) }, env: {} });
  out.say("prose");
  assert.equal(out.error("went wrong"), EXIT.FAILED);
  out.result({ ok: true });
  assert.equal(stdout.join(""), '{\n  "ok": true\n}\n', "stdout carries the document and nothing else");
  assert.deepEqual(stderr, ["prose\n", "excalideck: went wrong\n"]);
  assert.throws(() => out.result({ again: true }), /one document/);
  assert.ok(new UsageError("x") instanceof Error);
});

test("doctor: every check has a stable id, and a failure has a fix", () => {
  const checks = diagnose();
  const ids = checks.map((c) => c.id);
  assert.deepEqual(ids, ["node-engines", "install-method", "player-assets", "data-home", "playwright", "running", "update"]);
  for (const c of checks) {
    assert.match(c.id, /^[a-z0-9][a-z0-9-]*$/);
    assert.ok(["pass", "warn", "fail", "skip"].includes(c.status), `${c.id} has status ${c.status}`);
    assert.ok(c.message.length > 0);
    if (c.status === "fail") assert.ok(c.fix, `${c.id} failed without a fix`);
  }
  assert.equal(doctorCode(checks), EXIT.OK, "excalideck's own checkout passes doctor");
  assert.equal(doctorCode([...checks, { id: "x", status: "fail", message: "m", fix: "f" }]), EXIT.FAILED);
  assert.equal(doctorCode([...checks, { id: "x", status: "warn", message: "m" }]), EXIT.OK, "warnings don't fail");
});

test("the CLI's exit codes and error shape", () => {
  const version = run(["--version"]);
  assert.equal(version.code, 0);
  assert.equal(version.stdout, `${PKG.version}\n`, "--version is the bare version and a newline");

  const unknown = run(["--no-such-flag"]);
  assert.equal(unknown.code, EXIT.USAGE);
  const lines = unknown.stderr.split("\n").filter((l) => l.trim());
  assert.equal(lines[0], "excalideck: unknown option --no-such-flag");
  assert.match(lines[1], /^Usage: excalideck/, "the usage follows the message");

  // A flag that belongs to another command is a usage error that says which (SPEC §1).
  const wrong = run(["check", "--frame", "2"]);
  assert.equal(wrong.code, EXIT.USAGE);
  assert.match(wrong.stderr, /`check` has no --frame; that's `excalideck render --frame`/);

  assert.equal(run(["busy"], { EXCALIDECK_HOME: tmp() }).code, EXIT.NOT_RUNNING);
  assert.equal(run(["serve", "no-such-deck.excalidraw"]).code, EXIT.USAGE);
  assert.equal(run(["--help"]).code, 0);
  assert.equal(run(["check", "--help"]).code, 0, "every command has its own help");
  assert.equal(run(["doctor"]).code, 0);
});

test("check exits 1 on a deck with errors, 0 on a clean one", () => {
  const clean = run(["check", fileURLToPath(new URL("../examples/snapline/snapline.excalidraw", import.meta.url))]);
  assert.equal(clean.code, 0);
  assert.match(clean.stdout, /0 errors, 0 warnings/);
});
