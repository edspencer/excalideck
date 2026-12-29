---
"excalideck": patch
---

Going between a slide with `drift` and one without, the slow zoom now ends when the slide has arrived, not when its last shape has come in: 0.9 seconds after the key press in a `fade`, 1.15 in a `morph` or `zoom`, times the slide's speed. Before, a `delay` on the new slide stretched the zoom, so its first shapes came in while the picture was still moving.
