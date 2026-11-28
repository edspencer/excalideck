// The excalideck CLI. It follows Ed's CLI contract 1.0 (https://github.com/edspencer/cli-contract): `serve` is the
// foreground name and the default, flags belong to their commands, errors are `excalideck: <message>` on stderr
// with the usage after them, and the exit codes are the shared ones. See AGENTS.md for the parts left out.
import { existsSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { check, formatReport } from "../src/check.js";
import { EXIT } from "../src/contract/exit-codes.js";
import { createOutput, exitQuietlyOnEpipe, reportUsageError, UsageError } from "../src/contract/output.js";
import { runBusyCommand } from "../src/contract/busy-client.js";
import { DOCTOR_HELP, DOCTOR_USAGE, parseDoctorArgs, runDoctor } from "./doctor.mjs";
import { runRecord, runRender } from "./media.mjs";
import { openBrowser, serveDeck } from "./serve.mjs";
import { DEFAULT_PORT, EXAMPLE_DECK, home, NAME, ROOT, VERSION } from "./paths.mjs";

/** The command names, which win over a deck file of the same name (SPEC §1): that file is given as ./check. */
const COMMANDS = ["serve", "new", "build", "dev", "check", "render", "record", "busy", "doctor", "help"];

const USAGE = `Usage: excalideck [serve] [deck.excalidraw] [--port <n>] [-o] [-q]
       excalideck new <name> · build <talk.mjs> · dev <talk.mjs|deck.excalidraw>
       excalideck check <deck.excalidraw> [--json] [--verbose]
       excalideck render <deck.excalidraw> [--out <dir>] [--frame <n>] [--scale <n>]
       excalideck record <deck.excalidraw> [--out <file.webm>] [--width <n>] [--hold <ms>]
       excalideck busy [--json]
       excalideck doctor [--json] [--offline]
       excalideck --help | --version
`;

const HELP = `excalideck ${VERSION}: present Excalidraw files as slide decks that morph between frames

Usage: excalideck [serve] [deck.excalidraw] [options]

  serve             present a deck in the browser, until Ctrl-C. It's the default: \`excalideck deck.excalidraw\`
                    is \`excalideck serve deck.excalidraw\`. With no deck, the one .excalidraw file here; with
                    none here, the bundled example. The page reloads when the file changes. A deck named like a
                    command (check, render, …) is given as ./check.
  new <name>        start a talk: writes <name>.mjs, a script that builds <name>.excalidraw.
  build <talk.mjs>  run the script, then check what it wrote. Re-run it after every edit.
  dev <talk.mjs>    build, check and serve, then do it again on every save.
  check <deck>      layout problems slide by slide, and what each transition will morph. --json, --verbose.
  render <deck>     a PNG per slide, plus sheet.png with all of them. Needs Playwright.
  record <deck>     a .webm of the deck playing through. Needs Playwright.
  busy [--json]     is the one running here busy? Exits 0 (no), 75 (yes) or 3 (nothing is running).
  doctor            check excalideck can run here, with a fix for each problem. --json, --offline.

Options:
  --port <n>        the port to serve on (default ${DEFAULT_PORT})
  -o, --open        open it in your browser, once it answers
  -q, --quiet       print only the first line, \`excalideck <version>: <url>\`
  -v, --version     print the version
  -h, --help        print this; \`excalideck <command> --help\` for one command

Player keys: → next · ← back · 1-9 jump · O overview · R replay · T/A other transitions and appear styles ·
S slow motion · L load another file · F full screen · ? all keys.

It listens on 127.0.0.1 only, and reads the deck from disk: nothing is uploaded anywhere. While it runs,
~/.excalideck/runtime.json says where it is. Docs: https://github.com/edspencer/excalideck
`;

const SERVE_USAGE = `Usage: excalideck [serve] [deck.excalidraw] [--port <n>] [-o|--open] [-q|--quiet]
`;
const NEW_USAGE = `Usage: excalideck new <name>
`;
const BUILD_USAGE = `Usage: excalideck build <talk.mjs>
`;
const DEV_USAGE = `Usage: excalideck dev <talk.mjs|deck.excalidraw> [--port <n>] [-o|--open]
`;
const CHECK_USAGE = `Usage: excalideck check [deck.excalidraw] [--json] [--verbose]
`;
const RENDER_USAGE = `Usage: excalideck render [deck.excalidraw] [--out <dir>] [--frame <n>] [--scale <n>]
`;
const RECORD_USAGE = `Usage: excalideck record [deck.excalidraw] [--out <file.webm>] [--width <n>] [--hold <ms>]
`;
const BUSY_USAGE = `Usage: excalideck busy [--json]
`;

const BUSY_HELP = `excalideck busy: is the excalideck running here busy?

${BUSY_USAGE}
  --json            one JSON document on stdout

Presenting holds nothing that a restart would lose, so a running excalideck is never busy: this exits 0 while
one is presenting, and 3 when none is. It's here so scripts can ask every one of these tools the same question.
It finds the one running here through ~/.excalideck/runtime.json.
`;

const CHECK_HELP = `excalideck check: what's wrong with a deck, and what it will do between slides.

${CHECK_USAGE}
  --json            one JSON document on stdout
  --verbose         every finding, including the small ones, and full lists

Per slide: labels that don't fit their box, overlapping boxes, arrows crossing a box, text too small to read.
Per transition: what morphs, what re-attaches, what clones, what enters and what leaves. It exits 1 if any
slide has an error, so it can gate a build.
`;

/** Which flags each command takes. A flag on a command that can't act on it is a usage error (SPEC §1). */
const FLAGS = {
  serve: { port: "number", open: "bool", quiet: "bool" },
  dev: { port: "number", open: "bool", quiet: "bool" },
  check: { json: "bool", verbose: "bool" },
  render: { out: "string", frame: "number", scale: "number" },
  record: { out: "string", width: "number", hold: "number" },
  busy: { json: "bool" },
  doctor: { json: "bool", offline: "bool" },
  new: {},
  build: {},
};
const SHORT = { o: "open", q: "quiet" };

const out = createOutput({ tool: NAME });
exitQuietlyOnEpipe();

/** The usage printed after a usage error: the command's own, once we know which command it is. */
let usage = USAGE;

// ── parsing ───────────────────────────────────────────────────────────────────

function whyNotMine(key, command) {
  const owner = Object.entries(FLAGS).find(([c, table]) => c !== command && table[key]);
  if (owner) return `\`${command}\` has no --${key}; that's \`excalideck ${owner[0]} --${key}\``;
  return `unknown option --${key}`;
}

/** Reads one command's arguments. Returns "help", or `{ values, positionals }`. Throws UsageError. */
function parseFlags(args, command) {
  const table = FLAGS[command] ?? {};
  const values = {}, positionals = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") return "help";
    if (a === "-v" || a === "--version") return "version";
    if (a === "--") { positionals.push(...args.slice(i + 1)); break; }
    let key, inline;
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      key = eq < 0 ? a.slice(2) : a.slice(2, eq);
      if (eq >= 0) inline = a.slice(eq + 1);
    } else if (/^-[A-Za-z]$/.test(a)) {
      key = SHORT[a.slice(1)];
      if (key === undefined) throw new UsageError(`unknown option ${a}`);
    } else if (a.startsWith("-") && a !== "-") {
      throw new UsageError(`unknown option ${a}`);
    } else {
      positionals.push(a);
      continue;
    }
    const type = table[key];
    if (type === undefined) throw new UsageError(whyNotMine(key, command));
    if (type === "bool") {
      if (inline !== undefined) throw new UsageError(`--${key} takes no value`);
      values[key] = true;
      continue;
    }
    const raw = inline ?? args[++i];
    if (raw === undefined || raw === "") throw new UsageError(`--${key} needs ${type === "number" ? "a number" : "a value"}`);
    if (type === "number") {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new UsageError(`--${key} needs a number (got ${raw})`);
      values[key] = n;
    } else values[key] = raw;
  }
  return { values, positionals };
}

