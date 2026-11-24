"use strict";

/* Simple "Make Problem" modal for Reading, Writing, and Listening screens. */

(function () {
  const TOPICS = ["Science", "Society", "History", "Arts", "Environment"];

  const SKILL_META = {
    reading: {
      heading: "New Reading Passage",
      note: "Generates a 450–500 word passage, 5 questions, and vocabulary notes (usually 20–40s).",
      openLabel: "Solve now",
      openUrl: (id) => `reader.html?id=${encodeURIComponent(id)}&mode=solve`,
    },
    writing: {
      heading: "New Writing Prompt",
      note: "Generates an Email or Academic Discussion prompt (usually 5–15s).",
      openLabel: "Write now",
      openUrl: (id) => `writing-editor.html?id=${encodeURIComponent(id)}`,
    },
    listening: {
      heading: "New Listening Set",
      note: "Generates a spoken script and 6 questions (usually 15–30s).",
      openLabel: "Study script",
      openUrl: (id) => `listening-player.html?id=${encodeURIComponent(id)}&mode=study`,
    },
  };

  function open({ skill, onCreated }) {
    if (!window.Generator) return;
    const meta = SKILL_META[skill];
    if (!meta) return;

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", meta.heading);

    const modal = document.createElement("div");
    modal.className = "modal settings-modal";
    backdrop.appendChild(modal);

    let busy = false;
    let timerId = null;

    const close = () => {
      if (busy) return;
      if (timerId) clearInterval(timerId);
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

    const subtypeField = skill === "writing"
      ? `
        <label>
          <span>Format</span>
          <select id="gen-subtype">
            <option value="">Auto (balance Email &amp; Discussion)</option>
            <option value="email">Email (7 min)</option>
            <option value="discussion">Academic Discussion (10 min)</option>
          </select>
        </label>`
      : skill === "listening"
        ? `
        <label>
          <span>Format</span>
          <select id="gen-subtype">
            <option value="">Auto (balance Lecture &amp; Conversation)</option>
            <option value="lecture">Lecture</option>
            <option value="conversation">Conversation</option>
          </select>
        </label>`
        : "";

    const topicField = skill === "reading" || skill === "listening"
      ? `
        <label>
          <span>Topic</span>
          <select id="gen-topic">
            <option value="">Auto (least used)</option>
            ${TOPICS.map((t) => `<option value="${t}">${t}</option>`).join("")}
          </select>
        </label>`
      : "";

    modal.innerHTML = `
      <div class="settings-header">
        <h2>${escapeHtml(meta.heading)}</h2>
        <button type="button" class="settings-close" aria-label="Close">×</button>
      </div>
      <p class="hint settings-note">${escapeHtml(meta.note)}</p>
      <div class="settings-body" style="margin-top: 12px;">
        ${subtypeField}
        ${topicField}
        <label>
          <span>Theme (optional)</span>
          <input type="text" id="gen-theme" placeholder="Leave blank for AI to pick a fresh theme">
        </label>
      </div>
      <div id="gen-status" class="settings-status"></div>
      <div class="settings-actions">
        <span></span>
        <div class="settings-actions-right">
          <button type="button" id="gen-cancel">Cancel</button>
          <button type="button" id="gen-submit" class="primary">Generate</button>
        </div>
      </div>`;

    const closeBtn = modal.querySelector(".settings-close");
    const cancelBtn = modal.querySelector("#gen-cancel");
    const submitBtn = modal.querySelector("#gen-submit");
    const statusBox = modal.querySelector("#gen-status");

    closeBtn.addEventListener("click", close);
    cancelBtn.addEventListener("click", close);

    submitBtn.addEventListener("click", async () => {
      const subtype = modal.querySelector("#gen-subtype") ? modal.querySelector("#gen-subtype").value : "";
      const topic = modal.querySelector("#gen-topic") ? modal.querySelector("#gen-topic").value : "";
      const theme = modal.querySelector("#gen-theme").value.trim();

      busy = true;
      submitBtn.disabled = true;
      cancelBtn.disabled = true;
      closeBtn.disabled = true;
      const started = Date.now();
      statusBox.className = "settings-status pending";
      statusBox.textContent = "Generating… 0s";
      timerId = setInterval(() => {
        const secs = Math.floor((Date.now() - started) / 1000);
        statusBox.textContent = `Generating… ${secs}s`;
      }, 1000);

      try {
        const created = await window.Generator.generate({ skill, subtype, topic, theme });
        clearInterval(timerId);
        timerId = null;
        busy = false;
        if (typeof onCreated === "function") {
          await onCreated(created);
        }

        const details = [];
        if (created.topic) details.push(created.topic);
        if (created.type) details.push(created.type);
        if (created.wordCount) details.push(`${created.wordCount} words`);
        if (created.vocabCount) details.push(`${created.vocabCount} vocab notes`);
        const sec = created.elapsedMs ? `${(created.elapsedMs / 1000).toFixed(1)}s` : "";

        modal.innerHTML = `
          <div class="settings-header">
            <h2>Problem Created</h2>
            <button type="button" class="settings-close" aria-label="Close">×</button>
          </div>
          <div class="settings-body">
            <p><strong>${escapeHtml(created.title || created.id)}</strong></p>
            <p class="hint">${escapeHtml(details.join(" · "))}${sec ? ` · generated by ${escapeHtml(created.provider || "AI")} in ${escapeHtml(sec)}` : ""}</p>
          </div>
          <div class="settings-actions">
            <span></span>
            <div class="settings-actions-right">
              <button type="button" id="gen-done">Done</button>
              <a class="button primary" href="${meta.openUrl(created.id)}">${escapeHtml(meta.openLabel)}</a>
            </div>
          </div>`;

        modal.querySelector(".settings-close").addEventListener("click", close);
        modal.querySelector("#gen-done").addEventListener("click", close);
      } catch (err) {
        clearInterval(timerId);
        timerId = null;
        busy = false;
        submitBtn.disabled = false;
        cancelBtn.disabled = false;
        closeBtn.disabled = false;
        statusBox.className = "settings-status error";
        statusBox.textContent = err && err.message ? err.message : String(err);
      }
    });

    document.body.appendChild(backdrop);
    const themeInput = modal.querySelector("#gen-theme");
    if (themeInput) themeInput.focus();
  }

  window.GeneratorModal = { open };
})();
