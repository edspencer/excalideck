// The excalideck CLI. It follows Ed's CLI contract 1.0 (https://github.com/edspencer/cli-contract): `serve` is the
// foreground name and the default, flags belong to their commands, errors are `excalideck: <message>` on stderr
// with the usage after them, and the exit codes are the shared ones. See AGENTS.md for the parts left out.
import { existsSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isIP } from "node:net";
import { spawn } from "node:child_process";
import { check, formatReport } from "../src/check.js";
import { EXIT } from "../src/contract/exit-codes.js";
import { createOutput, exitQuietlyOnEpipe, reportUsageError, UsageError } from "../src/contract/output.js";
import { runBusyCommand } from "../src/contract/busy-client.js";
import { DOCTOR_HELP, DOCTOR_USAGE, parseDoctorArgs, runDoctor } from "./doctor.mjs";
import { runRecord, runRender } from "./media.mjs";
import { isDeckDir, readDeckToCheck } from "./deck-source.mjs";
import { findSlides, onlySlides, sinceReport } from "../src/check-diff.js";
import { convert } from "../src/deck/convert.js";
import { readDeck, writeDeck } from "../src/deck/node.js";
import { toExcalidrawScene } from "../src/deck/compile.js";
import { setPrecision } from "../src/deck/format.js";
import { openBrowser, serveDeck } from "./serve.mjs";
import { EDITOR_DIST } from "./edit.mjs";
import { addEntry, configFile, idOf, listLibrary, readConfig, removeEntry, writeConfig } from "./library.mjs";
import { DEFAULT_PORT, EXAMPLE_DECK, home, NAME, ROOT, VERSION } from "./paths.mjs";

/** The command names, which win over a deck file of the same name (SPEC §1): that file is given as ./check. */
const COMMANDS = ["serve", "edit", "library", "add", "remove", "decks", "new", "build", "dev", "check", "render", "record", "convert", "export", "guide", "busy", "doctor", "help"];

const USAGE = `Usage: excalideck [serve] [deck.excalidraw] [--port <n>] [-o] [-q]
       excalideck edit <deck folder|deck.excalidraw> [--port <n>] [-o] [-q]
       excalideck library [folder…] [--port <n>] [-o] [-q]
       excalideck add <folder|deck> [--name <name>] · remove <name|path> · decks [--json]
       excalideck new <name> · build <talk.mjs> · dev <talk.mjs|deck.excalidraw>
       excalideck check <deck> [--slide <n|name>] [--since <copy>] [--json] [--verbose]
       excalideck render <deck.excalidraw> [--out <dir>] [--frame <n>] [--scale <n>]
       excalideck record <deck.excalidraw> [--out <file.webm>] [--width <n>] [--hold <ms>]
       excalideck convert <deck.excalidraw> [--out <folder>] [--precision <n>] · export <folder> [--out <file>]
       excalideck guide [good-decks]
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
  edit <deck>       the slide editor, in the browser: one slide at a time in Excalidraw, saved to the deck folder as
                    you go. Given an .excalidraw file, it offers to convert it into a folder beside it first.
  library           every deck in your library: click one to edit it, or present it. The library is the folders and
                    decks in ~/.excalideck/config.json; \`library <folder>…\` shows those folders instead.
  add <path>        put a folder (every deck under it) or one deck in the library. --name to name it.
  remove <name>     take a folder or deck out of the library (the files stay where they are).
  decks [--json]    list the library.
  new <name>        start a talk: writes <name>.mjs, a script that builds <name>.excalidraw.
  build <talk.mjs>  run the script, then check what it wrote. Re-run it after every edit.
  dev <talk.mjs>    build, check and serve, then do it again on every save.
  check <deck>      layout problems slide by slide, and what each transition will morph. --json, --verbose.
  render <deck>     a PNG per slide, plus sheet.png with all of them. Needs Playwright.
  record <deck>     a .webm of the deck playing through. Needs Playwright.
  guide             how to edit a deck folder's files, by hand or with an agent. \`guide good-decks\`: what makes a good one.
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

It listens on 127.0.0.1 only (\`library\` can be told otherwise), and reads the deck from disk: nothing is uploaded anywhere. While it runs,
~/.excalideck/runtime.json says where it is. Docs: https://excalideck.edspencer.net
`;

