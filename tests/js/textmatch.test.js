"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { findVocabKey, tokenize } = require("../../app/ui/js/shared/textmatch.js");

test("findVocabKey matches direct and suffix-stripped forms", () => {
  const keys = new Set(["disequilibria", "fluctuate"]);
  assert.equal(findVocabKey("Disequilibria", keys), "disequilibria");
  assert.equal(findVocabKey("fluctuates", keys), "fluctuate");
  assert.equal(findVocabKey("coral", keys), null);
});

test("tokenize preserves every character and flags words", () => {
  const parts = tokenize("Coral reefs, and algae.");
  assert.equal(parts.map((p) => p.text).join(""), "Coral reefs, and algae.");
  assert.deepEqual(
    parts.filter((p) => p.isWord).map((p) => p.text),
    ["Coral", "reefs", "and", "algae"]
  );
});
