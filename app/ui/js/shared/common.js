"use strict";

/* Small helpers shared by every screen. Load this right after escape.js. */

// Relative to app/ui/, where every page lives.
const DATA_ROOT = "../../data/";

function qs(selector) {
  return document.querySelector(selector);
}

/** Runs an action when a link is clicked, instead of following the link. */
function onLink(selector, run) {
  qs(selector).addEventListener("click", (event) => {
    event.preventDefault();
    run();
  });
}

/** Loads one problem file, for example "reading/index.json". Throws with the reason. */
async function loadData(path) {
  // no-cache: a problem corrected or added while the app is open must be picked up.
  const res = await fetch(`${DATA_ROOT}${path}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Clock style, for running timers: 75 -> "1:15". */
function formatElapsed(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Sentence style, for saved records: 75 -> "1m 15s". Anything unusable becomes "0m 0s". */
function minSecLabel(seconds) {
  const whole = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

function countWords(text) {
  const trimmed = String(text || "").trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** An id such as "e_20261225T010203_ab12", unique enough for one learner's records. */
function newRecordId(prefix) {
  const stamp = new Date().toISOString().replace(/[^0-9A-Za-z]/g, "").slice(0, 15);
  const salt = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${stamp}_${salt}`;
}
