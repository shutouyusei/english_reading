"use strict";

/* Simplified in-app AI Settings modal supporting Antigravity (agy), Gemini API, and Claude CLI.
   Never displays or receives raw stored API keys; new keys are saved to macOS Keychain
   when available. */

(function () {
  const SUPPORTED_PROFILES = [
    { key: "agy-cli", title: "Antigravity (agy)", type: "agy_cli" },
    { key: "gemini-api", title: "Gemini API", type: "gemini_api" },
    { key: "claude-cli", title: "Claude CLI", type: "claude_cli" },
  ];

  const VALID_KEYS = new Set(SUPPORTED_PROFILES.map((p) => p.key));

  const GEMINI_API_MODELS = [
    { value: "gemini-3.8-flash", label: "gemini-3.8-flash — Fast & capable (recommended)" },
    { value: "gemini-3.1-flash-lite", label: "gemini-3.1-flash-lite — Lightest" },
    { value: "gemini-4-argon", label: "gemini-4-argon — Paid tier (fast)" },
    { value: "gemini-4-carbon", label: "gemini-4-carbon — Paid tier (highest quality)" },
  ];

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj || {}));
  }

  function modelSelectHtml(currentModel, models, fallbackDefault) {
    const knownValues = models.map((m) => m.value);
    const hasCustom = Boolean(currentModel) && !knownValues.includes(currentModel);
    const selected = hasCustom ? "__custom__" : (currentModel || fallbackDefault);

    const options = models.map((m) =>
      `<option value="${escapeHtml(m.value)}"${selected === m.value ? " selected" : ""}>${escapeHtml(m.label)}</option>`);
    options.push(`<option value="__custom__"${selected === "__custom__" ? " selected" : ""}>Custom model…</option>`);

    return `
      <label>
        <span>Model</span>
        <select id="model-preset">${options.join("")}</select>
      </label>
      <label id="custom-model-wrap"${hasCustom ? "" : " hidden"}>
        <span>Custom model ID</span>
        <input type="text" id="model-custom" value="${escapeHtml(hasCustom ? currentModel : "")}" placeholder="e.g. gemini-3.8-flash">
      </label>`;
  }

  function apiKeyFieldHtml(entry, state, secretDraft) {
    const storage = entry.apiKeyStorage || "none";
    const isCleared = Boolean(secretDraft.clear_api_key);
    const hasSaved = !isCleared && (storage === "keychain" || storage === "file");
    const envLabel = entry.api_key_env || "GEMINI_API_KEY";

    let statusLine;
    if (isCleared) {
      statusLine = "Saved key will be removed when you click Save.";
    } else if (storage === "keychain") {
      statusLine = "Saved in macOS Keychain.";
    } else if (storage === "file") {
      statusLine = "Saved locally in llm.json (0600).";
    } else if (storage === "env") {
      statusLine = `Using ${envLabel} from environment.`;
    } else {
      statusLine = state.keychainAvailable
        ? "Stored encrypted in macOS Keychain. Get a key at aistudio.google.com/apikey"
        : "Saved locally (0600). Get a key at aistudio.google.com/apikey";
    }

    const placeholder = hasSaved
      ? "Leave blank to keep saved key"
      : (storage === "env" ? `Optional (overrides ${envLabel})` : "Paste Gemini API key");

    return `
      <label>
        <span>API Key</span>
        <div class="secret-row">
          <input type="password" id="api-key-input" value="${escapeHtml(secretDraft.api_key || "")}" placeholder="${escapeHtml(placeholder)}" autocomplete="off">
          <button type="button" class="toggle-secret">Show</button>
        </div>
        <span class="field-hint">
          ${escapeHtml(statusLine)}
          ${hasSaved ? ` <button type="button" class="link-btn" id="clear-api-key">Clear</button>` : ""}
        </span>
      </label>`;
  }

  function formatProviderPill(resolved) {
    if (!resolved) return "AI";
    const grade = resolved.grade && resolved.grade.provider;
    const advise = resolved.advise && resolved.advise.provider;
    if (grade && advise && grade !== advise) {
      return `Grade: ${grade} · Advice: ${advise}`;
    }
    return advise || grade || "AI";
  }

  async function openModal(onSaved) {
    if (!window.LlmSettings) return;
    let state;
    try {
      state = await window.LlmSettings.load();
    } catch (err) {
      alert(`Could not load AI settings: ${err && err.message ? err.message : err}`);
      return;
    }

    const providers = {
      "agy-cli": clone((state.providers && state.providers["agy-cli"]) || {
        type: "agy_cli",
        label: "Antigravity (agy)",
      }),
      "gemini-api": clone((state.providers && state.providers["gemini-api"]) || {
        type: "gemini_api",
        label: "Gemini",
        model: "gemini-3.8-flash",
      }),
      "claude-cli": clone((state.providers && state.providers["claude-cli"]) || {
        type: "claude_cli",
        label: "Claude",
      }),
    };

    const pickTask = (val) => (VALID_KEYS.has(val) ? val : "");
    const draft = {
      active: VALID_KEYS.has(state.active) ? state.active : "agy-cli",
      tasks: {
        grade: pickTask(state.tasks && state.tasks.grade),
        advise: pickTask(state.tasks && state.tasks.advise),
        generate: pickTask(state.tasks && state.tasks.generate),
      },
      providers,
    };
    const secretDraft = { api_key: "", clear_api_key: false };

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", "AI Settings");

    const modal = document.createElement("div");
    modal.className = "modal settings-modal";
    backdrop.appendChild(modal);

    const close = () => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKeyDown);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });

    const envWarnings = [];
    if (state.env && state.env.provider) envWarnings.push(`TOEFL_LLM_PROVIDER=${state.env.provider}`);
    if (state.env && state.env.gradeProvider) envWarnings.push(`TOEFL_LLM_GRADE_PROVIDER=${state.env.gradeProvider}`);
    if (state.env && state.env.adviseProvider) envWarnings.push(`TOEFL_LLM_ADVISE_PROVIDER=${state.env.adviseProvider}`);
    if (state.env && state.env.generateProvider) envWarnings.push(`TOEFL_LLM_GENERATE_PROVIDER=${state.env.generateProvider}`);

    let advancedOpen = Boolean(draft.tasks.grade || draft.tasks.advise || draft.tasks.generate);

    function syncActiveDraft() {
      const entry = draft.providers[draft.active];
      if (!entry) return;

      if (draft.active === "gemini-api") {
        const preset = modal.querySelector("#model-preset");
        const custom = modal.querySelector("#model-custom");
        if (preset) {
          const chosen = preset.value === "__custom__" ? (custom ? custom.value.trim() : "") : preset.value;
          if (chosen) entry.model = chosen;
          else delete entry.model;
        }
        const keyInput = modal.querySelector("#api-key-input");
        if (keyInput) {
          const val = keyInput.value.trim();
          secretDraft.api_key = val;
          if (val) secretDraft.clear_api_key = false;
        }
      } else {
        const modelInput = modal.querySelector("#cli-model-input");
        if (modelInput) {
          const val = modelInput.value.trim();
          if (val) entry.model = val;
          else delete entry.model;
        }
        const binInput = modal.querySelector("#cli-binary-input");
        if (binInput) {
          const val = binInput.value.trim();
          if (val) entry.binary = val;
          else delete entry.binary;
        }
      }

      const timeoutInput = modal.querySelector("#timeout-input");
      if (timeoutInput) {
        const num = Number.parseInt(timeoutInput.value, 10);
        if (Number.isFinite(num) && num > 0) entry.timeout_seconds = num;
        else delete entry.timeout_seconds;
      }

      const gradeSel = modal.querySelector("#task-grade-select");
      const adviseSel = modal.querySelector("#task-advise-select");
      const generateSel = modal.querySelector("#task-generate-select");
      if (gradeSel) draft.tasks.grade = gradeSel.value;
      if (adviseSel) draft.tasks.advise = adviseSel.value;
      if (generateSel) draft.tasks.generate = generateSel.value;

      const advEl = modal.querySelector(".settings-advanced");
      if (advEl) advancedOpen = advEl.open;
    }

    function buildSubmitProvider(key) {
      const base = clone(draft.providers[key]);
      delete base.hasStoredApiKey;
      delete base.apiKeyStorage;
      delete base.hasStoredAccessToken;
      delete base.accessTokenStorage;
      if (key === "gemini-api") {
        if (secretDraft.clear_api_key) base.clear_api_key = true;
        else if (secretDraft.api_key) base.api_key = secretDraft.api_key;
      }
      return base;
    }

    function setStatus(kind, message) {
      const box = modal.querySelector("#settings-status");
      if (!box) return;
      box.className = `settings-status ${kind}`;
      box.textContent = message;
    }

    function render(initialError) {
      const entry = draft.providers[draft.active];
      const val = (k, fallback = "") => escapeHtml(entry[k] == null ? fallback : String(entry[k]));

      const switcher = SUPPORTED_PROFILES.map((p) => {
        const on = p.key === draft.active ? " on" : "";
        return `<button type="button" class="provider-choice${on}" data-profile="${p.key}">${escapeHtml(p.title)}</button>`;
      }).join("");

      let mainFields = "";
      if (draft.active === "agy-cli") {
        mainFields = `
          <p class="hint settings-note">Uses your local Antigravity CLI (<code>agy</code>) login — no API key needed.</p>
          <label>
            <span>Model (optional)</span>
            <input type="text" id="cli-model-input" value="${val("model")}" placeholder="Leave blank for your default agy model">
          </label>`;
      } else if (draft.active === "gemini-api") {
        mainFields = modelSelectHtml(entry.model || "gemini-3.8-flash", GEMINI_API_MODELS, "gemini-3.8-flash")
          + apiKeyFieldHtml(entry, state, secretDraft);
      } else {
        mainFields = `<p class="hint settings-note">Uses your local Claude Code (<code>claude</code>) login — no API key needed.</p>`;
      }

      const taskOptions = (selected) => `
        <option value=""${!selected ? " selected" : ""}>Same as main</option>
        <option value="agy-cli"${selected === "agy-cli" ? " selected" : ""}>Antigravity (agy)</option>
        <option value="gemini-api"${selected === "gemini-api" ? " selected" : ""}>Gemini API</option>
        <option value="claude-cli"${selected === "claude-cli" ? " selected" : ""}>Claude CLI</option>`;

      const cliBinPlaceholder = draft.active === "agy-cli"
        ? "Auto-detect (~/.local/bin/agy)"
        : "Auto-detect (~/.local/bin/claude)";

      modal.innerHTML = `
        <div class="settings-header">
          <h2>AI Settings</h2>
          <button type="button" class="settings-close" aria-label="Close">×</button>
        </div>
        ${envWarnings.length ? `<p class="settings-banner">Environment variable set (${escapeHtml(envWarnings.join(", "))}) — overrides saved settings.</p>` : ""}
        <div class="provider-switch" role="tablist">${switcher}</div>
        <div class="settings-body">${mainFields}</div>
        <details class="settings-advanced"${advancedOpen ? " open" : ""}>
          <summary>Advanced</summary>
          <div class="settings-advanced-body">
            ${draft.active !== "gemini-api" ? `
              <label>
                <span>CLI binary path (optional)</span>
                <input type="text" id="cli-binary-input" value="${val("binary")}" placeholder="${escapeHtml(cliBinPlaceholder)}">
              </label>` : ""}
            <div class="settings-grid">
              <label>
                <span>Writing grader</span>
                <select id="task-grade-select">${taskOptions(draft.tasks.grade)}</select>
              </label>
              <label>
                <span>Dashboard advisor</span>
                <select id="task-advise-select">${taskOptions(draft.tasks.advise)}</select>
              </label>
            </div>
            <label>
              <span>Make Problem generator</span>
              <select id="task-generate-select">${taskOptions(draft.tasks.generate)}</select>
            </label>
            <label class="settings-timeout">
              <span>Timeout (seconds)</span>
              <input type="number" id="timeout-input" min="5" max="600" value="${val("timeout_seconds", "180")}">
            </label>
          </div>
        </details>
        <div id="settings-status" class="settings-status${initialError ? " error" : ""}">${escapeHtml(initialError || "")}</div>
        <div class="settings-actions">
          <button type="button" id="settings-test">Test</button>
          <div class="settings-actions-right">
            <button type="button" id="settings-cancel">Cancel</button>
            <button type="button" id="settings-save" class="primary">Save</button>
          </div>
        </div>`;

      modal.querySelector(".settings-close").addEventListener("click", close);
      modal.querySelector("#settings-cancel").addEventListener("click", close);

      for (const btn of modal.querySelectorAll(".provider-choice")) {
        btn.addEventListener("click", () => {
          if (btn.dataset.profile === draft.active) return;
          syncActiveDraft();
          draft.active = btn.dataset.profile;
          render("");
        });
      }

      const preset = modal.querySelector("#model-preset");
      const customWrap = modal.querySelector("#custom-model-wrap");
      if (preset && customWrap) {
        preset.addEventListener("change", () => {
          customWrap.hidden = preset.value !== "__custom__";
          if (!customWrap.hidden) {
            const input = modal.querySelector("#model-custom");
            if (input) input.focus();
          }
        });
      }

      const toggleBtn = modal.querySelector(".toggle-secret");
      if (toggleBtn) {
        toggleBtn.addEventListener("click", () => {
          const input = modal.querySelector("#api-key-input");
          if (!input) return;
          const hidden = input.type === "password";
          input.type = hidden ? "text" : "password";
          toggleBtn.textContent = hidden ? "Hide" : "Show";
        });
      }

      const clearBtn = modal.querySelector("#clear-api-key");
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          syncActiveDraft();
          secretDraft.clear_api_key = true;
          secretDraft.api_key = "";
          render("");
        });
      }

      const testBtn = modal.querySelector("#settings-test");
      const saveBtn = modal.querySelector("#settings-save");

      testBtn.addEventListener("click", async () => {
        syncActiveDraft();
        testBtn.disabled = true;
        saveBtn.disabled = true;
        setStatus("pending", "Testing connection…");
        try {
          const res = await window.LlmSettings.test({
            profile: draft.active,
            provider: buildSubmitProvider(draft.active),
          });
          const modelNote = res.model ? ` (${res.model})` : "";
          setStatus("ok", `Connected to ${res.provider}${modelNote} in ${res.latencyMs}ms.`);
        } catch (err) {
          setStatus("error", err && err.message ? err.message : String(err));
        } finally {
          testBtn.disabled = false;
          saveBtn.disabled = false;
        }
      });

      saveBtn.addEventListener("click", async () => {
        syncActiveDraft();
        testBtn.disabled = true;
        saveBtn.disabled = true;
        setStatus("pending", "Saving…");
        try {
          const saved = await window.LlmSettings.save({
            active: draft.active,
            tasks: draft.tasks,
            providers: {
              "agy-cli": buildSubmitProvider("agy-cli"),
              "gemini-api": buildSubmitProvider("gemini-api"),
              "claude-cli": buildSubmitProvider("claude-cli"),
            },
          });
          updateHeaderPill(saved && saved.resolved);
          if (typeof onSaved === "function") onSaved(saved);
          close();
        } catch (err) {
          setStatus("error", err && err.message ? err.message : String(err));
          testBtn.disabled = false;
          saveBtn.disabled = false;
        }
      });
    }

    document.body.appendChild(backdrop);
    render(state.configError || "");
  }

  function updateHeaderPill(resolved) {
    const pill = document.querySelector("#provider-pill");
    if (!pill) return;
    pill.textContent = formatProviderPill(resolved);
  }

  async function initHeader(onSaved) {
    const btn = document.querySelector("#open-settings");
    if (btn) {
      btn.addEventListener("click", () => openModal(onSaved));
    }
    if (window.LlmSettings) {
      try {
        const state = await window.LlmSettings.load();
        updateHeaderPill(state && state.resolved);
      } catch (err) {
        console.warn("Could not load AI provider summary:", err);
      }
    }
  }

  window.SettingsModal = { open: openModal, initHeader, updateHeaderPill, formatProviderPill };
})();
