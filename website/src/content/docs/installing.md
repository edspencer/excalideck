---
title: Installing and updating
description: Install excalideck from npm, as a Claude Code plugin or from a checkout, and how to update each.
---

excalideck needs [Node.js](https://nodejs.org) 20.6 or later, and nothing else. `render` and `record` also need
Playwright ([PNGs and video](/render-and-record/)).

| How | Install | Update |
|---|---|---|
| npm, globally | `npm install -g excalideck` | `npm install -g excalideck@latest` |
| Without installing | `npx excalideck` | `npx excalideck@latest` |
| Claude Code plugin | `claude plugin marketplace add edspencer/excalideck`, then `claude plugin install excalideck@excalideck` | `claude plugin marketplace update excalideck`, then `claude plugin update excalideck@excalideck` |
| From a checkout | `git clone https://github.com/edspencer/excalideck && cd excalideck && npm link` | `git pull` |

The plugin puts `excalideck` on Claude Code's `PATH`, so you don't need the npm package as well if that's the only
place you use it. To use the builder library in your own project, add it there: `npm install excalideck`.

Each release is published to npm from GitHub Actions with a
[provenance attestation](https://docs.npmjs.com/generating-provenance-statements), and its changes are in the
[changelog](https://github.com/edspencer/excalideck/blob/main/CHANGELOG.md).

## Is it working?

```sh
excalideck doctor
```

One line per check, with a fix under any that fail: the Node version, how it's installed, the player's files, whether
Playwright is there, and whether one is already serving.

There's no `excalideck update` command yet; use the commands in the table above.
