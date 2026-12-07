---
title: Your deck library
description: Every deck you have in one page, with a picker down the right, from folders and files listed in ~/.excalideck/config.json.
---

`excalideck serve` presents one deck, which is what you want when you share a talk. `excalideck library` is for the
rest of the time: one page listing every deck you have, wherever it lives, with a picker down the right. It works
like Localidraw's canvas picker, and its config file has the same shape.

```sh
excalideck add ~/code/diagrams                       # a folder: every .excalidraw file under it
excalideck add "~/talks/intro/Intro.excalidraw"      # one deck
excalideck library -o
```

Click a deck to present it on the left. It's the same player as `serve`, with the same keys and the same live
reload. The page's link, `/library/?deck=<id>`, opens that deck again. **Present ↗** opens it on its own, full
window, with no picker. <kbd>\\</kbd> shows or hides the picker, and <kbd>/</kbd> finds a deck by name.

## The config file

The library is `~/.excalideck/config.json` (or `$EXCALIDECK_HOME/config.json`). `add` and `remove` edit it, and you
can edit it by hand:

```json
{
  "folders": [
    { "path": "/Users/you/code/diagrams", "name": "diagrams" }
  ],
  "decks": [
    { "path": "/Users/you/talks/intro/Intro.excalidraw", "name": "intro" }
  ]
}
```

- A **folder** brings in every `.excalidraw` file under it, sorted by name, with sub-folders as headings. It skips
  dot-folders (so Localidraw's `.localidraw/trash` stays out), dotfiles and `node_modules`.
- A **deck** is one file, so a library can gather decks from several repos.
- `name` is letters, digits, `-` and `_`. Left out, it's the folder or file name. It's the first part of each deck's
  id: `diagrams/aem/Asset Priming.excalidraw`, or `intro` for a deck listed on its own.
- A path that isn't there any more stays listed, marked missing.

A running library reads the config on every request, so a change shows up in the picker within a few seconds.

## Commands

| Command | |
|---|---|
| `library` | serve the library page |
| `library <folder>…` | a library of just those folders, for this run. The config isn't read or changed |
| `add <folder\|deck> [--name <name>]` | put a folder or a deck in the library |
| `remove <name\|path>` | take it out again. The files stay where they are |
| `decks [--json]` | list the library, with each deck's id |

The server only hands out files the library names: a listed deck, or an `.excalidraw` file inside a listed folder.
Like `serve`, it listens on 127.0.0.1 only.

## Editing

The library is read-only for now. Editing a deck in place, from the same page, is planned: the picker stays, and
the player on the left gives way to an editor for the same deck id.
