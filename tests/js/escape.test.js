"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { escapeHtml } = require("../../app/ui/js/shared/escape.js");

test("escapeHtml escapes HTML characters and accepts values that are not strings", () => {
  assert.equal(escapeHtml('<b>"A" & \'B\'</b>'),
    "&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;");
  // Saved grades were written by an AI, so a field can be a number.
  assert.equal(escapeHtml(5), "5");
});
