"use strict";

/* LLM provider configuration bridge (app build). Reads and writes llm.json in the
   app data directory and lets the user test a provider connection before saving. */

window.LlmSettings = {
  async load() {
    return window.webkit.messageHandlers.settings.postMessage({ action: "load" });
  },
  async save({ active, tasks, providers }) {
    return window.webkit.messageHandlers.settings.postMessage({
      action: "save",
      active,
      tasks,
      providers,
    });
  },
  async test({ profile, provider }) {
    return window.webkit.messageHandlers.settings.postMessage({
      action: "test",
      profile,
      provider,
    });
  },
};
