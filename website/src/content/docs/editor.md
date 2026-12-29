---
title: Edit a deck in the slide editor
description: Open a deck folder in the browser and edit it one slide at a time in Excalidraw, with the slide list, build-up steps, the agenda, components and Present, saving into the deck's text files as you go.
---

:::caution[Experimental]
The slide editor and the [deck format](/deck-format/) it edits are new and may still change.
:::

The slide editor is Excalidraw with a deck around it. The slides are listed on the left, one slide is open on the
canvas, and the inspector is on the right. Every change is saved into the deck's [text files](/deck-format/) as you
make it, so there's no Save button and nothing to export. A change that someone else makes to the files, whether an
agent, `git pull` or a second editor, shows up in place.

```sh
excalideck edit talk.deck            # a deck folder
excalideck edit talk.excalidraw      # an .excalidraw deck: offers to convert it to talk.deck/ first
```

It opens on `http://127.0.0.1:5190/`, as a [library](/library/) of that one deck. Given an `.excalidraw` file, the editor offers to convert it into a deck folder
beside it. Every number and every shape's wobble is kept, so the deck looks and moves the same, and the
`.excalidraw` file itself is never changed. With `excalideck library` running, you don't need the command:
click a deck there. The arrow at the top left goes back to all your decks. The deck's name beside it is a menu: switch to
another deck, or export this one.

## The slide list

The list shows the agenda, then each section and its slides, as the deck will play. A number beside a slide
counts its build-up steps. Four views at the bottom show the same list: Outline, Filmstrip, Rows and strips, and
Section map.

Click a slide to open it. The keyboard stays in the list, so <kbd>↑</kbd> and <kbd>↓</kbd> move through it,
<kbd>Enter</kbd> renames, <kbd>Delete</kbd> deletes, and <kbd>Tab</kbd> and <kbd>Shift</kbd>+<kbd>Tab</kbd> indent.
Excalidraw's tool keys (<kbd>R</kbd> for a rectangle, <kbd>T</kbd> for text and so on) go straight to the canvas.
Drag slides to reorder them. Right-click one, or press <kbd>Shift</kbd>+<kbd>F10</kbd>, for the rest: a new slide
(<kbd>Shift</kbd>+<kbd>Cmd</kbd>+<kbd>N</kbd>), duplicate (<kbd>Cmd</kbd>+<kbd>D</kbd>), and a new section above it.

### Nesting and series

In an `.excalidraw` deck, how slides nest comes from two fields in each frame's `customData.excalideck`. excalideck infers neither of them from titles
or numbers. The deck's author says what the structure is, by hand or by having an agent write it.

```json
{ "depth": 2, "series": "checkout-flow" }
```

- **`depth`** (0 if left out) indents a slide. Its parent is the nearest slide above it with a smaller depth, so 0
  for an agenda, 1 for a section divider and 2 for the section's slides makes a three-level tree.
- **`series`** links consecutive slides with the same id into one series, such as five slides that build up one
  picture. In the slide list a series is one slide, at its first slide's depth, with the steps inside it. A series is
  one run: the same id further on starts a second series, and [`check`](/checking/) warns about it.

From the builder, they're the `depth` and `series` options of [`deck.frame()`](/reference/builder-api/#deckframetitle-options).
Excalidraw keeps `customData` but has no menu for it, so in a file drawn by hand you add them by editing the JSON.

They're kept when the deck is converted, as the indents and the `series` of its [`deck.exd`](/deck-format/).

## Drawing on a slide

The canvas is Excalidraw, with its tools, shortcuts and styles. The white page is the slide; anything you leave
outside it is cut off. Pasting shapes from another slide keeps their names, so they morph between the two slides.

**Build-up steps.** **Add build step** under the canvas adds a step after the one you're on. Each step is the step
before plus what you change on it. When you change something that's also on the next steps, the bar under the canvas
asks whether to change it on this step only or on all of them.

