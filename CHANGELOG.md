# excalideck

## 0.13.0

### Minor Changes

- [#47](https://github.com/edspencer/excalideck/pull/47) [`393e534`](https://github.com/edspencer/excalideck/commit/393e534d634230f0cd805a675efbb795a7dfa947) Thanks [@edspencer](https://github.com/edspencer)! - `excalideck guide` prints how to edit a deck folder's files, written for an agent that has never seen one: the lines, what moves and what fades, how to make something appear after the others have moved, and how to check the result. New and converted decks point to it from the first line of `deck.exd`, and the Claude Code skill now covers deck folders. `excalideck guide good-decks` is a short, optional page on what makes a good deck.

- [#49](https://github.com/edspencer/excalideck/pull/49) [`2d323f5`](https://github.com/edspencer/excalideck/commit/2d323f52109c6cfaa3701d68231153a3943fee3b) Thanks [@edspencer](https://github.com/edspencer)! - A deck that's playing now follows its files wherever you play it. Present in the editor, and a plain `/player/?deck=` link, used to need a refresh to show a change made by an agent or another program; only the library's own Present and `serve` picked it up.
  
  You also keep your place better: the player stays on the slide you were on when slides are added, removed or moved before it. A change that arrives during a transition waits for it to finish, and the "reloaded" message is gone, since an audience could see it.
  
  Each slide's frame in a deck folder's `.excalidraw` export now says which slide file it came from, in `customData`.

### Patch Changes

- [#50](https://github.com/edspencer/excalideck/pull/50) [`9a511bf`](https://github.com/edspencer/excalideck/commit/9a511bf9d84f3ee8f2d4243f301a9d45a9fb07fe) Thanks [@edspencer](https://github.com/edspencer)! - Going between a slide with `drift` and one without, the slow zoom now ends when the slide has arrived, not when its last shape has come in: 0.9 seconds after the key press in a `fade`, 1.15 in a `morph` or `zoom`, times the slide's speed. Before, a `delay` on the new slide stretched the zoom, so its first shapes came in while the picture was still moving.

## 0.12.0

### Minor Changes

- [#45](https://github.com/edspencer/excalideck/pull/45) [`ea7810f`](https://github.com/edspencer/excalideck/commit/ea7810fd8c3201dc38bb948caf924a1e73aa295d) Thanks [@edspencer](https://github.com/edspencer)! - Editor: the deck's components have a page of their own, opened from the bottom of the slide list. It shows each one and every slide it's on, and it's where you edit, rename, place and delete them. Things drawn alike on three slides or more are suggested there, in place of Find repeats; one you dismiss stays dismissed in that deck. Point at a component and the slides that use it are marked in the slide list.
  
  Changing one copy (its size, colour or words) now says that only that copy changed, and offers to change the component instead. A copy's own size is listed and can be reset. When a component or a copy changes size, the arrows joined to it still meet its edge. And making a component from repeats no longer fails on some decks with a built-in agenda.
  
  Dismissing a suggestion adds a `dismissed` line to `deck.exd`, which 0.11 and earlier can't read.

## 0.11.0

### Minor Changes

- [#44](https://github.com/edspencer/excalideck/pull/44) [`d3907e9`](https://github.com/edspencer/excalideck/commit/d3907e94edab3fa0665b2efd4be49e8d21d910f1) Thanks [@edspencer](https://github.com/edspencer)! - The agenda can have its own background colour (`background #1d3a5f`) and a footer line (`footer "Questions any time"`), set on the agenda page or in `deck.exd`. Text and marks change to stay readable on any background. On Camera board, the card the camera is on lights up in the walk-through, and "Next" sits on a pill, so it can be read on any picture. A card in full colour has a darker strip behind its title and a backing behind its number, for the same reason.

- [#42](https://github.com/edspencer/excalideck/pull/42) [`50e6392`](https://github.com/edspencer/excalideck/commit/50e63922aa1dd2cbeff33486defd6a41780f931f) Thanks [@edspencer](https://github.com/edspencer)! - The library is a page of your decks: a card each, with a picture of its first slide, how many slides it has and when it last changed. Click one to edit it, or press **Present** on it. It no longer opens a deck itself, beside a slide list much like the editor's. In the editor, the deck's name is now a menu to switch to another deck or export this one. Old `/library/?deck=<id>` links still work: they open the deck in the editor, or present it if it's an `.excalidraw` file.

## 0.10.1

### Patch Changes

- [#40](https://github.com/edspencer/excalideck/pull/40) [`aa08476`](https://github.com/edspencer/excalideck/commit/aa08476ed484c5647cca7f4aa6ea0c8fcbb0e3b8) Thanks [@edspencer](https://github.com/edspencer)! - `render` works on a deck whose first slide is not a whole number of pixels wide or high, as slides drawn by hand often are. It used to stop with an error.

## 0.10.0

### Minor Changes

- [#37](https://github.com/edspencer/excalideck/pull/37) [`4b8b2f3`](https://github.com/edspencer/excalideck/commit/4b8b2f31f26a0599284769f65c75f0a6f55fd130) Thanks [@edspencer](https://github.com/edspencer)! - `excalideck library --host <address>` puts the library on your network, for a server at home, and `--allow-host <names>` (or `EXCALIDECK_ALLOW_HOST`) lists the names it answers to. There's no login. It still listens on 127.0.0.1 only unless told otherwise. The repo has a `Dockerfile` for it, with the decks in one mounted folder.

- [#39](https://github.com/edspencer/excalideck/pull/39) [`b170b42`](https://github.com/edspencer/excalideck/commit/b170b4288184286f8f9ef37521a0fc39e30430f0) Thanks [@edspencer](https://github.com/edspencer)! - The library's new **New** button makes a deck in one of your library's folders and opens it in the editor. It never replaces anything that's there.

## 0.9.0

### Minor Changes

- [#34](https://github.com/edspencer/excalideck/pull/34) [`0968a12`](https://github.com/edspencer/excalideck/commit/0968a12d2a134b398ba5b0697120823a685d5bad) Thanks [@edspencer](https://github.com/edspencer)! - The library's new **⋯** menu exports a deck, as a `.zip` of its deck folder or as one `.excalidraw` file.

- [#28](https://github.com/edspencer/excalideck/pull/28) [`c778af4`](https://github.com/edspencer/excalideck/commit/c778af40f5ac44b49592c0a6c28a5f8bfcb83899) Thanks [@edspencer](https://github.com/edspencer)! - The library, the slide editor and Present are one app at one address. **Edit** in the library opens the editor in the same tab, at `/editor/?deck=<id>`, and an arrow at the top left saves and goes back. It used to start a server on a new port for each deck, so the editor's settings and its backup of unsaved work were lost whenever the port changed. `excalideck edit <deck>` runs the same app on that one deck. Links work through a local proxy at any `.localhost` name, and a running library now refuses requests under any other name, so a website can't read your decks through DNS rebinding. `excalideck library -o` opens the library page.

### Patch Changes

- [#32](https://github.com/edspencer/excalideck/pull/32) [`f5402a2`](https://github.com/edspencer/excalideck/commit/f5402a232b8739ead9e9dd825a3185c7f5df955c) Thanks [@edspencer](https://github.com/edspencer)! - Editor: a picture dropped, pasted or placed on a slide is stored in the deck's `images/`. Before, the slide was saved without it, and the picture was gone after a reload. An SVG is stored as a PNG.

- [#35](https://github.com/edspencer/excalideck/pull/35) [`d75b899`](https://github.com/edspencer/excalideck/commit/d75b8993130aaf16bbf9749cbcd21a9c5e02b8c8) Thanks [@edspencer](https://github.com/edspencer)! - The slide editor no longer asks a public server (esm.sh) for fonts it doesn't carry, such as the Chinese, Japanese and Korean one. Those characters are drawn in a system font.

## 0.8.0

### Minor Changes

- [#21](https://github.com/edspencer/excalideck/pull/21) [`a5f15d4`](https://github.com/edspencer/excalideck/commit/a5f15d42b5f1a449e59897adf29e3d8f838fc52d) Thanks [@edspencer](https://github.com/edspencer)! - Experimental: a deck can be a folder of text files, one per slide, instead of one `.excalidraw` file. Build-up steps
  say only what changes, repeated looks are named once, and the agenda's slides are made from the board with a camera.
  `excalideck convert` writes a folder from an `.excalidraw` deck and `excalideck export` writes it back; `serve`,
  `check`, `render` and `record` take a folder too. The player now exposes `__deck.timeline(from, to)` for tests.

- [#20](https://github.com/edspencer/excalideck/pull/20) [`0b70d08`](https://github.com/edspencer/excalideck/commit/0b70d08dca104f874816f2c654998e540f2937c9) Thanks [@edspencer](https://github.com/edspencer)! - Time each entrance yourself with `delay`: milliseconds from when a slide's new shapes start to come in, scaled by its
  speed, in place of the automatic stagger. Bullets half a second apart with a second between groups are `0, 500,
  1000`, then `2000, 2500`. It's an option on `box()`, `text()`, `image()` and `arrow()`, and
  `customData.excalideck.delay` in the file. An arrow never arrives before the shapes it joins, and in a `zoom` a delayed
  shape waits for the camera to stop, then appears in place. `excalideck check` warns about a delay that isn't a number, 0 or
  more, which the player ignores.

- [#26](https://github.com/edspencer/excalideck/pull/26) [`5381d73`](https://github.com/edspencer/excalideck/commit/5381d73a29f4398f88b2be66c3bf5e3624df863f) Thanks [@edspencer](https://github.com/edspencer)! - Experimental: `excalideck edit <deck>` opens a slide editor in the browser. It's Excalidraw, one slide at a time, with
  the slide list, build-up steps, agenda styles, reusable components and Present around it. Every change is saved into
  the deck folder's text files, and changes an agent makes to those files show up as you work. An `.excalidraw` deck is
  converted to a folder beside it first; the file itself is never changed.
  
  The library lists deck folders next to `.excalidraw` files, and **Edit** opens either in the editor.

### Patch Changes

- [#20](https://github.com/edspencer/excalideck/pull/20) [`0b70d08`](https://github.com/edspencer/excalideck/commit/0b70d08dca104f874816f2c654998e540f2937c9) Thanks [@edspencer](https://github.com/edspencer)! - Ellipses with a solid outline and a solid fill are filled again. The player filled every shape with the even-odd rule,
  and rough.js draws that fill as two overlapping loops, so it cancelled itself out. It now uses rough.js's own rule, as
  Excalidraw does: even-odd only for lines, curves and paths, so a closed line that crosses itself keeps its holes.

## 0.7.0

### Minor Changes

- [#17](https://github.com/edspencer/excalideck/pull/17) [`69402de`](https://github.com/edspencer/excalideck/commit/69402de097cfb6d66e94f20bbd4013246695ddcf) Thanks [@edspencer](https://github.com/edspencer)! - The library's sidebar is now the deck's overview: its slides from top to bottom as a tree, in four views (outline,
  filmstrip, rows and strips, section map) that the icons at the bottom or ⌥1–⌥4 switch between. Click a slide to go
  there. The deck chooser is a page below it: click the deck's name. The tree comes from two new fields in a frame's
  `customData.excalideck`, which excalideck never infers: `depth` indents a slide, and `series` links consecutive
  slides that build one picture. `deck.frame()` and the board's slides take both as options, and `check` warns about a
  series that starts again and about values it can't use.

## 0.6.1

### Patch Changes

- [#15](https://github.com/edspencer/excalideck/pull/15) [`b643552`](https://github.com/edspencer/excalideck/commit/b6435521165affac81f510dadc81f72779baa945) Thanks [@edspencer](https://github.com/edspencer)! - A label that changes its alignment as its shape morphs, like a box's centred label becoming a region's top-left one
  in a drill-down, now moves smoothly from the start. Before, it showed at its new place for the first moments of the
  transition, jumped back to its old place, then moved.

## 0.6.0

### Minor Changes

- [#13](https://github.com/edspencer/excalideck/pull/13) [`4746cee`](https://github.com/edspencer/excalideck/commit/4746cee1247fd957ba4a579eb1d1b6412011da4e) Thanks [@edspencer](https://github.com/edspencer)! - A deck library. `excalideck library` serves one page listing every deck you have, with a picker down the right like
  Localidraw's, and presents whichever you pick. The decks come from `~/.excalideck/config.json`: folders (every
  `.excalidraw` file under them) and single decks, which `excalideck add`, `remove` and `decks` manage.

## 0.5.0

### Minor Changes

- [`7259a22`](https://github.com/edspencer/excalideck/commit/7259a229b274e4b68fc8f821512f8258870bd172) Thanks [@edspencer](https://github.com/edspencer)! - A heavy display font: Lilita One, one of Excalidraw's own fonts, is now bundled with the player. Use it with
  `font: "lilita"` on a deck, on a board (for its title and card labels), or on a single `text()` or `box()`.

- [`e50890e`](https://github.com/edspencer/excalideck/commit/e50890e976b182aa787b243b490139f573e56d0c) Thanks [@edspencer](https://github.com/edspencer)! - `speed` takes `"normal"` and numbers as well as `"slow"` and `"fast"`. `speed: "normal"` gives a board move the usual
  speed instead of the board's slow default, and `speed: 0.8` multiplies a transition's length by 0.8. In a hand-made
  deck the tags are `[normal]` and `[speed=0.8]`, and `excalideck check` shows any speed that isn't the usual one.
  
  `board.tour()` now passes its options (`speed`, `transition`, `appear`, `drift`, `mark`) to every slide it adds,
  including the closing overview. Before, the focus slides only got `mark` and the closing overview got nothing.
  `name` and `at` still go to the first slide only.

## 0.4.0

### Minor Changes

- [#7](https://github.com/edspencer/excalideck/pull/7) [`2531303`](https://github.com/edspencer/excalideck/commit/25313034ed6c3823b8eac96282d7c08fdaacbfc3) Thanks [@edspencer](https://github.com/edspencer)! - Boards can now sit on a white deck (`background: "none"`, with text and outlines that turn dark to suit), and topic
  cards can be a picture, words, or both. Photo cards get a clean square style (`cards: "clean"`, the default when any
  topic has a picture) and a soft dark band behind their words, and `outline` sets the card outline colour. In the
  player, when a slide has a full-slide background, the bars around it in a window that isn't 16:9 take its colour and
  grid instead of showing white. `box()` takes `round: false` for square corners, `roughness`, and an empty label.

## 0.3.0

### Minor Changes

- [#5](https://github.com/edspencer/excalideck/pull/5) [`fd793ec`](https://github.com/edspencer/excalideck/commit/fd793ecf3811e778c8156f20bc65bd1e555123e9) Thanks [@edspencer](https://github.com/edspencer)! - Topic boards: `deck.board()` makes an agenda of topic cards that start grey, turn to colour as you cover them, and
  that the camera moves between, for opening a talk and coming back to between sections. It's built from new pieces
  you can use anywhere: a `view` frame option (a camera inside one slide), a `drift` tag and option (a slow camera
  push-in while a slide is up; D toggles it), `f.background()` with an optional grid, `f.image()` with greyscale
  `saturation`, and `key` and `order` options for matching shapes by name and choosing when they arrive. The player
  now clips each slide to its frame, as Excalidraw does, and brings a full-slide background in before everything else.
  
  `mark: false` on a board's `focus()`, `zoom()` or `tour()` previews a card without marking it covered. A new example,
  `examples/snapline-board`, tells the Snapline demo as a five-section talk that comes back to the board between
  sections.
  
  The player no longer shimmers when shapes scale: a shape that's only moving and scaling (in a camera move, a zoom
  or a pop) is drawn once and scaled, so its hand-drawn wobble stays put instead of being redrawn on every frame.
  I turns the slide counter in the corner on and off (remembered between visits, or `?nohud` in the URL), and
  `excalideck record` leaves it out of videos.

## 0.2.1

### Patch Changes

- [#3](https://github.com/edspencer/excalideck/pull/3) [`caf1693`](https://github.com/edspencer/excalideck/commit/caf1693645cef4cb13faa6d8fea583deb02d2eb1) Thanks [@edspencer](https://github.com/edspencer)! - excalideck has a website, with the docs and the live player: https://excalideck.edspencer.net. `excalideck --help`
  links to it.

## 0.2.0

### Minor Changes

- [#1](https://github.com/edspencer/excalideck/pull/1) [`6b095df`](https://github.com/edspencer/excalideck/commit/6b095dfb2014b3ee34d3344cc935c45b1f33b087) Thanks [@edspencer](https://github.com/edspencer)! - **excalideck is on npm.** Install it with `npm install -g excalideck`, or try it with `npx excalideck`, which serves
  the bundled example deck. Every release is published from GitHub Actions with a provenance attestation. Installs from
  a checkout and the Claude Code plugin work as before.

## 0.1.0

The first version, never published to npm: installed from a checkout or as the Claude Code plugin.

- Present a `.excalidraw` file as a slide deck, one frame per slide, with shapes morphing between slides: they move,
  zoom open into the region with the same name, draw themselves in and clone out, and arrows stay attached.
- A builder library (`excalideck`) that sizes boxes to their labels and binds arrows, and a layout checker
  (`excalideck check`) that reports overlaps, labels that don't fit, arrows through boxes and what each transition
  will do.
- `excalideck new`, `build`, `dev`, `serve`, `render`, `record`, `doctor` and `busy`, following Ed's CLI contract 1.0.
- A Claude Code plugin with a skill for planning and building decks.
