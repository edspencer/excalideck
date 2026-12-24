---
title: Open with a topic board
description: An agenda of topic cards that start grey, turn to colour as you cover them, and that the camera moves between. For opening a talk and coming back to between sections.
---

A board is a slide of topic cards: the "here's what we'll cover" opener. Every card starts grey. The camera moves
onto each one in turn, it turns to colour, and it stays in colour once you've covered it. Come back to the board
between sections and the audience can see where they are.

<img class="shot" src="/media/board.gif" width="720" height="405" loading="lazy" alt="A teal board titled The Big Picture with five grey topic cards; the camera moves to the first card, which turns blue, then on to the second, which turns orange" />

[Try the demo in the player](/player/?file=../examples/board/board.excalidraw). Press <kbd>→</kbd> to step through it.

## Making one

```js
import { Deck } from "excalideck";

const deck = new Deck();
const board = deck.board({
  title: "The Big Picture",
  subtitle: "Five ideas, and how they fit together",
  corner: "Your Name · Talk title, 2027",
  topics: [
    { title: "Where We\nAre Today", color: "blue" },
    { title: "What's\nDriving It", color: "orange" },
    { title: "The Hidden\nRisks", color: "red" },
    { title: "What Could\nChange", color: "green" },
    { title: "What To\nDo Next", color: "violet", image: "media/next.jpg" },
  ],
});

board.tour();        // the whole board, then each card in turn, then the whole board again
deck.save("talk.excalidraw");
```

Each call on `board` adds one slide:

| Call | The slide |
|---|---|
| `board.overview()` | the whole board. Cards you've covered so far are in colour |
| `board.focus(i)` | the camera moves towards card `i` (counting from 0), which turns to colour |
| `board.zoom(i)` | card `i` fills the screen: a section title, or a way into that section's slides |
| `board.tour()` | `overview()`, `focus()` on every card, then `overview()` again. `zoom: true` uses `zoom()` instead of `focus()` |

They're ordinary slides, so you can mix them with your own. A talk usually goes: the board, focus on the first card,
zoom into it, that section's slides, back to the board, focus on the next card, and so on:

```js
board.overview();
board.focus(0);
board.zoom(0);
let f = deck.frame("Where we are today", { transition: "fade" });
// …the section's slides…
board.overview();    // back to the board; card 1 stays in colour
board.focus(1);
```

