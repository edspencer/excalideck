---
title: On a home server
description: Run your deck library on a server at home, in Docker or not, with the decks in any folder it can reach.
---

The [library](/library/) can run on a server and be used from any computer on your network. The decks stay in a
folder on that server. The folder can be a mounted network drive: you mount it, and excalideck uses it like any other.

:::caution
There's no login. Anyone who can reach it can read and change your decks. Keep it on a network you trust, or
put it behind something that asks who's there, such as a VPN or a reverse proxy with a login.
:::

## In Docker

There's a `Dockerfile` in the repo. This `compose.yaml` builds it:

```yaml
services:
  excalideck:
    build: https://github.com/edspencer/excalideck.git
    ports:
      - "5190:5190"
    volumes:
      - /path/to/your/decks:/decks
    user: "1000:1000" # who owns the decks
    environment:
      EXCALIDECK_ALLOW_HOST: decks.example.com
    restart: unless-stopped
```

`docker compose up -d` starts it, at `http://<the server's address>:5190`. To update it, run
`docker compose build --pull --no-cache`, then `docker compose up -d`.

- **`/decks`** is the only folder to mount. Every deck under it is in the library. **New**, above
  the list of decks, makes one there, or you can put one in the folder yourself.
- **`user`** must be able to write to the folder, or nothing can be saved.
- **`EXCALIDECK_ALLOW_HOST`** is the name you open it by. Leave it out if you use the IP address.

## Without Docker

```sh
npm install -g excalideck
excalideck library /path/to/your/decks --host 0.0.0.0 --allow-host decks.example.com
```

With no folder named, it's the library in `~/.excalideck/config.json`, as usual.

## Names

It answers to IP addresses, `localhost` and names under `.localhost`. Any other name gets a 403 until you list it, so
a website can't point its own name at your server to read your decks. Separate several with commas.

Behind a reverse proxy, list the name people type, and have the proxy pass it on in the `Host` header. If the proxy is on the
same machine and excalideck isn't in Docker, leave `--host` out, so the proxy is the only way in. Turn off response
buffering for `/api/events/`, or changes made elsewhere arrive late.

## Changes from elsewhere

An open deck is checked every second and a half as well as watched, because a network drive often doesn't say when
another computer has changed a file. If two people edit a deck at once, their changes are merged.