const only = (positionals, what, command) => {
  if (positionals.length > 1) throw new UsageError(`\`${command}\` takes one ${what} (got ${positionals.length})`);
  return positionals[0];
};

/** The deck to work on: the one named, the one .excalidraw file here, or (serving) the bundled example. */
function resolveDeck(given, { example = false } = {}) {
  if (given !== undefined) {
    const file = resolve(given);
    if (!existsSync(file) || !statSync(file).isFile()) throw new UsageError(`no such file: ${given}`);
    return file;
  }
  let here = [];
  try { here = readdirSync(process.cwd()).filter((f) => f.endsWith(".excalidraw")).sort(); } catch { /* unreadable cwd */ }
  if (here.length === 1) return resolve(here[0]);
  if (here.length > 1) throw new UsageError(`there are ${here.length} decks here (${here.slice(0, 4).join(", ")}${here.length > 4 ? ", …" : ""}); name the one you mean`);
  if (example) return EXAMPLE_DECK;
  throw new UsageError("there's no .excalidraw file here; name the deck");
}

// ── commands ──────────────────────────────────────────────────────────────────

function runNode(script) {
  return new Promise((res) => {
    const p = spawn(process.execPath, ["--import", pathToFileURL(join(ROOT, "cli", "register.mjs")).href, script],
      { stdio: "inherit", cwd: dirname(script) });
    p.on("exit", (code) => res(code === 0));
  });
}

