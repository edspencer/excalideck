# excalideck: working conventions

## Layout

```
player/         the presenter: index.html + player.js (ES module, canvas + rough.js), fonts, vendor
library/        the deck library page (`excalideck library`): a card per deck, which opens it in the editor or presents it.
                previews.js draws the cards' pictures with the player, in a hidden iframe, and keeps them in the browser
editor/         the slide editor (React + Excalidraw), built by `npm run build:editor` into editor/dist. It, the library
                and the player are pages of one app at one address; the last two name their deck as ?deck=<library id>. What can be
                done with an open deck belongs in the editor, not the library
                Components.jsx is the open slide's side of components, DeckComponents.jsx the deck's own page of them
src/store/      how those pages reach decks: index.js says what a store must do, server.js is this machine's decks through
                the local server, browser.js decks kept in the browser (IndexedDB; not used by the CLI). A page never calls an /api/ path itself. test/store-checks.mjs runs on every store
src/scene.js    shared by player and CLI: load .excalidraw → slides, element keys, match() between slides
src/check.js    layout lint + transition report (pure Node). check-diff.js cuts a report down for --slide and --since
src/metrics.js  measured glyph widths for the bundled fonts, so Node can size text without a canvas
src/contract/   files copied from cli-contract (see below) — don't edit them except to re-copy
lib/            the builder library (Deck / Frame)
cli/            the `excalideck` command: main.mjs (parsing + dispatch), serve, server, library (config.json), edit (the
                editor's routes), deck-store (safe writes to a deck folder), media, doctor, paths
skills/         the Claude Code skill (SKILL.md + api.md), the main way people use this. deck-folders.md (how to edit a deck
                folder's .exd files) and good-decks.md are also what `excalideck guide` prints and two docs pages: change them
                here, then run `node website/scripts/guide-pages.mjs`. New decks point to the guide from deck.exd's first line
examples/       snapline/build.mjs → snapline.excalidraw (the demo, a template, and `serve`'s fallback);
                board/build.mjs → board.excalidraw (the topic-board demo);
                snapline-board/build.mjs (Snapline as a five-section talk with a board)
hosted/         the hosted version: the same pages as static files, with decks in the visitor's browser. Built into
                hosted/dist by `npm run build:hosted` (scripts/build-hosted.mjs); hosted/README.md
Dockerfile      `excalideck library /decks` for a home server (website/src/content/docs/home-server.md)
website/        the docs site, excalideck.edspencer.net (Astro + Starlight, its own package; website/README.md)
brand/          the mark, favicons and social cards, all made by brand/generate.mjs (brand/README.md)
```

- `npm test` runs the tests. `npm run build:example && npm run check:example` must stay at 0 errors, 0 warnings.
- The player finds `../src/scene.js` and `../examples/` by relative path. GitHub Pages serves `main` at `/`, and the
  docs site copies the same layout into `website/public/` on every build, so both keep working.
- **The docs site is the reference documentation.** A change to a command, option, tag or builder method updates its
  page under `website/src/content/docs/` in the same PR.
- Matching logic lives only in `src/scene.js`. If the player's behaviour changes, `check` should report it the same way.
- Node built-ins only at runtime. Playwright is a devDependency, and only `render` and `record` use it; they say so
  and exit 1 when it's missing, rather than making it a dependency of the whole tool.
- `claude plugin validate .` checks the plugin and marketplace manifests.

## The CLI contract

excalideck follows [cli-contract](https://github.com/edspencer/cli-contract) **1.0**. `cli-contract.json` lists
every check; `npx cli-conformance` runs them. The reference files in `src/contract/` are copies, translated from
TypeScript to JavaScript because excalideck has no build step. Each keeps a header naming the file and the contract
version it came from. **Fix them upstream first**, then re-copy.

What excalideck does, beyond its own commands:

- `serve` is the foreground name, and bare `excalideck` serves. With no deck named it takes the one `.excalidraw`
  file in the folder; with several it's a usage error; with none it serves the bundled example, so `npx excalideck`
  shows something.
- `--version`/`-v`, `--help`/`-h`, and `<command> --help`. A flag a command can't act on is a usage error (exit 2)
  that names the command that *does* take it.
- Exit codes: the shared table. `serve`'s first stdout line is `excalideck <version>: <url>`, `-q` prints only that.
- `GET /api/health` and `GET /api/busy`, neither needing auth. `~/.excalideck/runtime.json` (0600, atomic) is how
  `busy` finds a running instance; it's removed on a clean exit.
- `busy` and `doctor`, both with `--json`.

### What's left out, and why

- **`service install|uninstall|start|stop|restart|status|logs`.** excalideck is run for a talk and stopped after
  it. A presenter that starts at login would serve a deck nobody is looking at, and `serve` takes under a second
  to start. There is no unit, so `service status`'s exit 4 has nothing to report. If excalideck ever grows a
  reason to run unattended, this is the first thing to add; the contract's `reference/service/` has the code.
- **`update`, for now.** excalideck is published to npm (RELEASING.md), so a global npm install could update itself,
  but the command isn't written yet. `doctor` reports the update check as skipped rather than pretending. Adding it
  means copying the contract's `reference/update/`, then turning on the opt-in `update-*` checks in
  `cli-contract.json`. Until then: `npm install -g excalideck@latest`.
- **`--host`, except on `library`.** Everything listens on 127.0.0.1. `library --host` is for a server in a home lab. It
  has no login, and says so; it refuses any name it wasn't given with `--allow-host` (DNS rebinding). `serve`, `edit`
  and `dev` are for the machine you're at. The player sends nothing anywhere.
- **`busy` is never true.** Presenting holds nothing a restart would lose: the deck is read from disk on each
  request and nothing is written. `busy` answers `{ busy: false, counts: {} }` so scripts can ask every one of
  these tools the same question and get a straight answer.
- **Log rotation and `<home>/logs/`.** There's no service writing a log.

## Writing

Plain, direct, British spelling, short sentences. Say what happens, not what might.
