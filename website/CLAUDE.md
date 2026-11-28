# website/CLAUDE.md

Astro 7 + Starlight 0.42 docs site for excalideck, deployed to **https://excalideck.edspencer.net** by Cloudflare
Pages. [README.md](README.md) has the structure, what's copied from the repo, and the deploy settings. Read it first.

- **Standalone package.** Build it from `website/`; it never touches the root package's install, tests or tarball.
- **The sidebar is by hand** in `astro.config.mjs`. A new page goes there too; the root `npm test` checks.
- **Don't commit copies of repo files.** The player, example deck, media and brand files are copied in on every
  build by `scripts/copy-from-repo.mjs` and are gitignored. Change the originals.
- **Pages are the reference docs.** When a command, option, tag or builder method changes, update the page that
  describes it. Quote real output (run the command) rather than writing it from memory.
- **Writing**: as AGENTS.md says. Plain, direct, British spelling, short sentences. Say what happens.
- The build prints `The collection "i18n" does not exist or is empty`. That's Starlight looking for its optional i18n
  collection; expected.
- After a build, `npm run check-links`. Check both themes, and a phone width: the home page embeds the live player.
