// From cli-contract 1.0, reference/install-method.ts (https://github.com/edspencer/cli-contract), translated to JS
// and trimmed: excalideck has no `update` (AGENTS.md), so this detects how it was installed for `doctor` and leaves
// out `updateCommand`. Node built-ins only.

import fs from "node:fs";
import path from "node:path";

export const inDockerVar = (prefix) => `${prefix}_IN_DOCKER`;
export const updateHintVar = (prefix) => `${prefix}_UPDATE_HINT`;

const realpathOr = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const segments = (p) => p.split(/[/\\]/);

/** Walks up from `entry` to the folder whose `package.json` has our name. */
export function findPackageRoot(entry, packageName) {
  let dir = path.dirname(realpathOr(entry));
  let nearest;
  for (;;) {
    const manifest = path.join(dir, "package.json");
    if (fs.existsSync(manifest)) {
      nearest ??= dir;
      try { if (JSON.parse(fs.readFileSync(manifest, "utf8")).name === packageName) return { root: dir, named: true }; }
      catch { /* a broken package.json on the way up isn't ours; keep walking */ }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return { root: nearest, named: false };
    dir = parent;
  }
}

/** Whether a path is inside a `node_modules` folder: by segment, so `my-node_modules` isn't one. */
export const underNodeModules = (p) => segments(p).includes("node_modules");

/** The npx, pnpm dlx, bunx and yarn dlx caches (SPEC §6). */
export const isEphemeralCachePath = (p) =>
  segments(p).some((s) => s === "_npx" || s === "dlx" || s.startsWith("dlx-") || s.startsWith("bunx-"));

function hasSegments(p, run) {
  const parts = segments(p);
  for (let i = 0; i + run.length <= parts.length; i++) if (run.every((s, j) => parts[i + j] === s)) return true;
  return false;
}

const samePath = (a, b) => path.resolve(a) === path.resolve(b) || realpathOr(a) === realpathOr(b);

/** Which of SPEC §6's rows this install is, checked in the table's order. */
export function detectInstall(input) {
  const env = input.env ?? process.env;
  const { root, named } = findPackageRoot(input.entry, input.packageName);
  const hintValue = env[updateHintVar(input.envPrefix)];
  const hint = hintValue !== undefined && hintValue !== "" ? hintValue : undefined;
  const base = { packageRoot: root, named, ...(hint !== undefined ? { hint } : {}) };

  if (env[inDockerVar(input.envPrefix)] === "1") return { ...base, method: "docker", canUpdate: false };
  if (hint !== undefined) return { ...base, method: "managed", canUpdate: false };
  if (root === undefined) return { ...base, method: "checkout", canUpdate: false };
  if (isEphemeralCachePath(root)) return { ...base, method: "npx", canUpdate: false };
  if (!underNodeModules(root)) return { ...base, method: "checkout", canUpdate: false };
  const globalRoot = input.npmGlobalRoot?.();
  if (globalRoot !== undefined && samePath(root, path.join(globalRoot, input.packageName))) {
    return { ...base, method: "npm-global", canUpdate: true, manager: "npm" };
  }
  if (hasSegments(root, ["pnpm", "global"])) return { ...base, method: "pnpm-global", canUpdate: true, manager: "pnpm" };
  if (hasSegments(root, [".bun", "install", "global"])) return { ...base, method: "bun-global", canUpdate: true, manager: "bun" };
  if (hasSegments(root, [".volta", "tools", "image", "packages"])) return { ...base, method: "volta", canUpdate: true, manager: "volta" };
  if (hasSegments(root, ["yarn", "global", "node_modules"])) return { ...base, method: "yarn-global", canUpdate: false };
  return { ...base, method: "dependency", canUpdate: false };
}

const DESCRIPTIONS = {
  docker: "in a Docker image",
  managed: "managed from outside (an Ansible role, say)",
  npx: "from an npx, dlx or bunx cache",
  checkout: "from a checkout (or npm link)",
  "npm-global": "a global npm install",
  "pnpm-global": "a global pnpm install",
  "bun-global": "a global bun install",
  volta: "installed by Volta",
  "yarn-global": "a global yarn (classic) install",
  dependency: "a dependency of another project",
};

export const describeInstall = (info) => DESCRIPTIONS[info.method] ?? info.method;