const SERVE_USAGE = `Usage: excalideck [serve] [deck.excalidraw] [--port <n>] [-o|--open] [-q|--quiet]
`;
const EDIT_USAGE = `Usage: excalideck edit <deck folder|deck.excalidraw> [--port <n>] [-o|--open] [-q|--quiet]
`;
const EDIT_HELP = `excalideck edit: edit a deck folder in the browser.

${EDIT_USAGE}
  --port <n>        the port to listen on (default ${DEFAULT_PORT})
  -o, --open        open it in the browser
  -q, --quiet       print only the first line, \`excalideck <version>: <url>\`

One slide at a time in Excalidraw, with the slide list on the left and the style panel on the right. Every change
is saved into the deck's text files as you make it, and a change made to the files by anyone else (an agent, git,
another editor) shows up in place. An .excalidraw file is converted into a new folder beside it, keeping every
number and every shape's wobble; the .excalidraw file itself is never changed.
`;
const LIBRARY_USAGE = `Usage: excalideck library [folder…] [--port <n>] [--host <address>] [--allow-host <names>] [-o|--open] [-q|--quiet]
`;
const ADD_USAGE = `Usage: excalideck add <folder|deck folder|deck.excalidraw> [--name <name>]
`;
const REMOVE_USAGE = `Usage: excalideck remove <name|path>
`;
const DECKS_USAGE = `Usage: excalideck decks [--json]
`;

const LIBRARY_HELP = `excalideck library: every deck you have, in one place.

${LIBRARY_USAGE}
It serves a page with a card for each deck. Click one to open it in the slide editor, or present it from its card with
the same player, keys and live reload as \`excalideck serve\`; Esc comes back. An .excalidraw file is presented, and
offered a conversion to a deck folder so it can be edited. New deck makes one in a folder of the library, ⋯ exports one,
and / finds one.

The library is ~/.excalideck/config.json, which \`add\` and \`remove\` edit and which you can edit by hand:

  {
    "folders": [{ "path": "/Users/you/code/diagrams", "name": "diagrams" }],
    "decks":   [{ "path": "/Users/you/talks/intro.excalidraw", "name": "intro" }]
  }

A folder brings in every deck under it: each .excalidraw file and each deck folder (one with a deck.exd), not
dot-folders or node_modules. A deck is one .excalidraw file or one deck folder. Changes
show up in a running library within a few seconds. Folders named on the command line replace the config for that run.

  --port <n>        the port to serve on (default ${DEFAULT_PORT})
  --host <address>  the address to listen on (default 127.0.0.1, this machine only). 0.0.0.0 is every network it's on.
                    There's no login: anyone who can reach it can read and change the decks
  --allow-host <names>  names it answers to besides this machine's own, with commas between: decks.example.com.
                    Or set EXCALIDECK_ALLOW_HOST. Any other name is refused; IP addresses work with --host
  -o, --open        open it in your browser, once it answers
  -q, --quiet       print only the first line, \`excalideck <version>: <url>\`
`;

const NEW_USAGE = `Usage: excalideck new <name>
`;
const BUILD_USAGE = `Usage: excalideck build <talk.mjs>
`;
const DEV_USAGE = `Usage: excalideck dev <talk.mjs|deck.excalidraw> [--port <n>] [-o|--open]
`;
const CHECK_USAGE = `Usage: excalideck check [deck] [--slide <n|name>] [--since <copy>] [--json] [--verbose]
`;
const RENDER_USAGE = `Usage: excalideck render [deck.excalidraw] [--out <dir>] [--frame <n>] [--scale <n>]
`;
const RECORD_USAGE = `Usage: excalideck record [deck.excalidraw] [--out <file.webm>] [--width <n>] [--hold <ms>]
`;
const BUSY_USAGE = `Usage: excalideck busy [--json]
`;
const CONVERT_USAGE = `Usage: excalideck convert <deck.excalidraw> [--out <folder>] [--precision <n>]
`;
const EXPORT_USAGE = `Usage: excalideck export <folder> [--out <file.excalidraw>]
`;
const GUIDE_USAGE = `Usage: excalideck guide [good-decks]
`;
const GUIDE_HELP = `excalideck guide: how to edit a deck folder's text files, for an agent or a person.

${GUIDE_USAGE}
It prints the guide: the files, a slide's lines, what moves between slides, timing, the running order, and how to check
your work. \`guide good-decks\` prints a short, optional page on what makes a good deck.
`;
const CONVERT_HELP = `excalideck convert: turn an .excalidraw deck into a deck folder (text files, one per slide).

${CONVERT_USAGE}
  --out <folder>    where to write it (default: the deck's name with .deck)
  --precision <n>   decimals kept on numbers (default 2)

It shares only what is the same: build-up steps, slides that return to an earlier one, the agenda board, and
exact repeats of a look as styles. It lists look-alikes it didn't merge. The .excalidraw file isn't changed.
`;
const EXPORT_HELP = `excalideck export: write a deck folder as one .excalidraw file, one frame per slide.

${EXPORT_USAGE}
  --out <file>      where to write it (default: the folder's name with .excalidraw)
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
  --slide <n|name>  one slide, and the transitions into and out of it: its number, or in a deck folder its file's name
                    (flow, or flow:2 for one step)
  --since <copy>    only what's new since an earlier copy of the deck, and what's gone. Copy it before you start,
                    to a name that isn't there yet: cp -R talk.deck /tmp/before.deck
  --json            one JSON document on stdout
  --verbose         every finding, including the small ones, and full lists

Per slide: labels that don't fit their box, overlapping boxes, arrows crossing a box, text too small to read.
Per transition: what morphs, what re-attaches, what clones, what enters and what leaves. It exits 1 if any
slide has an error, so it can gate a build. With --slide or --since, only the errors shown count. In a deck folder each
slide says which file it's from, and agenda slides made from deck.exd aren't checked: there's nothing in them to fix.
`;

