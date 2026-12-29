---
"excalideck": minor
---

A deck that's playing now follows its files wherever you play it. Present in the editor, and a plain `/player/?deck=` link, used to need a refresh to show a change made by an agent or another program; only the library's own Present and `serve` picked it up.

You also keep your place better: the player stays on the slide you were on when slides are added, removed or moved before it. A change that arrives during a transition waits for it to finish, and the "reloaded" message is gone, since an audience could see it.

Each slide's frame in a deck folder's `.excalidraw` export now says which slide file it came from, in `customData`.