/** Runs a builder script, then checks what it wrote. Returns the exit code. */
async function buildScript(script, { quiet = false } = {}) {
  if (!existsSync(script)) return out.error(`no such file: ${relative(process.cwd(), script)}`);
  if (!(await runNode(script))) return out.error(`${basename(script)} failed`);
  const deckFile = script.replace(/\.(mjs|js)$/, ".excalidraw");
  if (!existsSync(deckFile)) return out.error(`${basename(script)} wrote no ${basename(deckFile)} — does it call deck.save()?`);
  const report = check(JSON.parse(readFileSync(deckFile, "utf8")));
  if (!quiet) out.say(formatReport(report));
  return report.errors ? EXIT.FAILED : EXIT.OK;
}

async function cmdNew(args) {
  const parsed = parseFlags(args, "new");
  if (parsed === "help") { out.say(NEW_USAGE.trimEnd()); return EXIT.OK; }
  const given = only(parsed.positionals, "name", "new");
  if (given === undefined) throw new UsageError("new needs a name: excalideck new my-talk");
  const name = given.replace(/\.(mjs|js|excalidraw)$/, "");
  const script = resolve(`${name}.mjs`);
  if (existsSync(script)) return out.error(`${relative(process.cwd(), script)} already exists`);
  writeFileSync(script, TEMPLATE.replace(/__NAME__/g, basename(name)));
  const code = await buildScript(script, { quiet: true });
  out.say(`wrote ${relative(process.cwd(), script)} and ${basename(name)}.excalidraw`);
  out.say(`edit it, then: excalideck build ${relative(process.cwd(), script)}   (or: excalideck dev ${relative(process.cwd(), script)})`);
  return code;
}

async function cmdBuild(args) {
  const parsed = parseFlags(args, "build");
  if (parsed === "help") { out.say(BUILD_USAGE.trimEnd()); return EXIT.OK; }
  const given = only(parsed.positionals, "script", "build");
  if (given === undefined) throw new UsageError("build needs a script: excalideck build my-talk.mjs");
  if (!/\.(mjs|js)$/.test(given)) throw new UsageError(`build takes the .mjs script, not the deck (try: excalideck build ${given.replace(/\.excalidraw$/, ".mjs")})`);
  return buildScript(resolve(given));
}

