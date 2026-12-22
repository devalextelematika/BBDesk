import '../../scripts/test-loader.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { activeRenames, applyRenames, editableTitle, nextTitle } = await import('../../thread-titles.ts');

test("blank and unchanged titles are not saved", () => {
  assert.equal(nextTitle("Old", "   "), null);
  assert.equal(nextTitle("Old", " Old "), null);
  assert.equal(nextTitle("Old", " New "), "New");
});

test("the editor starts from the stored title rather than the resolved mentions", () => {
  assert.equal(editableTitle({ title: "See @thread:thr_1", titleFallback: null, displayTitle: "See Other" }), "See @thread:thr_1");
  assert.equal(editableTitle({ title: null, titleFallback: "Prompt", displayTitle: "Prompt" }), "Prompt");
});

test("a pending title is shown until BB reports any other title or drops the thread", () => {
  const pending = new Map([["a", { title: "New", previous: "Old" }]]);
  const old = [{ id: "a", title: "Old", displayTitle: "Old" }];
  assert.equal(applyRenames(old, pending)[0].displayTitle, "New");
  assert.equal(activeRenames(pending, old), pending);
  const elsewhere = [{ id: "a", title: "Elsewhere", displayTitle: "Elsewhere" }];
  assert.equal(applyRenames(elsewhere, pending)[0].displayTitle, "Elsewhere");
  assert.equal(activeRenames(pending, elsewhere).size, 0);
  assert.equal(activeRenames(pending, []).size, 0);
});
