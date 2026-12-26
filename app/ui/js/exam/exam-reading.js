"use strict";

/* Practice test screen, reading: a paragraph with missing letters, or a text with one question.
   Uses the frame and the state of exam.js. */

const DAILY_HEADINGS = {
  notice: "Read a notice.",
  email: "Read an email.",
  post: "Read a social media post.",
  message: "Read a text message.",
};

function renderWordsStep(step) {
  let gap = step.first;
  const text = parseGaps(step.part.text).map((piece) => {
    if (!piece.missing) return escapeHtml(piece.text);
    const index = gap++;
    const length = piece.missing.length;
    // The browser must not help with the spelling.
    return `<span class="gap">${escapeHtml(piece.shown)}<input class="gap-input" data-index="${index}"
      value="${escapeHtml(examState.given[index] || "")}" maxlength="${length}" style="--letters: ${length}"
      aria-label="Question ${index + 1}, ${length} missing letters"
      autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></span>`;
  }).join("");
  show(`<h1 class="exam-heading">Fill in the missing letters in the paragraph.</h1><p class="gap-text">${text}</p>`);

  const inputs = [...document.querySelectorAll(".gap-input")];
  inputs.forEach((input, i) => {
    const onType = (event) => {
      // With a Japanese input method on, the letters can arrive in full width.
      const letters = input.value.normalize("NFKC").trim();
      examState.given[Number(input.dataset.index)] = letters || null;
      const typedToTheEnd = !event.isComposing && letters.length === input.maxLength;
      if (typedToTheEnd && inputs[i + 1]) inputs[i + 1].focus();
    };
    input.addEventListener("input", onType);
    input.addEventListener("compositionend", onType);
  });
  (inputs.find((input) => !input.value) || inputs[0]).focus();
}

function partHtml(part) {
  if (part.type === "academic") {
    const paragraphs = part.body.split("\n\n").map((text) => `<p>${escapeHtml(text)}</p>`).join("");
    return `<h2>${escapeHtml(part.title)}</h2>${paragraphs}`;
  }
  return `<div class="daily-text"><b>${escapeHtml(part.title)}</b>\n\n${escapeHtml(part.body)}</div>`;
}

function renderChoiceStep({ part, question, first }) {
  const heading = part.type === "academic" ? "Read an academic passage." : DAILY_HEADINGS[part.format];
  show(`
    <h1 class="exam-heading">${escapeHtml(heading || "Read a text.")}</h1>
    <div class="exam-split${part.type === "academic" ? " divided" : ""}">
      <div>${partHtml(part)}</div>
      <div><p>${escapeHtml(question.question)}</p>${choicesHtml(question, first)}</div>
    </div>`);
  bindChoices(first);
}
