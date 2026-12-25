"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const { latestUsableAttempt } = require("../../app/ui/js/shared/records.js");

test("an attempt finished in a few seconds is skipped in favour of the latest real one", () => {
  const rushed = { score: 0, total: 5, elapsedSec: 7 };
  const real = { score: 3, total: 5, elapsedSec: 480 };
  assert.equal(latestUsableAttempt([rushed, real]), real);
  assert.equal(latestUsableAttempt([rushed]), null);
});
