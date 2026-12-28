// The editor's plain words for save reports. Neutral data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { explain, explainAll } from "../editor/src/words.js";

const els = [{ id: "web", type: "rectangle" }, { id: "web.t", type: "text", containerId: "web", text: "Web\nserver" }, { id: "t", type: "text", text: "Hello" }, { id: "a1", type: "arrow" }];

test("clashes name the shape by its label and the property by what it looks like", () => {
  assert.equal(explain("web: fill changed both on disk and here", els), "The “Web server” box: its background changed both in the files and here");
  assert.equal(explain("web: x, text changed both on disk and here", els), "The “Web server” box: its position and text changed both in the files and here");
  assert.equal(explain("t: deleted on disk, changed here", els), "The “Hello” text was deleted in the files, and changed here");
  assert.equal(explain("a1: deleted here, changed on disk", els), "An arrow was deleted here, and changed in the files");
  assert.doesNotMatch(explainAll(["web: fill, stroke changed both on disk and here"], els), /\bfill\b|\bweb\b/);
});

test("other refusals say what would be lost", () => {
  assert.match(explain("would not keep order at 3: web vs t", els), /which of the “Web server” box and the “Hello” text is in front/);
  assert.match(explain("would not keep web.fill #fff vs #000", els), /the background of the “Web server” box/);
});
