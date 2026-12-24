---
"excalideck": minor
---

Time each entrance yourself with `delay`: milliseconds from when a slide's new shapes start to come in, scaled by its
speed, in place of the automatic stagger. Bullets half a second apart with a second between groups are `0, 500,
1000`, then `2000, 2500`. It's an option on `box()`, `text()`, `image()` and `arrow()`, and
`customData.excalideck.delay` in the file. An arrow never arrives before the shapes it joins, and in a `zoom` a delayed
shape waits for the camera to stop, then appears in place. `excalideck check` warns about a delay that isn't a number, 0 or
more, which the player ignores.
