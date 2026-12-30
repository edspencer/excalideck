// A check report cut down to one slide, or to what changed since an earlier copy of the deck: what `excalideck check`
// prints for --slide and --since. Pure.

const KINDS = [["morph", "morphs"], ["reattach", "re-attaches"], ["clone", "clones"], ["enter", "enters"], ["exit", "exits"], ["notes", "notes"]];
const tally = (r) => {
  r.errors = r.slides.flatMap((s) => s.issues).filter((i) => i.level === "error").length;
  r.warnings = r.slides.flatMap((s) => s.issues).filter((i) => i.level === "warn").length + r.transitions.reduce((n, t) => n + t.warnings, 0);
  return r;
};

/**
 * The slides `which` names: a number as `check` prints it, or, in a deck folder, `flow`, `flow:2` or `slides/flow.exd`
 * (a file's name alone is every step of it). Returns their indexes, or null if there's no such slide.
 */
export function findSlides(report, which) {
  if (/^\d+$/.test(which)) return which >= 1 && which <= report.slides.length ? [which - 1] : null;
  const m = /^(?:slides\/)?(.+?)(?:\.exd)?(?::(\d+))?$/.exec(which);
  const hits = report.slides.flatMap((s, i) => (m && s.file === `slides/${m[1]}.exd` && (!m[2] || s.step === +m[2]) ? [i] : []));
  return hits.length ? hits : null;
}

/** The report for those slides alone: each, and the transitions into and out of it. */
export function onlySlides(report, indexes) {
  const want = new Set(indexes);
  return tally({ ...report, slides: report.slides.filter((s) => want.has(s.index - 1)),
    transitions: report.transitions.filter((t) => want.has(t.from - 1) || want.has(t.to - 1)) });
}

/** What's in `now` and not in `was`, counting repeats: [added, gone]. */
function difference(now, was, id = (x) => x) {
  const left = new Map(); for (const x of was) left.set(id(x), (left.get(id(x)) ?? 0) + 1);
  const added = now.filter((x) => { const n = left.get(id(x)) ?? 0; if (n) left.set(id(x), n - 1); return !n; });
  const gone = was.filter((x) => { const n = left.get(id(x)) ?? 0; if (n) left.set(id(x), n - 1); return n > 0; });
  return [added, gone];
}

/**
 * The report on what changed since `before`, a report on an earlier copy. Slides are paired by the file and step they
 * come from (in an .excalidraw deck, by title), so adding one doesn't make every later slide look new. Each slide
 * keeps only its new issues, with `fixed` for those gone; each transition, only what's new in it, with `was` for what's gone.
 */
export function sinceReport(now, before) {
  const slidesBefore = new Map(before.slides.map((s) => [s.key, s])), keys = new Set(now.slides.map((s) => s.key));
  const slides = now.slides.flatMap((s) => {
    const old = slidesBefore.get(s.key);
    const [issues, fixed] = difference(s.issues, old?.issues ?? [], (i) => `${i.level} ${i.msg}`);
    return !old || issues.length || fixed.length ? [{ ...s, issues, fixed, added: !old }] : [];
  });
  const pair = (r, t) => `${r.slides[t.from - 1].key} > ${r.slides[t.to - 1].key}`;
  const old = new Map(before.transitions.map((t) => [pair(before, t), t]));
  const transitions = now.transitions.flatMap((t) => {
    const o = old.get(pair(now, t));
    if (!o) return [{ ...t, added: true }];
    const out = { ...t, was: {}, warnings: Math.max(0, t.warnings - o.warnings) };
    let any = t.mode !== o.mode || t.appear !== o.appear || t.speed !== o.speed;
    if (any) out.was.how = { mode: o.mode, appear: o.appear, speed: o.speed };
    for (const [k] of KINDS) { const [more, less] = difference(t[k], o[k]); out[k] = more; if (less.length) out.was[k] = less; any ||= more.length > 0 || less.length > 0; }
    return any ? [out] : [];
  });
  const removed = before.slides.filter((s) => !keys.has(s.key)).map(({ index, title, file, step }) => ({ index, title, ...(file ? { file, step } : {}) }));
  return tally({ slides, transitions, removed, since: true });
}

const many = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
/** Plain text for a sinceReport. `slideLine` and `transitionLine` are check.js's own headings. */
export function formatSince(r, { verbose, slideLine, transitionLine, isWarning }) {
  const L = [], icon = { error: "✗", warn: "!", info: "·" };
  const list = (xs) => (verbose || xs.length <= 6 ? xs.join("; ") : `${xs.slice(0, 6).join("; ")}; … +${xs.length - 6}`);
  const loud = (xs) => (xs ?? []).filter((i) => verbose || i.level !== "info");
  for (const s of r.slides) {
    const now = loud(s.issues), fixed = loud(s.fixed);
    if (s.agenda && !verbose) continue;
    if (!s.added && !now.length && !fixed.length) continue;
    L.push(`${slideLine(s)}${s.added ? "  (new slide)" : ""}`);
    for (const i of now) L.push(`      ${icon[i.level]} new: ${i.msg}`);
    for (const i of fixed) L.push(`      ✓ gone: ${i.msg}`);
  }
  for (const s of r.removed) L.push(`    removed: ${s.title}${s.file ? `  ${s.file}` : ""}, which was slide ${s.index}`);
  const shown = r.transitions.filter((t) => !t.agenda || t.warnings || verbose);
  if (shown.length) L.push(...(L.length ? [""] : []), "Transitions that changed");
  for (const t of shown) {
    const loudNotes = t.warnings ? t.notes.filter(isWarning) : [];
    L.push(`${transitionLine(t)}${t.added ? "  (new)" : t.was?.how ? `  (was ${t.was.how.mode} + ${t.was.how.appear}${t.was.how.speed !== 1 ? `, ×${t.was.how.speed}` : ""})` : ""}`);
    for (const n of loudNotes) L.push(`      ! new: ${n}`);
    for (const [k, label] of KINDS) {
      const more = k === "notes" ? t[k].filter((n) => !loudNotes.includes(n)) : t[k];
      if (more.length) L.push(`      + ${label} (${more.length}): ${list(more)}`);
      if (t.was?.[k]) L.push(`      - ${label} (${t.was[k].length}): ${list(t.was[k])}`);
    }
  }
  if (!L.length) L.push("Nothing that check looks at has changed.");
  L.push("", `${many(r.errors, "new error")}, ${many(r.warnings, "new warning")}`);
  return L.join("\n");
}
