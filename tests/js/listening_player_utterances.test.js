"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// listening-player.js assumes a WebView (it touches the DOM, window.Speech and so
// on), so only the pure utterancesOf is pulled out and checked. The DOMContentLoaded
// listener on the last line of the file touches document, so that line alone is
// stripped before evaluating. Same approach as study_source.test.js.
function loadUtterancesOf() {
  const read = (name) => fs.readFileSync(path.join(__dirname, "../../app/ui/js", name), "utf8");
  const source = (read("common.js") + read("listening-player.js"))
    .replace(/document\.addEventListener\("DOMContentLoaded", init\);\s*$/, "");
  const context = { window: {}, document: undefined, module: { exports: {} } };
  vm.createContext(context);
  vm.runInContext(source + "\n;this.utterancesOf = utterancesOf;", context);
  const raw = context.utterancesOf;
  // Arrays created inside the vm context have a different prototype from this
  // realm's Array, and assert.deepEqual can reject them even when the structure
  // matches. They are normalized to plain arrays and objects of this realm through
  // JSON.
  return (item) => JSON.parse(JSON.stringify(raw(item)));
}

const mixed = {
  speakers: [
    { id: "host", voice: "Daniel" },
    { id: "guest", voice: "Samantha" },
  ],
  script: [
    { speaker: "host", text: "H1" },
    { speaker: "host", text: "H2" },
    { speaker: "guest", text: "G1" },
    { speaker: "host", text: "H3" },
    { speaker: "host", text: "H4" },
    { speaker: "host", text: "H5" },
  ],
};

test("only consecutive lines by the same speaker are folded", () => {
  const utterancesOf = loadUtterancesOf();
  const result = utterancesOf(mixed);
  assert.equal(result.length, 3);
  assert.equal(result[0].voice, "Daniel");
  assert.equal(result[0].text, "H1\n\nH2");
  assert.equal(result[1].voice, "Samantha");
  assert.equal(result[1].text, "G1");
  assert.equal(result[2].voice, "Daniel");
  assert.equal(result[2].text, "H3\n\nH4\n\nH5");
});
