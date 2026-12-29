---
title: Make decks with Claude Code
description: Install the excalideck plugin and ask Claude Code for a talk. It plans the story, writes the deck, checks it, looks at it and hands you the command to present it.
---

excalideck ships as a [Claude Code](https://claude.com/claude-code) plugin: a skill that teaches Claude how to plan an
outside-in talk, lay out clean diagrams and check its own work, plus the `excalideck` command.

```bash
claude plugin marketplace add edspencer/excalideck
claude plugin install excalideck@excalideck
```

The plugin puts `excalideck` on Claude's `PATH`, so you don't need the npm package as well.

## Ask for the talk you want

Say what the audience should come away understanding, and use the real names of your components:

> *Make a 7-slide excalideck talk explaining how our checkout service works: start with the customer and the system as
> one box, open it up into its services, follow an order through, then drill into the payments service.*

Claude then:

1. **Agrees the story with you first**: one idea per slide, ordered from the outside in. The system as one box among
   its users and neighbours, then its main parts, then the data and the flows, then one part in detail, then back out.
2. **Writes a short builder script** ([Write decks as code](/decks-as-code/)), with the layout that several slides
   share in one function, so the shapes that persist stay put.
3. **Runs `excalideck build`**, which writes the deck and [checks it](/checking/), and fixes every error and warning.
   It reads the transition report to make sure the right things morph and the drill-downs anchor on the right box.
4. **Renders the slides to PNGs** with `excalideck render` and looks at the contact sheet for spacing, balance and
   arrows crossing labels. This step needs Playwright ([PNGs and video](/render-and-record/)).
5. **Hands you the command**: `excalideck serve talk.excalidraw --open`, or `excalideck dev talk.mjs` to keep editing.

You can carry on from there in plain words: "split slide 4 in two", "make the database violet", "add a slide that
highlights the refund path".

## Changing a deck you have

A [deck folder](/deck-format/) is a small text file per slide, so any agent that can edit files can change one: "on slide
9, make the bottom boxes appear after the others have moved". It doesn't need the plugin. The first line of a new or
converted deck tells it to run `excalideck guide`, which prints [how the files work](/hand-editing/). For an older deck,
tell it to run that yourself, or add the line. Keep the deck open while it works, and each change shows up as it's saved.

## Presenting a drawing you made

The skill works on hand-drawn files too. Point Claude at your `.excalidraw` file and it runs the checker on it,
explains the transition report in plain language, and suggests label fixes where something you meant to morph is
fading out and in instead.

## Your diagrams stay on your machine

The skill, the builder, the checker and the player all run locally. Nothing about the deck is uploaded anywhere by
excalideck. What you type to Claude goes to Claude as usual.
