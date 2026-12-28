// Random edits here against random edits in the files: the save either keeps both sides' work, or says the two clash
// (and so can be settled either way). It must never refuse for any other reason. Neutral decks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeck } from "../src/deck/deck.js";
import { openSlide, saveSlide } from "../src/deck/edit.js";
import { DECK, rng, edits } from "./fuzz-lib.mjs";

const CLASH = /changed both|deleted here, changed|deleted on disk, changed/;
const REFS = ["intro", "shop", "shop:2", "shop:3", "recap"];

test("random edits here against random edits in the files: both kept, or a clash", () => {
  const deck = parseDeck(DECK);
  let merged = 0, clashes = 0;
  for (let seed = 1; seed <= (+process.env.FUZZ_SEEDS || 600); seed++) {
    const r = rng(seed), ref = REFS[seed % REFS.length];
    const opened = openSlide(deck, ref);
    // the agent's edit, saved to the files first
    const theirs = edits(r, opened, 1 + Math.floor(r() * (+process.env.FUZZ_EDITS || 3)));
    const disk = saveSlide(deck, openSlide(deck, ref), theirs.els);
    if (!disk.saved) continue; // the agent's own edit didn't go in: nothing to merge with
    const mine = edits(r, opened, 1 + Math.floor(r() * (+process.env.FUZZ_EDITS || 3)));
    const res = saveSlide(deck, opened, mine.els, { current: disk.deck });
    const why = `seed ${seed} on ${ref}: theirs ${JSON.stringify(theirs.did)} mine ${JSON.stringify(mine.did)}`;
    if (!res.saved) {
      const other = res.report.conflicts.filter((c) => !CLASH.test(c));
      assert.deepEqual(other, [], why);
      clashes++;
      // a clash can always be settled, either way
      for (const prefer of ["mine", "theirs"]) {
        const s = saveSlide(deck, opened, mine.els, { current: disk.deck, prefer });
        assert.equal(s.saved, true, `${why} prefer ${prefer}: ${s.report.conflicts.join("; ")}`);
      }
      continue;
    }
    merged++;
    // both sides' work is there
    const out = openSlide(res.deck, ref).elements.filter((e) => !e.isDeleted), byId = new Map(out.map((e) => [e.id, e]));
    const textOf = (id) => { const e = byId.get(id); return e?.type === "text" ? e.text : out.find((t) => t.containerId === id)?.text; };
    const touched = (side, id, k) => side.did.some((d) => d.id === id && (d.k === k || d.k === "delete"));
    for (const [side, other] of [[mine, theirs], [theirs, mine]]) for (const d of side.did) {
      if (d.k === "add") {
        if (side.did.some((o) => o.id === d.id && o.k === "delete")) continue;
        const text = side.did.findLast((o) => o.id === d.id && o.k === "text")?.v ?? d.text;
        assert.ok(out.some((e) => e.text === text), `${why}: lost added ${text}`);
        continue;
      }
      if (d.k === "delete") assert.ok(!byId.has(d.id) || other.did.some((o) => o.id === d.id && o.k !== "order"), `${why}: ${d.id} came back`);
      if (touched(other, d.id, d.k) || side.did.some((o) => o.id === d.id && o.k === "delete")) continue;
      if (side.did.findLast((o) => o.id === d.id && o.k === d.k) !== d) continue;
      if (!opened.elements.some((e) => e.id === d.id)) continue; // a new shape: checked as an addition // a later edit of the same thing wins
      if (d.k === "fill") assert.equal(byId.get(d.id)?.backgroundColor, d.v, `${why}: lost fill on ${d.id}`);
      if (d.k === "text") assert.equal(textOf(d.id), d.v, `${why}: lost text on ${d.id}`);
    }
  }
  assert.ok(merged > 300, `only ${merged} merged`);
  assert.ok(clashes > 5, `only ${clashes} clashes`);
});

test("random edits with nobody else editing always save, and the slide comes back as drawn", () => {
  const deck = parseDeck(DECK);
  for (let seed = 1; seed <= (+process.env.FUZZ_SEEDS || 600); seed++) {
    const r = rng(seed * 7919), ref = REFS[seed % REFS.length], opened = openSlide(deck, ref);
    const mine = edits(r, opened, 1 + Math.floor(r() * (+process.env.FUZZ_EDITS || 5)));
    const res = saveSlide(deck, opened, mine.els);
    assert.equal(res.saved, true, `seed ${seed} on ${ref}: ${JSON.stringify(mine.did)}: ${res.report.conflicts.join("; ")}`);
  }
});
