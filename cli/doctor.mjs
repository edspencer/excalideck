// `excalideck doctor` (CLI contract SPEC §1): can it run here, and what to do about anything that can't.
// The service checks the spec lists (unit, running-version, port, linger) belong to a tool with a service;
// excalideck has none — see AGENTS.md.
import { createRequire } from "node:module";
import { accessSync, constants, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { EXIT } from "../src/contract/exit-codes.js";
import { detectInstall, describeInstall } from "../src/contract/install-method.js";
import { satisfiesEngines } from "../src/contract/semver.js";
import { readLiveRuntimeFile } from "../src/contract/runtime-file.js";
import { ENV_PREFIX, home, NAME, PACKAGE_NAME, PKG, ROOT, VERSION } from "./paths.mjs";

export const DOCTOR_USAGE = `Usage: excalideck doctor [--json] [--offline]
`;

export const DOCTOR_HELP = `excalideck doctor: check that excalideck can run here, with a fix for each problem.

${DOCTOR_USAGE}
  --json            one JSON document on stdout
  --offline         don't look anything up over the network

It exits 1 if any check fails. Warnings don't change the exit code.
`;

const MARK = { pass: "✓", warn: "!", fail: "✗", skip: "·" };

export function parseDoctorArgs(args, UsageError) {
  const opts = { json: false, offline: false };
  for (const a of args) {
    if (a === "-h" || a === "--help") return "help";
    else if (a === "--json") opts.json = true;
    else if (a === "--offline") opts.offline = true;
    else if (a.startsWith("-")) throw new UsageError(`unknown option ${a}`);
    else throw new UsageError(`\`doctor\` takes no argument (got ${a})`);
  }
  return opts;
}

/** True if `dir` is writable; "creatable" if it doesn't exist but its nearest existing parent is; else why not. */
function writableOrCreatable(dir) {
  let probe = dir;
  while (!existsSync(probe)) {
    const parent = dirname(probe);
    if (parent === probe) return "no part of it exists";
    probe = parent;
  }
  try { accessSync(probe, constants.W_OK); return probe === dir ? true : "creatable"; }
  catch (err) { return `${probe} isn't writable (${err.code})`; }
}

function npmGlobalRoot() {
  try { return execFileSync("npm", ["root", "-g"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined; }
  catch { return undefined; }
}

/** The same places `render` and `record` look (cli/media.mjs): the project, excalideck itself, a global install. */
function hasPlaywright() {
  const g = npmGlobalRoot();
  const from = [process.cwd(), ROOT, ...(g ? [join(g, "x"), join(g, "@playwright", "mcp", "x")] : [])];
  for (const dir of from) {
    for (const name of ["playwright", "playwright-core"]) {
      try { createRequire(join(dir, "x.js")).resolve(name); return name; } catch { /* keep looking */ }
    }
  }
  return undefined;
}

export function diagnose({ entry = process.argv[1], offline = false } = {}) {
  const checks = [];
  const add = (id, status, message, fix) => checks.push({ id, status, message, ...(fix ? { fix } : {}) });

  // 1. Does this Node satisfy our engines?
  const verdict = satisfiesEngines(process.version, PKG.engines);
  if (verdict.ok === false) add("node-engines", "fail", `Node ${process.version} doesn't satisfy engines.node ${verdict.range}`, `install Node ${verdict.range} (nvm install 22, say), then run excalideck again`);
  else if (verdict.ok === undefined) add("node-engines", "warn", `Node ${process.version}; engines.node is ${verdict.range}, which couldn't be read`);
  else add("node-engines", "pass", `Node ${process.version} satisfies engines.node ${verdict.range ?? "(unset)"}`);

  // 2. How was it installed? (SPEC §6.)
  const install = detectInstall({ entry, packageName: PACKAGE_NAME, envPrefix: ENV_PREFIX, env: process.env, npmGlobalRoot });
  add("install-method", "pass", `Installed ${describeInstall(install)}${install.packageRoot ? ` (${install.packageRoot})` : ""}`);

  // 3. The player's own files, which `serve` and `render` need.
  const missing = ["player/index.html", "player/player.js", "player/vendor/rough.js", "player/fonts/Excalifont-Latin.woff2", "src/scene.js"]
    .filter((f) => !existsSync(join(ROOT, f)));
  if (missing.length) add("player-assets", "fail", `the player is incomplete: ${missing.join(", ")} missing`, "reinstall excalideck, or run `git status` in the checkout");
  else add("player-assets", "pass", "the player and its fonts are present");

  // 4. The data home, which `serve` writes runtime.json into.
  const dataHome = home();
  const w = writableOrCreatable(dataHome);
  if (w === true) add("data-home", "pass", `${dataHome} is writable`);
  else if (w === "creatable") add("data-home", "pass", `${dataHome} will be created when it's first needed`);
  else add("data-home", "fail", `${dataHome} can't be written: ${w}`, `make it writable (chown or chmod), or set EXCALIDECK_HOME to somewhere that is`);

  // 5. Playwright, for `render` and `record` only.
  const pw = hasPlaywright();
  if (pw) add("playwright", "pass", `${pw} is available, so \`render\` and \`record\` work`);
  else add("playwright", "warn", "Playwright isn't installed, so `render` and `record` won't run (everything else does)");

  // 6. Is one running here?
  const live = readLiveRuntimeFile(dataHome);
  if (live) add("running", "pass", `excalideck ${live.version} is serving at ${live.url} (pid ${live.pid})`);
  else add("running", "pass", "nothing is serving here at the moment");

  // 7. SPEC §1 asks doctor whether a newer version exists. excalideck has no `update` yet, so it doesn't ask.
  add("update", "skip", offline ? "update check skipped (--offline)" : "no update check: excalideck has no `update` command yet (AGENTS.md)");

  return checks;
}

export const doctorCode = (checks) => (checks.some((c) => c.status === "fail") ? EXIT.FAILED : EXIT.OK);

export function renderChecks(checks, color) {
  const tint = { pass: color.green, warn: color.yellow, fail: color.red, skip: color.dim };
  return `${checks.map((c) =>
    `${tint[c.status](MARK[c.status])} ${c.message}${c.fix && (c.status === "fail" || c.status === "warn") ? `\n    fix: ${c.fix}` : ""}`
  ).join("\n")}\n`;
}

/** `excalideck doctor [--json] [--offline]`. Returns the exit code. */
export function runDoctor(opts, out) {
  const checks = diagnose({ offline: opts.offline });
  const code = doctorCode(checks);
  if (opts.json) out.result({ ok: code === EXIT.OK, version: VERSION, checks });
  else process.stdout.write(renderChecks(checks, out.color));
  return code;
}

export { NAME };