[examples/board/build.mjs](https://github.com/edspencer/excalideck/blob/main/examples/board/build.mjs) is the demo,
written this way.

Board slides take `depth` and `series` like any other, for the [library's overview](/library/#the-overview).
[examples/snapline-board/build.mjs](https://github.com/edspencer/excalideck/blob/main/examples/snapline-board/build.mjs)
makes the opening tour one series (`board.tour({ series: "opener" })`), puts each card's `zoom()` at depth 1 and the
section's slides at depth 2.
[examples/snapline-board/build.mjs](https://github.com/edspencer/excalideck/blob/main/examples/snapline-board/build.mjs)
is a whole talk: the Snapline architecture demo in five sections, opening with a preview of every card
(`board.tour({ mark: false })`) and coming back to the board before each section.
[Watch it in the player](/player/?file=../examples/snapline-board/snapline-board.excalidraw).

`mark: false` on `focus()`, `zoom()` or `tour()` shows a card in colour only while the camera is on it, without
counting it as covered. That's for a preview at the start of a talk.

## What happens between the slides

Consecutive board slides contain the same shapes, so every move between them is a [morph](/transitions/). Each
`focus()` and `zoom()` slide is the board seen through a camera: the same drawing scaled up around one card.
Everything moves together, which is what makes it look like a camera, and the covered cards recolour on the way. The
first slide builds in: the background, then the title, the subtitle and the cards in order.

The defaults suit that: moves between board slides are `slow`, a board slide after one of your own slides arrives
with `fade`, and every board slide has [`drift`](/transitions/#drift), a slow push-in and sway while it's on screen.
Each call takes `transition`, `appear`, `speed`, `drift`, `name` and `at` to change them, like
[`deck.frame()`](/reference/builder-api/#deckframetitle-options). `speed: "normal"` gives a board move the usual
speed, and a number such as `speed: 0.8` sets it exactly.

`tour()` passes those options to every slide it adds, so `board.tour({ speed: "fast", drift: false })` makes the
whole tour quick and still. `name` and `at` go to the first slide only.

`excalideck check` reports the camera move once rather than listing every shape that moved:

```
  1 → 2  morph + fade: Where We Are Today
      → camera moves in on rectangle "Where We Are Today"
      morphs (2): rectangle "Where We Are Today": recolours; text "board card 1 number": recolours
```

## Options

| Option | Default | |
|---|---|---|
| `topics` | | up to 9. Each is a string, or `{ title, image, color, name }`: words, a picture, or both. `image` is shown in greyscale until the card is covered. `color` is a `PALETTE` key, for cards without a picture. `name` is what the slide is called when the card has no title |
| `title`, `subtitle` | | above the cards. Without a title, the cards use more of the slide |
| `corner` | | small text in the bottom-left corner of the whole-board slides: your name, the event |
| `background` | `"#2fa58a"` | the board colour, or `"none"` for no background: the board sits on the deck's own (white unless you set `new Deck({ background })`) |
| `grid` | `80` | grid cell size in px; `0` for none. Off when there's no background |
| `cards` | `"clean"` if any topic has a picture, else `"sketch"` | `"clean"`: square corners and straight edges, which suit photos. `"sketch"`: rounded and hand-drawn |
| `outline` | white on a dark board, near-black on a light one | the colour of the card outlines |
| `font` | the deck's | the font for the title and the card labels: `"lilita"` (Lilita One, a heavy display face) gives a bold, magazine look. The subtitle and corner text keep the deck's font |
| `keepColor` | `true` | `false` turns covered cards grey again when you move on |
| `drift` | `true` | |
| `grey` | `"#5c676b"` | the colour of cards not yet covered |
| `textColor` | near-white on a dark board, near-black on a light one | the title, subtitle and corner text |

Cards are 16:9, laid out in rows: three in one row, four in two rows of two, five as three and two, and so on.
Card labels shrink to fit. Use `\n` to break a long one. On a picture, the words sit on a soft dark band so they stay
readable.

### Pictures, words, or both

```js
topics: [
  { title: "Bull, Bear & Beyond", image: "media/wall-street.jpg" },   // a picture with words on it
  { name: "The AI story", image: "media/train.jpg" },                 // just the picture
  { title: "How to Invest", color: "green" },                         // just words, on a coloured card
]
```

### On a white slide

`background: "none"` leaves the board's background out, so it sits on the deck's own, and the title, subtitle,
corner text and card outlines turn dark to suit. Use it when the rest of your deck is white and you'd like the board
to match.

### Filling the screen

A window is rarely exactly 16:9, so the player shows bars beside or above each slide. When a slide has a background
(a board's, or any filled shape covering the whole slide), the player paints the bars in that colour and carries its
grid on into them, so the board fills the screen. It changes only what's drawn outside the slide: the file and
rendered PNGs are the same.

## The parts, on their own

The board is built from pieces you can use on any slide:

- **`view`**, a frame option: show only part of the slide, scaled up to fill it.
  `deck.frame("Close up", { view: [x, y, w, h] })`. Going from a slide to the same slide with a view is a camera move.
- **`f.background(color, { grid })`** fills the slide, behind everything, with an optional grid.
- **`f.image(src, { x, y, w, h, key, saturation })`** puts in a picture. `saturation: 0` shows it in greyscale.
- **`key`**, an option on any shape, matches it across slides by name instead of by its label
  ([Matching shapes](/matching/#matching-by-key)).
- **`order`**, an option on any shape, brings it in before (lower) or after (higher) the left-to-right order.
- **`drift`**: the frame option, or the `[drift]` tag in Excalidraw.

The [Builder API](/reference/builder-api/) has the details.
