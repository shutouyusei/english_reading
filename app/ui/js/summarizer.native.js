"use strict";

/* Storage and AI analysis bridge for Reading Summary mode (app build).
   Backed by summaries.jsonl on the native side (app-shell), mixing summary rows
   and analysis rows matched by summaryId. */

const _summaryByPassage = new Map(); // passageId -> Entry[] (newest first)
const _summaryById = new Map();      // summaryId -> Entry

async function _callSummarizer(payload) {
  return window.webkit.messageHandlers.summarizer.postMessage(payload);
}

function _latestAnalyses(rows) {
  const analyses = new Map();
  for (const row of rows) {
    if (!row || row.kind !== "analysis" || !row.summaryId) continue;
    const current = analyses.get(row.summaryId);
    if (!current || String(row.analyzedAt) > String(current.analyzedAt)) {
      analyses.set(row.summaryId, row);
    }
  }
  return analyses;
}

function _rebuildSummaries(rows) {
  _summaryByPassage.clear();
  _summaryById.clear();
  const safeRows = rows || [];
  const analyses = _latestAnalyses(safeRows);
  for (const row of safeRows) {
    if (!row || row.kind !== "summary" || !row.summaryId) continue;
    const entry = { summary: row, analysis: analyses.get(row.summaryId) || null };
    _summaryById.set(row.summaryId, entry);
    const list = _summaryByPassage.get(row.passageId) || [];
    list.push(entry);
    _summaryByPassage.set(row.passageId, list);
  }
  for (const list of _summaryByPassage.values()) {
    list.sort((a, b) =>
      String(b.summary.writtenAt).localeCompare(String(a.summary.writtenAt)));
  }
}

window.Summaries = {
  async init() {
    _rebuildSummaries(await _callSummarizer({ action: "loadAll" }));
  },
  forPassage(passageId) {
    return _summaryByPassage.get(passageId) || [];
  },
  latest(passageId) {
    return this.forPassage(passageId)[0] || null;
  },
  async saveSummary(summary) {
    await _callSummarizer({ action: "saveSummary", summary });
    const entry = { summary, analysis: null };
    _summaryById.set(summary.summaryId, entry);
    const list = _summaryByPassage.get(summary.passageId) || [];
    list.unshift(entry);
    _summaryByPassage.set(summary.passageId, list);
  },
  async saveAnalysis(analysis) {
    await _callSummarizer({ action: "saveAnalysis", analysis });
    const entry = _summaryById.get(analysis.summaryId);
    if (entry) entry.analysis = analysis;
  },
  async analyze({ passageId, summaryText }) {
    return _callSummarizer({ action: "analyze", passageId, summaryText });
  },
};
