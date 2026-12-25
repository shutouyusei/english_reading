"use strict";

/* Practice test screen, writing: sentences to put in order, an email and a post in a discussion.
   Each task is one module. The two texts are saved but not scored.
   Uses the frame and the state of exam.js. */

function renderWritingStart() {
  const { exam } = examState;
  const rows = exam.modules.map((module, i) =>
    `<tr><td>${moduleName(exam, i)}</td><td>${module.minutes} minutes</td></tr>`);
  show(`
    <div class="exam-page-text">
      <h1>${escapeHtml(exam.title)}</h1>
      <p>${countQuestions(exam).total} questions, ${exam.minutes} minutes, in ${exam.modules.length} tasks. The clock
        starts when you select <b>Continue</b>.</p>
      <table>${rows.join("")}</table>
      <p>Each task has its own time. You cannot go back to a task after you submit it. When the time is
        up, your answers are submitted as they are.</p>
      <p>The sentences are scored at the end. The email and the discussion post are saved, but not scored.</p>
      <p class="hint">Follows the writing section of the 2026 TOEFL iBT. The time for Build a Sentence is an
        estimate, not an official one.</p>
      <p class="hint">⚠️ All content is AI-generated. Unofficial material, not affiliated with ETS or TOEFL.</p>
    </div>`);
  setButtons({ quit: { label: "Home", run: goHome }, next: { label: "Continue", run: () => startModule(0) } });
}

/* ---------- Build a Sentence ---------- */

const capitalized = (text) => text[0].toUpperCase() + text.slice(1);

function renderSentenceStep({ part, key, first }) {
  const words = sentenceWords(part);
  // A word is taken out again by its place, so a saved answer always has one entry per blank.
  const placed = key[0].map((right, i) => examState.given[first]?.[i] || null);
  let slot = 0;
  const reply = parseReply(part.reply)
    .map((piece) => (piece.slot ? `<button class="slot" data-slot="${slot++}"></button>` : escapeHtml(piece.text)));
  show(`
    <h1 class="exam-heading">Make an appropriate sentence.</h1>
    <div class="sentence-task">
      <p>${escapeHtml(part.prompt)}</p>
      <p class="reply">${reply.join("")}</p>
      <div class="word-bank">${words.map((word) => `<button>${escapeHtml(word)}</button>`).join("")}</div>
      <p class="hint">Select a word to put it into the first empty blank. Select it there to take it out.</p>
    </div>`);
  const slots = [...document.querySelectorAll(".slot")];
  const bank = [...document.querySelectorAll(".word-bank button")];
  const startsSentence = !parseReply(part.reply)[0].text;

  const update = () => {
    slots.forEach((button, i) => {
      const word = placed[i];
      button.textContent = word && i === 0 && startsSentence ? capitalized(word) : word || "";
      button.classList.toggle("filled", Boolean(word));
      button.setAttribute("aria-label", word ? `Blank ${i + 1}: ${word}` : `Blank ${i + 1}, empty`);
    });
    bank.forEach((button, i) => { button.disabled = placed.includes(words[i]); });
    examState.given[first] = placed.some(Boolean) ? [...placed] : null;
  };
  // The next blank can move below the pointer, so a double click must count only once.
  slots.forEach((button, i) => onPress(button, () => { placed[i] = null; update(); }));
  bank.forEach((button, i) => {
    button.onclick = () => {
      const empty = placed.indexOf(null);
      if (empty < 0) return; // only the word that does not belong is left
      placed[empty] = words[i];
      update();
    };
  });
  update();
}

/* ---------- Email and discussion ---------- */

function emailHtml(part) {
  return `
    <p>${escapeHtml(part.situation)}</p>
    <p>${escapeHtml(part.instruction)} In your email, do the following.</p>
    <ul>${part.points.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ul>
    <p>Write as much as you can and in complete sentences.</p>`;
}

function postHtml({ name, text }) {
  return `<p class="post"><b>${escapeHtml(name)}</b>${escapeHtml(text)}</p>`;
}

function discussionHtml(part) {
  return `
    <p>Your professor is teaching a class on ${escapeHtml(part.course)}. Write a post responding to the
      professor’s question. In your response, you should do the following.</p>
    <ul><li>Express and support your opinion.</li>
      <li>Make a contribution to the discussion in your own words.</li></ul>
    <p>An effective response will contain at least 100 words.</p>
    ${postHtml(part.professor)}`;
}

const wordsLabel = (text) => {
  const count = countWords(text);
  return `${count} word${count === 1 ? "" : "s"}`;
};

function renderTextStep({ part, first }) {
  const isEmail = part.type === "email";
  const above = isEmail
    ? `<p class="mail-head"><b>To:</b> ${escapeHtml(part.to)}<br><b>Subject:</b> ${escapeHtml(part.subject)}</p>`
    : part.students.map(postHtml).join("");
  // Nothing may help with the spelling.
  show(`
    <h1 class="exam-heading">${isEmail ? "Write an email." : "Write a post for a class discussion."}</h1>
    <div class="exam-split divided">
      <div>${isEmail ? emailHtml(part) : discussionHtml(part)}</div>
      <div class="writing-side">${above}
        <textarea id="response" aria-label="Your response" autocomplete="off" autocorrect="off"
          autocapitalize="off" spellcheck="false"></textarea>
        <p id="word-count"></p></div>
    </div>`);
  qs("#q-pos").textContent = "";
  const input = qs("#response");
  const update = () => {
    examState.given[first] = input.value.trim() ? input.value : null;
    qs("#word-count").textContent = wordsLabel(input.value);
  };
  input.value = examState.given[first] || "";
  input.addEventListener("input", () => {
    update();
    setQuit(); // someone who goes on writing no longer wants to quit
  });
  update();
  input.focus();
}

function renderTextCheck() {
  const [text] = examState.given;
  show(`
    <div class="exam-page-text">
      <h1>Submit</h1>
      <p>${text ? `You have written ${wordsLabel(text)}.` : "You have not written anything yet."}</p>
      <p>After you submit, you cannot come back to this task.</p>
    </div>`);
  setButtons({
    quit: quitAction(),
    back: { label: "Previous", run: () => goTo(0) },
    next: { label: "Submit", run: () => finishModule(false) },
  });
}

/* ---------- Result ---------- */

function renderWritingResult(elapsedSec) {
  const { exam, finished } = examState;
  const rows = finished.map((module, i) => {
    const value = isWritten(exam.modules[i].parts[0])
      ? `${wordsLabel(module.answers[0])}, not scored` : `${module.score} of ${module.total}`;
    return `<tr><td>${moduleName(exam, i)}</td><td>${value}</td></tr>`;
  });
  setModuleName("");
  show(`
    <div class="exam-page-text">
      <h1>Result</h1>
      <p>${timeUpText()}Time ${formatElapsed(elapsedSec)}</p>
      <table>${rows.join("")}</table>
      <p class="hint" id="save-status"></p>
    </div>`);
}
