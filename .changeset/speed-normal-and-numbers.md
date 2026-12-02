---
"excalideck": minor
---

`speed` takes `"normal"` and numbers as well as `"slow"` and `"fast"`. `speed: "normal"` gives a board move the usual
speed instead of the board's slow default, and `speed: 0.8` multiplies a transition's length by 0.8. In a hand-made
deck the tags are `[normal]` and `[speed=0.8]`, and `excalideck check` shows any speed that isn't the usual one.

`board.tour()` now passes its options (`speed`, `transition`, `appear`, `drift`, `mark`) to every slide it adds,
including the closing overview. Before, the focus slides only got `mark` and the closing overview got nothing.
`name` and `at` still go to the first slide only.
