"use strict";

/* Practice test screen, listening: check that the audio is there -> for each part: the clip,
   once, then its questions, each against its own clock. There is no way back.
   A speaking test runs the same way, but the answers are recorded (exam-speaking.js).
   Uses the frame and the state of exam.js. */

const LAST_SECONDS = 5;
const TIMEOUT_LOCK_MS = 1000;
const STALL_MS = 4000;
const SILENT_END_SECONDS = 0.4; // make_audio.py ends every clip with a longer silence
const RESPONSE_HEADING = "Choose the best response.";
const audioState = { manifest: null, player: null, stallId: null };

/* ---------- Is the audio there? ---------- */

const audioPath = (file) => `audio/${examState.exam.id}/${file}`;

async function everyFileThere({ sample, clips }) {
  const files = [sample, ...Object.values(clips).map((clip) => clip.file)];
  const found = await Promise.all(files.map(async (file) => {
    const res = await fetch(`${DATA_ROOT}${audioPath(encodeURIComponent(file))}`);
    await res.arrayBuffer();
    return res.ok;
  }));
  return found.every(Boolean);
}

/** Runs begin() if every clip is there, and explains how to make them otherwise. */
async function withAudio(begin) {
  try {
    const manifest = await loadData(audioPath("manifest.json"));
    audioState.manifest = await everyFileThere(manifest) ? manifest : null;
  } catch {
    audioState.manifest = null; // not made yet, or damaged
  }
  if (audioReady(examState.exam, audioState.manifest)) {
    begin();
    return;
  }
  show(`
    <div class="exam-page-text">
      <h1>${escapeHtml(examState.exam.title)}</h1>
      <p>The audio of this test is ${audioState.manifest ? "out of date" : "not on this computer yet"}.
        Run this command in the folder of the app:</p>
      <pre class="command">uv run scripts/make_audio.py ${escapeHtml(examState.exam.id)}</pre>
      <p>The first time, it also downloads the speech model (about 350 MB).</p>
      <p><button id="check-audio">Check again</button></p>
    </div>`);
  qs("#check-audio").onclick = () => withAudio(begin);
  setButtons({ quit: { label: "Home", run: goHome }, next: { label: "Continue", run: null } });
}

/* ---------- Start ---------- */

function renderListeningStart() {
  const { exam } = examState;
  show(`
    <div class="exam-page-text">
      <h1>${escapeHtml(exam.title)}</h1>
      <p>${countQuestions(exam).total} questions, about ${exam.minutes} minutes, in ${exam.modules.length} modules.</p>
      <p><button id="play-sample">Play a sample</button> <span id="sample-status">Set the volume before you start.</span></p>
      ${taskTableHtml(exam)}
      <p>You hear each recording once. Then the question appears, and the clock shows the time for it.
        When the time is up, the test goes on by itself. You cannot go back to an earlier question.</p>
      <p class="hint">Follows the listening section of the 2026 TOEFL iBT. The time for a question is an
        estimate, not an official one. The voices are made by a computer.</p>
      <p class="hint">⚠️ All content is AI-generated. Unofficial material, not affiliated with ETS or TOEFL.</p>
    </div>`);
  bindSample();
  setButtons({ quit: { label: "Home", run: goHome }, next: { label: "Continue", run: () => startModule(0) } });
}

function bindSample() {
  qs("#play-sample").onclick = () => playClip(audioState.manifest.sample, {
    onEnd: () => {},
    onFail: () => { qs("#sample-status").textContent = "The sample could not be played."; },
  });
}

/* ---------- Sound ---------- */

function stopClip() {
  if (!audioState.player) return;
  const { player } = audioState;
  audioState.player = null; // its events are ignored from now on
  clearTimeout(audioState.stallId);
  player.pause();
  player.removeAttribute("src");
  player.load(); // lets go of the sound, so that neither a late event nor a media key can play it
}

