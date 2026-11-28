// The Claude Code plugin's manifest carries its own version, which Claude Code compares to decide whether a plugin
// has an update. changesets only bumps package.json, so `npm run changeset:version` runs this to copy it across.
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const path = new URL("../.claude-plugin/plugin.json", import.meta.url);
const text = readFileSync(path, "utf8");
const next = text.replace(/("version":\s*")[^"]*(")/, `$1${version}$2`);
if (!next.includes(`"version": "${version}"`)) throw new Error(".claude-plugin/plugin.json has no \"version\" to update");
if (next !== text) writeFileSync(path, next);
console.log(`.claude-plugin/plugin.json is at ${version}`);
