---
title: Your deck library
description: Every deck you have in one page, with a picker down the right, from folders and files listed in ~/.excalideck/config.json.
---

`excalideck serve` presents one deck, which is what you want when you share a talk. `excalideck library` is for the
rest of the time: one page with every deck you have, wherever it lives. The deck you're on plays on the left, and
its overview runs down the right. The deck chooser, which works like Localidraw's canvas picker, is a page below the
overview. Its config file has the same shape as Localidraw's.

```sh
excalideck add ~/code/diagrams                       # a folder: every deck under it
excalideck add "~/talks/intro/Intro.excalidraw"      # one deck
excalideck library -o
```

Click the deck's name at the top of the sidebar to get to the chooser, then click a deck to present it on the left.
It's the same player as `serve`, with the same keys and the same live reload. The page's link,
`/library/?deck=<id>`, opens that deck again. **▶** presents it on its own, full window, with no sidebar,
and **Edit** opens it in the [slide editor](/editor/), in the same tab.
<kbd>\\</kbd> shows or hides the sidebar, and <kbd>/</kbd> finds a deck by name.

**New**, above the list of decks, makes a [deck folder](/deck-format/) with one empty slide and opens it in the editor. It goes
in one of the library's folders, and you choose which if there are several. With no folder in the library there's
nowhere to put it, so there's no button: `excalideck add <folder>` first.

The **⋯** menu exports the deck: as a `.zip` of its deck folder, which is the whole deck, or as one `.excalidraw` file to
open in Excalidraw. A deck that is an `.excalidraw` file already only has the second.

## The overview

The overview is the deck's slides from top to bottom, nested like the slide sorter in Keynote or Google Slides:
an agenda, then each section's divider, then its slides. Click a slide to go there; the slide on screen is
highlighted, and its part of the tree opens as you present. The carets open and close the rest.

Four views show the same tree. The icons at the bottom right switch between them, and so do <kbd>⌥1</kbd> to
<kbd>⌥4</kbd> (Excalidraw's own number keys pick its tools, hence the <kbd>⌥</kbd>). The library remembers the last
one you used.

| View | |
|---|---|
| Outline | titles only, as a tree. The tersest, and the quickest to scan |
| Filmstrip | a thumbnail per slide, indented like Keynote's. A series is a stack of cards until you open it |
| Rows and strips | the tree with a small thumbnail per row. A series is one row with a strip of its steps, so you see the picture build |
| Section map | the whole deck on one screen: a card per top-level slide, a grid of tiny thumbnails in each, series underlined |

### Nesting and series

The tree comes from two fields in each frame's `customData.excalideck`. excalideck infers neither of them from titles
or numbers. The deck's author says what the structure is, by hand or by having an agent write it.

```json
{ "depth": 2, "series": "checkout-flow" }
```

- **`depth`** (0 if left out) indents a slide. Its parent is the nearest slide above it with a smaller depth, so 0
  for an agenda, 1 for a section divider and 2 for the section's slides makes a three-level tree.
- **`series`** links consecutive slides with the same id into one series, such as five slides that build up one
  picture. In the overview a series is one node, at its first slide's depth, with the steps inside it. A series is
  one run: the same id further on starts a second series, and [`check`](/checking/) warns about it.

From the builder, they're the `depth` and `series` options of [`deck.frame()`](/reference/builder-api/#deckframetitle-options).
Excalidraw keeps `customData` but has no menu for it, so in a file drawn by hand you add them by editing the JSON.

In the section map, a card is named after its top slide. When that title repeats on another card, as an agenda
does when you come back to it before each section, the card takes its first child's title instead, and the repeat
is drawn faded.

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

- A **folder** brings in every deck under it, each `.excalidraw` file and each [deck folder](/deck-format/), sorted by name, with sub-folders as headings. It skips
  dot-folders (so Localidraw's `.localidraw/trash` stays out), dotfiles and `node_modules`.
- A **deck** is one file or one deck folder, so a library can gather decks from several repos.
- `name` is letters, digits, `-` and `_`. Left out, it's the folder or file name. It's the first part of each deck's
  id: `diagrams/apps/Road Map.excalidraw`, or `intro` for a deck listed on its own.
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

The server only hands out decks the library names: a listed deck, or an `.excalidraw` file or deck folder inside a
listed folder. It listens on 127.0.0.1 only, unless you [put it on your network](/home-server/).

The library, the editor and the player are pages at one address, and each names its deck in the link:
`/library/?deck=<id>`, `/editor/?deck=<id>` and `/player/?deck=<id>`. They work through a local proxy too, at any name
under `.localhost`, such as `https://excalideck.localhost`. Any other name is refused unless you give it with
`--allow-host`, so a website can't point its own name at your machine to read your decks.

## Editing

**Edit** opens the deck in the [slide editor](/editor/). A deck folder opens as it is. A `.excalidraw` file is offered a
conversion to a deck folder beside it first, and that folder then shows up in the library too. If the file was listed
on its own, the folder is added to the config beside it.

The arrow at the top left of the editor saves and goes back to the library, on the same deck. <kbd>Cmd</kbd>-click
**Edit** to open the editor in a new tab.
