// From cli-contract 1.0, reference/semver.ts (https://github.com/edspencer/cli-contract), translated to JS and
// trimmed to what `doctor` needs: does this Node satisfy the package's `engines`. Node built-ins only.
//
// A range it can't read is "can't tell" (undefined), not "fails".

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
const COMPARATOR_RE = /^(>=|<=|>|<|=|\^|~)?\s*v?(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?$/;

const identifiers = (s) => s.split(".").map((id) => (/^\d+$/.test(id) ? Number(id) : id));

/** `1.2.3-rc.1` as a version, or undefined if it isn't one. */
export function parseVersion(raw) {
  const m = VERSION_RE.exec(String(raw).trim());
  if (m === null) return undefined;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease: m[4] === undefined ? [] : identifiers(m[4]) };
}

function compare(va, vb) {
  for (const k of ["major", "minor", "patch"]) if (va[k] !== vb[k]) return va[k] < vb[k] ? -1 : 1;
  if (va.prerelease.length === 0 && vb.prerelease.length === 0) return 0;
  if (va.prerelease.length === 0) return 1;
  if (vb.prerelease.length === 0) return -1;
  const n = Math.max(va.prerelease.length, vb.prerelease.length);
  for (let i = 0; i < n; i++) {
    const x = va.prerelease[i], y = vb.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x < y ? -1 : 1;
    if (typeof x === "number") return -1;
    if (typeof y === "number") return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** -1, 0 or 1 by semver's rules. Something that isn't a version compares as equal rather than throwing. */
export function compareVersions(a, b) {
  const va = parseVersion(a), vb = parseVersion(b);
  if (va === undefined || vb === undefined) return 0;
  return compare(va, vb);
}

/** One range atom as the comparators it means: `^22.1.0` is `>=22.1.0 <23.0.0`. Undefined for anything else. */
function comparatorsFor(atom) {
  const m = COMPARATOR_RE.exec(atom);
  if (m === null) return undefined;
  const op = m[1] ?? "=";
  const wild = (s) => s === undefined || s === "x" || s === "X" || s === "*";
  const major = Number(m[2]);
  const minorWild = wild(m[3]), patchWild = wild(m[4]);
  const minor = minorWild ? 0 : Number(m[3]), patch = patchWild ? 0 : Number(m[4]);
  const at = (ma, mi, pa) => ({ major: ma, minor: mi, patch: pa, prerelease: [] });
  const lower = { major, minor, patch, prerelease: m[5] === undefined ? [] : identifiers(m[5]) };
  const between = (upper) => [{ op: ">=", version: lower }, { op: "<", version: upper }];
  if (op === "^") {
    if (major > 0 || minorWild) return between(at(major + 1, 0, 0));
    if (minor > 0 || patchWild) return between(at(0, minor + 1, 0));
    return between(at(0, 0, patch + 1));
  }
  if (op === "~") return between(minorWild ? at(major + 1, 0, 0) : at(major, minor + 1, 0));
  if (op === "=" && (minorWild || patchWild)) return between(minorWild ? at(major + 1, 0, 0) : at(major, minor + 1, 0));
  return [{ op, version: lower }];
}

function satisfiesComparator(v, c) {
  const cmp = compare(v, c.version);
  return c.op === ">=" ? cmp >= 0 : c.op === "<=" ? cmp <= 0 : c.op === ">" ? cmp > 0 : c.op === "<" ? cmp < 0 : cmp === 0;
}

/**
 * Whether `version` satisfies `range`; undefined when this file can't tell.
 * Reads what `engines.node` uses in practice: `>=22`, `^22.1.0`, `~22.1`, `22`, `22.x`, `>=20 <23`, and `||`.
 */
export function satisfies(version, range) {
  const v = parseVersion(version);
  if (v === undefined) return undefined;
  const trimmed = String(range).trim();
  if (trimmed === "" || trimmed === "*" || trimmed === "x") return true;
  let known = false;
  for (const alt of trimmed.split("||")) {
    const comparators = [];
    let parsed = true;
    for (const atom of alt.trim().split(/\s+/).filter(Boolean)) {
      const cs = comparatorsFor(atom);
      if (cs === undefined) { parsed = false; break; }
      comparators.push(...cs);
    }
    if (!parsed) continue;
    known = true;
    if (comparators.every((c) => satisfiesComparator(v, c))) return true;
  }
  return known ? false : undefined;
}

/** `{ ok, range }`. `ok: undefined` means the range couldn't be read, which callers treat as a pass. */
export function satisfiesEngines(nodeVersion, engines) {
  const range = engines?.node;
  if (range === undefined || String(range).trim() === "") return { ok: true, range: undefined };
  return { ok: satisfies(nodeVersion, range), range };
}
