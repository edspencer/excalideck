// @ts-check
/**
 * Site-wide constants, in one place.
 *
 * Plain .mjs rather than .ts because astro.config.mjs imports it too, and the config is loaded before any TypeScript
 * tooling is in play.
 */

export const SITE_URL = 'https://excalideck.edspencer.net';
export const REPO_URL = 'https://github.com/edspencer/excalideck';
export const TITLE = 'excalideck';
export const TAGLINE = 'Excalidraw slide decks where the diagram morphs from one slide to the next';

/**
 * The port `excalideck serve` uses by default: a copy of DEFAULT_PORT in cli/paths.mjs. MDX pages import it; code
 * blocks can't, so they write the number out. test/website.test.mjs in the repo root checks the copy.
 */
export const DEFAULT_PORT = 5190;
export const LOCAL_URL = `http://127.0.0.1:${DEFAULT_PORT}`;