/** Which flags each command takes. A flag on a command that can't act on it is a usage error (SPEC §1). */
const FLAGS = {
  serve: { port: "number", open: "bool", quiet: "bool" },
  edit: { port: "number", open: "bool", quiet: "bool" },
  library: { port: "number", host: "string", "allow-host": "string", open: "bool", quiet: "bool" },
  add: { name: "string" },
  remove: {},
  decks: { json: "bool" },
  dev: { port: "number", open: "bool", quiet: "bool" },
  check: { slide: "string", since: "string", json: "bool", verbose: "bool" },
  render: { out: "string", frame: "number", scale: "number" },
  record: { out: "string", width: "number", hold: "number" },
  convert: { out: "string", precision: "number" },
  export: { out: "string" },
  guide: {},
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
    if (isDeckDir(file)) return file; // a deck folder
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
  const read = (path) => { const { data, about } = readDeckToCheck(path); return check(data, { about }); };
  let report = read(file);
  const { slide, since } = parsed.values, at = slide === undefined ? null : findSlides(report, slide);
  if (slide !== undefined && !at) throw new UsageError(`there's no slide ${slide}: the deck has ${report.slides.length}${isDeckDir(file) ? ", by number or by name (flow, flow:2)" : ""}`);
  if (since !== undefined) {
    report = sinceReport(report, read(resolveDeck(since)));
    if (at) report.removed = [];
  }
  if (at) report = onlySlides(report, at);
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

async function cmdEdit(args) {
  const parsed = parseFlags(args, "edit");
  if (parsed === "help") { out.say(EDIT_HELP.trimEnd()); return EXIT.OK; }
  const target = resolveDeck(only(parsed.positionals, "deck", "edit"));
  if (!existsSync(join(EDITOR_DIST(ROOT), "index.html"))) {
    out.error("the editor isn't built in this copy of excalideck: run `npm run build:editor` (it's built for you in the npm package)");
    return EXIT.FAILED;
  }
  // The same app as `library`, on a library of this one deck.
  const library = { config: { folders: [], decks: [{ path: resolve(target) }] } };
  return serveDeck({ library, editing: idOf(library.config, resolve(target)), label: ((r) => (!r ? "." : r.startsWith("..") ? target : r))(relative(process.cwd(), target)), port: parsed.values.port ?? DEFAULT_PORT,
    open: parsed.values.open === true, quiet: parsed.values.quiet === true, out });
}

/** `--allow-host`, or EXCALIDECK_ALLOW_HOST: host names with commas between. A port is dropped: any port will do. */
function hostNames(given) {
  const names = (given ?? "").split(",").map((n) => n.trim().toLowerCase().replace(/:\d+$/, "")).filter(Boolean);
  for (const n of names) if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(n)) throw new UsageError(`--allow-host takes names such as decks.example.com (got ${n})`);
  return names;
}

