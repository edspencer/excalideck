---
"excalideck": minor
---

`excalideck library --host <address>` puts the library on your network, for a server at home, and `--allow-host <names>` (or `EXCALIDECK_ALLOW_HOST`) lists the names it answers to. There's no login. It still listens on 127.0.0.1 only unless told otherwise. The repo has a `Dockerfile` for it, with the decks in one mounted folder.
