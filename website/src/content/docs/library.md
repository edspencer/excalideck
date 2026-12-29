---
title: Your deck library
description: Every deck you have on one page, as cards you click to edit or present, from folders and files listed in ~/.excalideck/config.json.
---

`excalideck serve` presents one deck, which is what you want when you share a talk. `excalideck library` is for the
rest of the time: one page with every deck you have, wherever it lives. Each is a card with a picture of its first slide,
how many slides it has and when it last changed.

```sh
excalideck add ~/code/diagrams                       # a folder: every deck under it
excalideck add "~/talks/intro/Intro.excalidraw"      # one deck
excalideck library -o
```

- **Click a deck** to open it in the [slide editor](/editor/). The editor's back arrow comes back here, and the menu on
  the deck's name goes straight to another deck.
- **Present**, on the card, starts the talk over the page, in the same player and with the same keys as `serve`.
  <kbd>Esc</kbd> comes back.
- **New deck** makes a [deck folder](/deck-format/) with one empty slide and opens it in the editor. It goes in one of the
  library's folders, and you choose which if there are several. With no folder in the library there's nowhere to put it,
  so there's no button: `excalideck add <folder>` first.
- **⋯** exports the deck: as a `.zip` of its deck folder, which is the whole deck, or as one `.excalidraw` file to open in
  Excalidraw.
- <kbd>/</kbd> finds a deck by name.

Decks are grouped by folder, the latest changed first.

## Single files

A deck that is one `.excalidraw` file says **Single file**. It plays like any other, so clicking it presents it. The editor
works on deck folders, so **Convert to edit** offers to make one beside the file, which then shows up in the library too.
The file itself isn't changed, and the two don't follow each other afterwards. If the file was listed on its own, the
folder is added to the config beside it.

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

- A **folder** brings in every deck under it, each `.excalidraw` file and each [deck folder](/deck-format/), including in sub-folders. It skips
  dot-folders (so Localidraw's `.localidraw/trash` stays out), dotfiles and `node_modules`.
- A **deck** is one file or one deck folder, so a library can gather decks from several repos.
- `name` is letters, digits, `-` and `_`. Left out, it's the folder or file name. It's the first part of each deck's
  id: `diagrams/apps/Road Map.excalidraw`, or `intro` for a deck listed on its own.
- A path that isn't there any more stays listed, marked missing.

A running library reads the config on every request, so a change shows up on the page within a few seconds.

## Commands

| Command | |
|---|---|
| `library` | serve the library page |
| `library <folder>…` | a library of just those folders, for this run. The config isn't read or changed |
| `add <folder\|deck> [--name <name>]` | put a folder or a deck in the library |
| `remove <name\|path>` | take it out again. The files stay where they are |
| `decks [--json]` | list the library, with each deck's id |

The server only hands out decks the library names: a listed deck, or an `.excalidraw` file or deck folder inside a
listed folder. It listens on 127.0.0.1 only, unless you [put it on your network](/home-server/).

The library, the editor and the player are pages at one address. A deck's own links are `/editor/?deck=<id>` and
`/player/?deck=<id>`. They work through a local proxy too, at any name
under `.localhost`, such as `https://excalideck.localhost`. Any other name is refused unless you give it with
`--allow-host`, so a website can't point its own name at your machine to read your decks.
