---
title: Limits
description: What excalideck draws approximately, what it doesn't show, and when a shape cross-fades instead of morphing.
---

excalideck re-implements Excalidraw's rendering rather than embedding Excalidraw ([How it draws](/how-it-draws/)), so:

- **Rectangles, ellipses, diamonds, arrows, lines, text, images and freehand all render.** Elbow arrows, rounded
  diamonds and some arrowhead styles are approximate.
- **Embeds** (iframes, YouTube and other web embeds) aren't shown.
- **The bundled fonts cover Latin text** only.

And in the animation:

- **A label that wraps differently** on two slides cross-fades instead of morphing. So does one whose text changes.
- **A shape that changes type**, say a rectangle that becomes an ellipse, still matches, but cross-fades from one to the
  other.

`excalideck check` tells you about the cases that matter for a given deck, transition by transition
([The layout checker](/checking/)).

Not affiliated with Excalidraw, but built on its work: the file format, and the Excalifont and Virgil fonts (SIL Open
Font Licence). Drawing is by [rough.js](https://github.com/rough-stuff/rough) (MIT).
