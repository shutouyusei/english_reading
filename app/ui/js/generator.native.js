"use strict";

/* Problem generation bridge (app build). Uses the configured AI provider (Gemini API or
   Claude CLI) to generate a new Reading, Writing, or Listening problem, validate it,
   save it under docs/data/<skill>/, and update index.json. */

window.Generator = {
  async generate({ skill, subtype, topic, theme }) {
    return window.webkit.messageHandlers.generator.postMessage({
      action: "generate",
      skill,
      subtype: subtype || "",
      topic: topic || "",
      theme: theme || "",
    });
  },
};