function cmdCheck(args) {
  const parsed = parseFlags(args, "check");
  if (parsed === "help") { out.say(CHECK_HELP.trimEnd()); return EXIT.OK; }
  const file = resolveDeck(only(parsed.positionals, "deck", "check"));
  const json = parsed.values.json === true;
  const report = check(JSON.parse(readFileSync(file, "utf8")));
  const o = json ? createOutput({ tool: NAME, json: true }) : out;
  if (json) o.result(report);
  else o.say(formatReport(report, { verbose: parsed.values.verbose === true }));
  return report.errors ? EXIT.FAILED : EXIT.OK;
}

async function cmdServe(args) {
  const parsed = parseFlags(args, "serve");
  if (parsed === "help") { out.say(HELP.trimEnd()); return EXIT.OK; }
  if (parsed === "version") { out.say(VERSION); return EXIT.OK; }
  const deckFile = resolveDeck(only(parsed.positionals, "deck", "serve"), { example: true });
  return serveDeck({
    deckFile, port: parsed.values.port ?? DEFAULT_PORT, open: parsed.values.open === true,
    quiet: parsed.values.quiet === true, out,
    ...(deckFile === EXAMPLE_DECK ? {
      label: "the bundled example (Snapline)",
      note: "No deck here, so this is the bundled example. `excalideck new my-talk` starts your own.",
    } : {}),
  });
}

async function cmdDev(args) {
  const parsed = parseFlags(args, "dev");
  if (parsed === "help") { out.say(DEV_USAGE.trimEnd()); return EXIT.OK; }
  const given = only(parsed.positionals, "script or deck", "dev");
  if (given === undefined) throw new UsageError("dev needs a script or a deck: excalideck dev my-talk.mjs");
  const input = resolve(given);
  if (!existsSync(input)) throw new UsageError(`no such file: ${given}`);
  const isScript = /\.(mjs|js)$/.test(input);
  const deckFile = isScript ? input.replace(/\.(mjs|js)$/, ".excalidraw") : input;
  if (isScript) await buildScript(input);
  else out.say(formatReport(check(JSON.parse(readFileSync(deckFile, "utf8")))));
  const code = await serveDeck({
    deckFile, port: parsed.values.port ?? DEFAULT_PORT, open: parsed.values.open === true,
    quiet: parsed.values.quiet === true, out,
    note: `Watching ${relative(process.cwd(), input)} — save to rebuild.`,
  });
  if (code !== undefined) return code;
  let t;
  watch(input, () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      out.warn(`\n── ${new Date().toLocaleTimeString()} rebuild`);
      if (isScript) await buildScript(input);
      else out.say(formatReport(check(JSON.parse(readFileSync(deckFile, "utf8")))));
    }, 150);
  });
  return undefined;
}

function cmdRender(args) {
  const parsed = parseFlags(args, "render");
  if (parsed === "help") { out.say(RENDER_USAGE.trimEnd()); return EXIT.OK; }
  const deckFile = resolveDeck(only(parsed.positionals, "deck", "render"));
  return runRender({
    deckFile,
    out: resolve(parsed.values.out ?? `${deckFile.replace(/\.excalidraw$/, "")}-slides`),
    frame: parsed.values.frame, scale: parsed.values.scale ?? 1,
  }, out);
}

function cmdRecord(args) {
  const parsed = parseFlags(args, "record");
  if (parsed === "help") { out.say(RECORD_USAGE.trimEnd()); return EXIT.OK; }
  const deckFile = resolveDeck(only(parsed.positionals, "deck", "record"));
  return runRecord({
    deckFile,
    out: resolve(parsed.values.out ?? deckFile.replace(/\.excalidraw$/, ".webm")),
    width: parsed.values.width ?? 1280, hold: parsed.values.hold ?? 1200,
  }, out);
}

function cmdBusy(args) {
  const parsed = parseFlags(args, "busy");
  if (parsed === "help") { out.say(BUSY_HELP.trimEnd()); return EXIT.OK; }
  if (parsed.positionals.length) throw new UsageError(`\`busy\` takes no argument (got ${parsed.positionals[0]})`);
  const json = parsed.values.json === true;
  return runBusyCommand({ home: home(), name: NAME, out: json ? createOutput({ tool: NAME, json: true }) : out });
}

