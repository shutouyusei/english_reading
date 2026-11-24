"use strict";

/* Study advice call (app build). The native side (app-shell) pastes the statistics into
   app/prompts/advise.md, calls the configured LLM provider (Claude CLI, Gemini API/CLI/Vertex,
   or OpenAI-compatible endpoint), and appends the answer to advice.jsonl in the data directory.
   On failure it rejects with an Error that carries the reason. */

window.Advisor = {
  /** Active provider info: {provider, profile, providerType, model, configPath}. */
  async info() {
    return window.webkit.messageHandlers.advisor.postMessage({ action: "info" });
  },
  /** The last saved {createdAt, provider, stats, advice}, or null when none has been asked for. */
  async latest() {
    return window.webkit.messageHandlers.advisor.postMessage({ action: "latest" });
  },
  async advise(stats) {
    return window.webkit.messageHandlers.advisor.postMessage({
      action: "advise",
      stats,
      createdAt: new Date().toISOString(),
    });
  },
};
