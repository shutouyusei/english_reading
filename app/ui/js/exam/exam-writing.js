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

const DRAG_START = 5; // pixels; a shorter move is still a click
const DROP_MARGIN = 14;

const capitalized = (text) => text[0].toUpperCase() + text.slice(1);

function renderSentenceStep({ part, key, first }) {
  const words = sentenceWords(part);
  // A word is taken out again by its place, so a saved answer always has one entry per blank.
  let placed = key[0].map((right, i) => examState.given[first]?.[i] || null);
  let slot = 0;
  const reply = parseReply(part.reply)
    .map((piece) => (piece.slot ? `<button class="slot" data-slot="${slot++}"></button>` : escapeHtml(piece.text)));
  show(`
    <h1 class="exam-heading">Make an appropriate sentence.</h1>
    <div class="sentence-task">
      <p>${escapeHtml(part.prompt)}</p>
      <p class="reply">${reply.join("")}</p>
      <div class="word-bank">${words.map((word) => `<button>${escapeHtml(word)}</button>`).join("")}</div>
      <p class="hint">Drag a word to a blank, or select it to put it into the first empty one. To take it out, drag it away
        or select it.</p>
    </div>`);
  const slots = [...document.querySelectorAll(".slot")];
  const bank = [...document.querySelectorAll(".word-bank button")];
  const startsSentence = !parseReply(part.reply)[0].text;

  const place = (next) => {
    placed = next;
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
  slots.forEach((button, i) => onPress(button, () => place(moveWord(placed, placed[i], null))));
  bank.forEach((button, i) => {
    button.onclick = () => {
      const empty = placed.indexOf(null);
      if (empty < 0) return; // only the word that does not belong is left
      place(moveWord(placed, words[i], empty));
    };
  });
  enableDragging(qs(".sentence-task"), {
    slots,
    wordOf: (button) => (slots.includes(button) ? placed[slots.indexOf(button)] : words[bank.indexOf(button)]),
    onDrop: (word, to) => place(moveWord(placed, word, to)),
  });
  place(placed);
}

/** The blank at a point, or the one right next to it. */
function slotAt(slots, x, y) {
  const within = (margin) => slots.findIndex((slot) => {
    const { left, right, top, bottom } = slot.getBoundingClientRect();
    return x >= left - margin && x <= right + margin && y >= top - margin && y <= bottom + margin;
  });
  const exact = within(0);
  return exact >= 0 ? exact : within(DROP_MARGIN);
}

/** Lets the words be dragged. Pointer events, because the native drag and drop belongs to the
    window and not to the page. A press without a move stays a click. Everything is tied to the
    task element, so a drag ends without effect when the time runs out. */
function enableDragging(task, { slots, wordOf, onDrop }) {
  let drag = null; // {id, x, y, button, word, ghost}
  let justDragged = false;
  const mark = (index) => slots.forEach((slot, i) => slot.classList.toggle("target", i === index));
  const stop = () => {
    if (drag?.ghost) {
      drag.ghost.remove();
      drag.button.classList.remove("dragged");
      mark(-1);
    }
    drag = null;
  };
  const start = () => {
    drag.ghost = document.createElement("span");
    drag.ghost.className = "ghost";
    drag.ghost.textContent = drag.word;
    task.append(drag.ghost);
    drag.button.classList.add("dragged");
    task.setPointerCapture(drag.id);
    justDragged = true;
  };

  task.addEventListener("pointerdown", (event) => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    justDragged = false;
    const button = event.target.closest("button");
    const word = button && wordOf(button);
    if (word) drag = { id: event.pointerId, x: event.clientX, y: event.clientY, button, word, ghost: null };
  });
  task.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const { clientX: x, clientY: y } = event;
    if (!(event.buttons & 1)) { // released where the page could not see it
      stop();
      return;
    }
    if (!drag.ghost && Math.hypot(x - drag.x, y - drag.y) < DRAG_START) return;
    if (!drag.ghost) start();
    drag.ghost.style.left = `${x}px`;
    drag.ghost.style.top = `${y}px`;
    mark(slotAt(slots, x, y));
  });
  task.addEventListener("pointerup", (event) => {
    const moved = drag?.ghost && drag.word;
    stop();
    if (!moved) return;
    const to = slotAt(slots, event.clientX, event.clientY);
    onDrop(moved, to < 0 ? null : to);
  });
  task.addEventListener("pointercancel", stop);
  task.addEventListener("lostpointercapture", stop); // comes after pointerup, or instead of it
  // The release of a drag can count as a click, which would take the word out again.
  task.addEventListener("click", (event) => {
    if (justDragged && event.detail > 0) event.stopPropagation();
    justDragged = false;
  }, true);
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
