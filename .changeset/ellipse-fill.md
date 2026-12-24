---
"excalideck": patch
---

Ellipses with a solid outline and a solid fill are filled again. The player filled every shape with the even-odd rule,
and rough.js draws that fill as two overlapping loops, so it cancelled itself out. It now uses rough.js's own rule, as
Excalidraw does: even-odd only for lines, curves and paths, so a closed line that crosses itself keeps its holes.
