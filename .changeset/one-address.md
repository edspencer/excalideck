---
"excalideck": minor
---

The library, the slide editor and Present are one app at one address. **Edit** in the library opens the editor in the same tab, at `/editor/?deck=<id>`, and an arrow at the top left saves and goes back. It used to start a server on a new port for each deck, so the editor's settings and its backup of unsaved work were lost whenever the port changed. `excalideck edit <deck>` runs the same app on that one deck. Links work through a local proxy at any `.localhost` name, and a running library now refuses requests under any other name, so a website can't read your decks through DNS rebinding. `excalideck library -o` opens the library page.
