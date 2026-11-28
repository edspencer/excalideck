# Contributing

Issues and pull requests are welcome.

```sh
npm install          # Playwright and the conformance runner are devDependencies
npm test
npm run build:example && npm run check:example   # must stay at 0 errors, 0 warnings
npx cli-conformance  # the CLI contract, checked from the outside
```

[AGENTS.md](AGENTS.md) is the working guide: what lives where, the rules the code follows, and which parts of
[the CLI contract](https://github.com/edspencer/cli-contract) excalideck leaves out and why. Read it before
changing anything under `cli/` or `src/contract/`.

A few things worth knowing:

- **Runtime code uses Node built-ins only.** Playwright is a devDependency, and only `render` and `record` touch it.
- **`src/contract/` is copied from cli-contract**, translated to JavaScript. Fix those upstream first, then re-copy.
- **Matching logic lives only in `src/scene.js`**, so the player and `excalideck check` can never disagree.
- To regenerate the README's media: `node bin/excalideck record examples/snapline/snapline.excalidraw --out /tmp/s.webm`,
  then cut GIFs with ffmpeg at the timestamps it prints.