/** Plays a clip from a position in seconds. onFail gets the position where it stopped. */
function playClip(file, { from = 0, onEnd, onFail }) {
  stopClip();
  const player = new Audio();
  audioState.player = player;
  let position = from;
  const finish = (report) => {
    if (audioState.player !== player) return;
    stopClip();
    report();
  };
  const fail = () => finish(() => onFail(position));
  // On a busy computer the sound can stop without any event. The test must not wait for ever.
  const watch = () => {
    clearTimeout(audioState.stallId);
    audioState.stallId = setTimeout(() => {
      if (player.duration - position < SILENT_END_SECONDS) finish(onEnd);
      else fail();
    }, STALL_MS);
  };
  player.ontimeupdate = () => {
    if (audioState.player !== player || player.currentTime <= position) return;
    position = player.currentTime;
    watch();
  };
  player.onended = () => finish(onEnd);
  player.onerror = fail;
  // Nothing here pauses a clip, but a media key or unplugged headphones can.
  player.onpause = () => { if (!player.ended) fail(); };
  // The position can only be set once the length is known. Set earlier, the clip starts at 0.
  player.onloadedmetadata = () => {
    if (audioState.player !== player) return;
    if (from) player.currentTime = from;
    player.play().catch(fail);
  };
  player.preload = "auto";
  player.src = `${DATA_ROOT}${audioPath(encodeURIComponent(file))}`;
  player.load();
  watch();
}

/** Without this, the media keys could stop a clip, wind it back or start it again. */
function ignoreMediaKeys() {
  for (const action of ["play", "pause", "stop", "seekbackward", "seekforward", "seekto", "previoustrack", "nexttrack"]) {
    try {
      navigator.mediaSession.setActionHandler(action, () => {});
    } catch { /* not known to this system */ }
  }
}

/* ---------- One step ---------- */

function goToListening(index, { afterTimeout = false } = {}) {
  const { steps, preview } = examState;
  examState.current = index;
  stopClock();
  if (index === steps.length) {
    if (preview) goHome();
    else finishModule(examState.timeouts > 0);
    return;
  }
  const step = steps[index];
  qs("#q-pos").textContent = questionRange(step);
  const isNewPart = index === 0 || steps[index - 1].part !== step.part;
  if (isNewPart) listenTo(step);
  else renderAnswering(step, afterTimeout);
}

function listenTo(step, from = 0) {
  renderListening(step.part);
  const partIndex = examState.exam.modules[examState.moduleIndex].parts.indexOf(step.part);
  playClip(clipFor(audioState.manifest, examState.moduleIndex, partIndex, step.part), {
    from,
    onEnd: () => renderAnswering(step),
    onFail: (position) => renderClipFailed(step, position),
  });
}

/** The people who speak: one figure, or two for a conversation. */
function speakersHtml(part) {
  const figure = '<svg viewBox="0 0 100 130" aria-hidden="true"><circle cx="50" cy="34" r="24"/><path d="M6 130c0-38 18-60 44-60s44 22 44 60z"/></svg>';
  return `<div class="speakers">${part.type === "conversation" ? figure + figure : figure}</div>`;
}

function renderPart(part, html) {
  if (isSpoken(part)) {
    renderSpokenPart(part, html);
    return;
  }
  show(`
    <h1 class="exam-heading">${escapeHtml(part.setting || RESPONSE_HEADING)}</h1>
    <div class="exam-split"><div>${speakersHtml(part)}</div><div>${html}</div></div>`);
}

function renderListening(part) {
  const introduction = isSpoken(part) && part.setting ? `<p>${escapeHtml(part.setting)}</p>` : "";
  renderPart(part, `${introduction}<p class="hint" role="status">Listen.</p>`);
  setButtons({ quit: quitAction() });
}

function renderClipFailed(step, position) {
  renderPart(step.part, `
    <p>The recording stopped. It goes on from the same place.</p>
    <p><button id="resume-clip">Try again</button></p>`);
  qs("#resume-clip").onclick = () => listenTo(step, position);
  setButtons({ quit: quitAction() });
}

function renderAnswering(step, afterTimeout = false) {
  if (isSpoken(step.part)) {
    renderSpeaking(step);
    return;
  }
  const { current, steps, preview } = examState;
  const { part, question, first } = step;
  renderPart(part, `${question.question ? `<p>${escapeHtml(question.question)}</p>` : ""}${choicesHtml(question, first)}`);
  bindChoices(first);
  const label = preview && current === steps.length - 1 ? "Close" : "Next";
  const next = { label, run: () => goToListening(current + 1) };
  setButtons({ quit: quitAction(), next: afterTimeout ? { label } : next });
  if (afterTimeout) {
    // When the time ends during a click on "Next", that click must not skip this question.
    setTimeout(() => {
      if (examState.current === current) setButtons({ quit: quitAction(), next });
    }, TIMEOUT_LOCK_MS);
  }
  if (!preview) {
    runClock(answerSeconds(part), LAST_SECONDS, () => {
      examState.timeouts += 1;
      goToListening(current + 1, { afterTimeout: true });
    });
  }
}

ignoreMediaKeys();