async function cmdLibrary(args) {
  const parsed = parseFlags(args, "library");
  if (parsed === "help") { out.say(LIBRARY_HELP.trimEnd()); return EXIT.OK; }
  const { host } = parsed.values, allow = hostNames(parsed.values["allow-host"] ?? process.env.EXCALIDECK_ALLOW_HOST);
  if (host !== undefined && host !== "localhost" && !isIP(host)) throw new UsageError(`--host takes an IP address to listen on (got ${host}); a name to answer to is --allow-host`);
  let library, label;
  if (parsed.positionals.length) {
    // Folders on the command line: a library of just those, for this run. The config isn't read or written.
    const entries = parsed.positionals.map((f) => {
      const dir = resolve(f);
      if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new UsageError(`no such folder: ${f}`);
      return { path: dir };
    });
    // a deck folder named here is one deck, not a folder to look through
    library = { config: { folders: entries.filter((e) => !isDeckDir(e.path)), decks: entries.filter((e) => isDeckDir(e.path)) } };
    label = parsed.positionals.join(", ");
  } else {
    const file = configFile();
    readConfig(file); // a broken config is an error now, not a blank page later
    library = { configFile: file };
    label = existsSync(file) ? file : `${file} (not there yet: \`excalideck add <folder>\` starts it)`;
  }
  return serveDeck({
    library, label, host, allow, port: parsed.values.port ?? DEFAULT_PORT, open: parsed.values.open === true,
    quiet: parsed.values.quiet === true, out,
  });
}

function cmdAdd(args) {
  const parsed = parseFlags(args, "add");
  if (parsed === "help") { out.say(ADD_USAGE.trimEnd()); return EXIT.OK; }
  const given = only(parsed.positionals, "folder or deck", "add");
  if (given === undefined) throw new UsageError("add needs a folder or a deck: excalideck add ~/code/diagrams");
  const file = configFile();
  const config = readConfig(file);
  let entry;
  try { entry = addEntry(config, given, parsed.values.name); } catch (err) { throw new UsageError(err.message); }
  writeConfig(config, file);
  const count = entry.kind === "folder" ? listLibrary(config, file).groups.find((g) => g.name === entry.name)?.decks.length ?? 0 : 1;
  out.say(`added ${entry.kind} ${entry.name}: ${entry.path}${entry.kind === "folder" ? ` (${count} deck${count === 1 ? "" : "s"})` : ""}`);
  return EXIT.OK;
}

function cmdRemove(args) {
  const parsed = parseFlags(args, "remove");
  if (parsed === "help") { out.say(REMOVE_USAGE.trimEnd()); return EXIT.OK; }
  const given = only(parsed.positionals, "name or path", "remove");
  if (given === undefined) throw new UsageError("remove needs a name or a path (see: excalideck decks)");
  const file = configFile();
  const config = readConfig(file);
  const gone = removeEntry(config, given);
  if (!gone) throw new UsageError(`${given} isn't in the library (see: excalideck decks)`);
  writeConfig(config, file);
  out.say(`removed ${gone.kind} ${gone.name}: ${gone.path} (the files are untouched)`);
  return EXIT.OK;
}

