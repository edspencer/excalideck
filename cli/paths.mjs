// Where excalideck keeps its data, and how it finds its own package.
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
export const VERSION = PKG.version;
export const PACKAGE_NAME = PKG.name;

/** The product name, for the banner and messages (SPEC §3). */
export const NAME = "excalideck";
/** The environment prefix (SPEC §6): EXCALIDECK_IN_DOCKER, EXCALIDECK_UPDATE_HINT. */
export const ENV_PREFIX = "EXCALIDECK";

/** `~/.excalideck`, holding runtime.json. `$EXCALIDECK_HOME` overrides it (tests, a throwaway home). */
export const home = (base = process.env.HOME || homedir()) =>
  process.env.EXCALIDECK_HOME?.trim() || join(base, ".excalideck");

export const DEFAULT_PORT = 5190;

/** The example deck shipped in the package, served when there's no deck to hand. */
export const EXAMPLE_DECK = join(ROOT, "examples", "snapline", "snapline.excalidraw");