function cmdDoctor(args) {
  const parsed = parseDoctorArgs(args, UsageError);
  if (parsed === "help") { out.say(DOCTOR_HELP.trimEnd()); return EXIT.OK; }
  return runDoctor(parsed, parsed.json ? createOutput({ tool: NAME, json: true }) : out);
}

// ── dispatch ──────────────────────────────────────────────────────────────────

const USAGES = { serve: SERVE_USAGE, new: NEW_USAGE, build: BUILD_USAGE, dev: DEV_USAGE, check: CHECK_USAGE,
  render: RENDER_USAGE, record: RECORD_USAGE, busy: BUSY_USAGE, doctor: DOCTOR_USAGE };

async function main(argv) {
  const first = argv[0];
  if (first === "-h" || first === "--help" || first === "help") { out.say(HELP.trimEnd()); return EXIT.OK; }
  if (first === "-v" || first === "--version") { out.say(VERSION); return EXIT.OK; }
  const command = first !== undefined && COMMANDS.includes(first) ? first : "serve";
  const args = command === "serve" && first !== "serve" ? argv : argv.slice(1);
  usage = USAGES[command] ?? USAGE;
  switch (command) {
    case "new": return cmdNew(args);
    case "build": return cmdBuild(args);
    case "dev": return cmdDev(args);
    case "check": return cmdCheck(args);
    case "render": return cmdRender(args);
    case "record": return cmdRecord(args);
    case "busy": return cmdBusy(args);
    case "doctor": return cmdDoctor(args);
    default: return cmdServe(args);
  }
}

const TEMPLATE = `// __NAME__ — an excalideck talk.  Build: excalideck build __NAME__.mjs   Present: excalideck serve __NAME__.excalidraw
// Every frame is a slide. A shape with the same label on the next slide morphs into it.
import { Deck } from "excalideck";

const deck = new Deck();

{
  const f = deck.frame("Title", { appear: "rise" });
  f.text("__NAME__", { x: 800, y: 330, size: 96, align: "center" });
  f.text("subtitle goes here", { x: 800, y: 470, size: 36, align: "center", color: "#495057" });
}

{
  const f = deck.frame("Overview", { transition: "morph", appear: "draw" });
  f.title("Overview");
  const user = f.box("User", { x: 140, y: 400, shape: "ellipse", color: "orange" });
  const app = f.box("Our System", { x: 640, y: 380, w: 320, h: 140, size: 32 });
  const ext = f.box("Payment Provider", { x: 1200, y: 400, color: "gray" });
  f.arrow(user, app, { label: "uses" });
  f.arrow(app, ext);
}

{
  const f = deck.frame("Inside", { transition: "zoom", appear: "pop" });
  f.title("Inside");
  const user = f.box("User", { x: 40, y: 400, shape: "ellipse", color: "orange" });
  f.region("Our System", { x: 300, y: 160, w: 860, h: 600 });   // same label as the box → it grows into this
  const web = f.box("Web Frontend", { x: 360, y: 410 });
  const api = f.box("API", { x: 640, y: 410, color: "green" });
  const db = f.box("Database", { x: 640, y: 590, shape: "ellipse", color: "violet" });
  const ext = f.box("Payment Provider", { x: 1260, y: 410, color: "gray" });
  f.arrow(user, web); f.arrow(web, api); f.arrow(api, db); f.arrow(api, ext);
}

deck.save(new URL("./__NAME__.excalidraw", import.meta.url).pathname);
`;

// Last, so TEMPLATE and every constant above it is initialised before a command runs.
try {
  const code = await main(process.argv.slice(2));
  if (code !== undefined) process.exitCode = code;
} catch (err) {
  if (err instanceof UsageError) process.exitCode = reportUsageError(out, err, usage);
  else { out.error(err.message); process.exitCode = EXIT.FAILED; }
}
