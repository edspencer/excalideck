---
title: Editing a deck by hand
description: A short guide for an agent (or a person) changing a deck folder's text files directly, alongside the slide editor or without it.
---

A deck folder is plain text, so an agent can edit it with ordinary file tools while someone has it open in the
[slide editor](/editor/). The editor picks the change up as soon as the file is written. This page is the short
version of [the deck format](/deck-format/), with the rules that keep a hand edit safe.

## Where things are

| To change | Edit |
| --- | --- |
| a slide's shapes, words, places | `slides/<slide>.exd` |
| the order of slides, sections, the agenda's style and cards | `deck.exd` |
| a look used on many shapes, or every copy of a component | `styles.exd` |
| a picture | add the file to `images/`, then name it (`image pic 100,100 400x300 file=photo.png`, or `picture=photo.png` on a section line) |

Leave `seeds.exd` alone. It only keeps a converted deck's hand-drawn wobble.

## Rules

1. **Never change or reuse an id.** The id (the second word on a line) is how slides morph into each other and how
   the editor finds a shape again. Add new shapes with new ids made of letters, digits and `-`.
2. **Write only what differs.** A line names its kind, id, label, place and size, then only the settings that
   aren't the default: `rect api "API" 600,400 160x80 fill="#ffc9c9"`.
3. **A step says only what changes.** Under `step`, use `+ <line>` to add, `~ <id> <fields>` to change and `- <id>`
   to remove. Don't copy the picture into the step.
4. **A copy of a component is one line.** `use card c2 600,600` places it. Change one of its parts on the `use`
   line (`body.text="Other"`) or in a step (`~ c2.body fill=#ffc9c9`). Move a whole copy in a step with
   `~ c2 700,600`. To change every copy, edit the component in `styles.exd`.
5. **Keep the comments.** Lines starting with `#` are kept above the line they're on, by you and by the editor.
6. **Small writes.** Change only the lines you mean to change, and write each file in one go. The editor merges a
   change to the files with an unsaved change of its own when they touch different lines or fields. When both
   change the same field, the editor asks the person which one to keep.

## Check your work

```sh
excalideck check talk.deck       # a broken line, an unknown id or a box off the slide shows up here
excalideck talk.deck             # present it
```

`check` reads the deck the way the player does: if a line can't be understood, it says which file and which line.
The editor shows the same error in a banner and keeps the last good picture on screen until the file is fixed.

## A worked example

Add a database to the second step of `slides/flow.exd`, below the API, and move the API to make room:

```diff
 step "Flow, with a database"
+ + rect db "DB" 1000,400 160x80 ^api
+ ~ api 700,400
```

`^api` puts the new box just above `api` in the drawing order. Run `excalideck check`, and the slide in the editor
updates as soon as the file is saved.