**The inspector.** **Style** holds Excalidraw's own colour, stroke and text settings for what you've selected.
**Animate** sets how the slide arrives (morph, fade, zoom, its speed) and in what order its shapes come in.
**Components** is described [below](#components). The button at the top right hides the inspector. On a narrow
window it floats over the canvas, and Excalidraw moves its style settings behind a palette button under the canvas.

**Undo.** <kbd>Cmd</kbd>+<kbd>Z</kbd>, or the arrows at the top, undo your changes to the deck one at a time: a shape
moved, a slide deleted, a component made. Undo lasts until you reload the page, and it never undoes someone else's
change to the files.

## The agenda

Click **Agenda** at the top of the list. The page shows the agenda as it will look and lets you pick its style:
Camera board, One by one, Spotlight, Route, Cards, or a board you drew yourself. Under the style you can set
**Walk through the agenda** (each item gets its own press before the first section) and when to **return** to the
agenda between sections. **Background** changes the agenda's colour, and its text and marks change to stay readable;
**Reset** goes back to the style's own. **Footer** is a line of text under the whole agenda. A board you drew yourself
has neither, as you draw them. **Play** runs it on the page.

Click a card for its own settings: its title, whether it gets its own press, its **picture** (one of its slides, an
image, none, or **Upload…** for a new image, which goes into the deck's `images/`), whether to come back to the agenda
after it, and whether to skip the section when presenting. **Section** adds one, and a section can be taken off the
agenda without deleting its slides.

## Components

A component is a group of shapes that you can place on many slides. Change the component and every copy follows.

**The deck's components** are at the bottom of the slide list. Click **Components** for their page: a picture of each,
how many copies it has, and, once you pick one, every slide it's on (click one to go there). **Edit component**, **Rename**,
**Place a copy** and **Delete** are there too, and **New component** starts one from a name. With four or more, the
bottom of the list shows their pictures: click one to open it, or drag it onto the slide.

Point at a component, anywhere, and the slides that use it are marked in the slide list. A number on a closed section
says how many are inside it, and **↓ 6 more** says how many are out of sight.

**Suggested components** are things already drawn again and again: the same words in the same shape on three slides or
more, at any size, or a shape with the same things inside it. Pick one to see every copy, untick any you'd rather
leave, name it, and make it a component. Every slide still looks exactly as it did, which is checked before anything is
written. **Dismiss** stops one being suggested in this deck. Less likely ones are behind **Show … less sure**.

**On a slide**, the Components tab has what's to do with that slide:

- **Make component from selection** turns the selected shapes into one. They stay where they were and look exactly the
  same.
- **Place a copy**: click one, or drag it onto the slide. A copy selects as one thing. Double-click into it to change
  one part.
- Resize a copy, or change its colour or words, and the change belongs to that copy. The editor says so, and offers to
  **change the component** instead. Copies with a size (or colour, or words) of their own keep it. The tab lists what a
  copy has of its own, with a **Reset** for each.
- **Edit component** opens the component by itself and says how many copies on how many slides change with it. If it
  changes size, arrows joined to its copies still meet their edges.
- **Detach** turns a copy back into plain shapes. **Delete**, on the components page, asks whether its copies stay as
  plain shapes or go too.

Components can contain components. Moving a whole copy on a later step writes one line for the copy, not one per
part.

## Present

**Present** at the top right plays the deck from the slide you're on, in the same player as `excalideck serve`, with
the same keys (<kbd>Cmd</kbd>+<kbd>Enter</kbd> does the same). <kbd>A</kbd> shows the agenda from any slide.
Changes made to the deck while you present [show up as they're made](/presenting/#live-reload).

## Editing with an agent alongside

The editor and an agent can work on the same deck at once. The editor saves only what you changed, and only after
checking that the file hasn't moved on. If it has, both changes are kept where they don't clash, and the editor says
so when they do. [Editing a deck by hand](/hand-editing/) is the short guide to give an agent.
