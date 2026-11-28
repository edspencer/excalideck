// The docs site (website/) is its own package, built by Cloudflare Pages, but a few things in it copy the repo and
// would go stale silently. These checks catch that from `npm test`, without installing or building the site.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PORT } from "../cli/paths.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const site = join(root, "website");
const docs = join(site, "src/content/docs");

const pages = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? pages(join(dir, e.name)) : /\.mdx?$/.test(e.name) ? [relative(docs, join(dir, e.name)).replace(/\.mdx?$/, "")] : []);

test("every docs page is in the sidebar, and every sidebar entry has a page (Starlight doesn't discover them)", () => {
  const config = readFileSync(join(site, "astro.config.mjs"), "utf8");
  const slugs = [...config.matchAll(/slug: '([^']+)'/g)].map((m) => m[1]).sort();
  const files = pages(docs).filter((p) => p !== "index").sort();
  assert.deepEqual(slugs, files);
});

test("the site's DEFAULT_PORT is the CLI's", () => {
  const m = readFileSync(join(site, "src/site.mjs"), "utf8").match(/DEFAULT_PORT = (\d+)/);
  assert.equal(Number(m?.[1]), DEFAULT_PORT);
});

test("every localhost URL in the docs uses the default port", () => {
  for (const page of pages(docs)) {
    const file = ["md", "mdx"].map((x) => join(docs, `${page}.${x}`)).find(existsSync);
    for (const [, port] of readFileSync(file, "utf8").matchAll(/(?:127\.0\.0\.1|localhost):(\d+)/g)) {
      assert.equal(Number(port), DEFAULT_PORT, `${page} mentions port ${port}`);
    }
  }
});

test("everything the site copies from the repo at build time exists", () => {
  const script = readFileSync(join(site, "scripts/copy-from-repo.mjs"), "utf8");
  const froms = [...script.matchAll(/\['([^']+)', '(?:public|src)\//g)].map((m) => m[1]);
  assert.ok(froms.length >= 8, "found the copy list");
  for (const from of froms) assert.ok(existsSync(join(root, from)), `${from} is missing`);
});
