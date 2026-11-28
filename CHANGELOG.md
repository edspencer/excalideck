# excalideck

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
