"use strict";

/* Grading call (app build). The native side (app-shell) reads the question JSON and the
   grading prompt, then calls the configured LLM provider (Claude CLI or Gemini).
   This layer knows neither the prompt's contents nor where the questions are stored.
   On failure it rejects with an Error that carries the reason. */

window.Grader = {
  async grade({ promptId, promptType, essayText }) {
    return window.webkit.messageHandlers.grader.postMessage({
      action: "grade",
      promptId,
      promptType,
      essayText,
    });
  },
};