function cmdDecks(args) {
  const parsed = parseFlags(args, "decks");
  if (parsed === "help") { out.say(DECKS_USAGE.trimEnd()); return EXIT.OK; }
  if (parsed.positionals.length) throw new UsageError(`\`decks\` takes no argument (got ${parsed.positionals[0]})`);
  const file = configFile();
  const lib = listLibrary(readConfig(file), file);
  if (parsed.values.json === true) { createOutput({ tool: NAME, json: true }).result(lib); return EXIT.OK; }
  if (!lib.groups.length) { out.say(`The library is empty. \`excalideck add <folder>\` adds one (it's kept in ${file}).`); return EXIT.OK; }
  for (const g of lib.groups) {
    out.say(`${g.name}  ${g.kind === "decks" ? "(decks listed on their own)" : g.path}${g.missing ? "  — missing" : ""}`);
    for (const d of g.decks) out.say(`  ${d.id}${d.missing ? "  — missing" : ""}`);
  }
  return EXIT.OK;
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

function cmdConvert(args) {
  const parsed = parseFlags(args, "convert");
  if (parsed === "help") { out.say(CONVERT_HELP.trimEnd()); return EXIT.OK; }
  const given = only(parsed.positionals, "deck", "convert");
  if (given === undefined) throw new UsageError("name the .excalidraw deck to convert");
  const file = resolveDeck(given);
  if (isDeckDir(file)) throw new UsageError(`${given} is already a deck folder`);
  const dir = resolve(parsed.values.out ?? file.replace(/\.excalidraw$/, "") + ".deck");
  if (existsSync(dir) && !isDeckDir(dir)) throw new UsageError(`${relative(process.cwd(), dir)} exists and isn't a deck folder`);
  if (parsed.values.precision != null) setPrecision(parsed.values.precision);
  const { deck, report } = convert(JSON.parse(readFileSync(file, "utf8")));
  writeDeck(dir, deck);
  out.say(`${relative(process.cwd(), dir) || "."}: ${deck.order.length} slides in ${deck.pictures.size} slide files` +
    `, ${report.steps.length} build-up steps, ${report.froms.length} from=, ${report.agenda.length} agenda slides, ${deck.styles.size} styles`);
  if (report.nearMatches.length) {
    out.say(`Look-alikes left for you to merge (same label, different look or size):`);
    for (const g of report.nearMatches.slice(0, 12)) out.say(`  "${g.text}": ${g.uses} uses, ${g.looks.length} looks, ${g.sizes.length} sizes`);
  }
  return EXIT.OK;
}

function cmdExport(args) {
  const parsed = parseFlags(args, "export");
  if (parsed === "help") { out.say(EXPORT_HELP.trimEnd()); return EXIT.OK; }
  const given = only(parsed.positionals, "folder", "export");
  if (given === undefined || !isDeckDir(resolve(given))) throw new UsageError("name a deck folder (one with a deck.exd)");
  const dir = resolve(given), file = resolve(parsed.values.out ?? dir.replace(/\/$/, "").replace(/\.deck$/, "") + ".excalidraw");
  writeFileSync(file, JSON.stringify(toExcalidrawScene(readDeck(dir)), null, 1));
  out.say(relative(process.cwd(), file));
  return EXIT.OK;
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

const USAGES = { serve: SERVE_USAGE, edit: EDIT_USAGE, library: LIBRARY_USAGE, add: ADD_USAGE, remove: REMOVE_USAGE, decks: DECKS_USAGE, new: NEW_USAGE, build: BUILD_USAGE, dev: DEV_USAGE, check: CHECK_USAGE,
  render: RENDER_USAGE, record: RECORD_USAGE, convert: CONVERT_USAGE, export: EXPORT_USAGE, guide: GUIDE_USAGE, busy: BUSY_USAGE, doctor: DOCTOR_USAGE };

/** The guides are the skill's own pages, so there's one text (the docs site's pages are made from them too). */
const GUIDES = { "deck-folders": "deck-folders.md", "good-decks": "good-decks.md" };
function cmdGuide(args) {
  const parsed = parseFlags(args, "guide");
  if (parsed === "help") { out.say(GUIDE_HELP.trimEnd()); return EXIT.OK; }
  const which = only(parsed.positionals, "page", "guide") ?? "deck-folders";
  if (!Object.hasOwn(GUIDES, which)) throw new UsageError(`there's no guide "${which}"; there's \`excalideck guide\` and \`excalideck guide good-decks\``);
  out.say(readFileSync(join(ROOT, "skills", "excalideck", GUIDES[which]), "utf8").trimEnd());
  return EXIT.OK;
}

async function main(argv) {
  const first = argv[0];
  if (first === "-h" || first === "--help" || first === "help") { out.say(HELP.trimEnd()); return EXIT.OK; }
  if (first === "-v" || first === "--version") { out.say(VERSION); return EXIT.OK; }
  const command = first !== undefined && COMMANDS.includes(first) ? first : "serve";
  const args = command === "serve" && first !== "serve" ? argv : argv.slice(1);
  usage = USAGES[command] ?? USAGE;
  switch (command) {
    case "edit": return cmdEdit(args);
    case "library": return cmdLibrary(args);
    case "add": return cmdAdd(args);
    case "remove": return cmdRemove(args);
    case "decks": return cmdDecks(args);
    case "new": return cmdNew(args);
    case "build": return cmdBuild(args);
    case "dev": return cmdDev(args);
    case "check": return cmdCheck(args);
    case "render": return cmdRender(args);
    case "record": return cmdRecord(args);
    case "convert": return cmdConvert(args);
    case "export": return cmdExport(args);
    case "guide": return cmdGuide(args);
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
