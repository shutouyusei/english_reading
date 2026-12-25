"use strict";

/* Practice test screen, speaking: after each clip the answer is recorded until its time is up.
   The clips are played by exam-listening.js. The recordings stay in memory until the test is
   finished, and are then saved but not scored. The screen follows the one in the ETS test overview:
   the picture in the middle and the time below it. Uses the frame and the state of exam.js. */

const SPEAKING_HEADINGS = { repeat: "Listen and repeat only once.", interview: "Answer the interviewer’s questions." };
const METER_MS = 100;
const METER_FLOOR_DB = -50;
const NOTHING_HEARD = 0.001; // even a silent room is louder, but a muted microphone is not
const NOTHING_HEARD_MS = 3000;
const LAST_SOUND_MS = 3000;
const SOUND_BITS_PER_SECOND = 64000;
const micState = { stream: null, context: null, analyser: null };
const pictureState = { svg: "" };
const recordingState = { files: [] }; // one {name, blob} or null for each answer, at the end

/* ---------- Start ---------- */

function renderSpeakingStart() {
  const { exam } = examState;
  show(`
    <div class="exam-page-text">
      ${startHeadingHtml()}
      <p>${countQuestions(exam).total} questions, about ${exam.minutes} minutes, in ${exam.modules.length} tasks.</p>
      <p><button id="play-sample">Play a sample</button> <span id="sample-status">Set the volume before you start.</span></p>
      ${taskTableHtml(exam)}
      <p>You hear each recording once. Then speak at once: your answer is recorded until the time is up, and
        the test goes on by itself. Select <b>Next</b> if you have finished earlier. You cannot go back.</p>
      <p>Your answers are saved on this computer, but not scored. You can listen to them at the end.</p>
      <p class="hint">Follows the speaking section of the 2026 TOEFL iBT. The voices are made by a computer.</p>
      <p class="hint">⚠️ All content is AI-generated. Unofficial material, not affiliated with ETS or TOEFL.</p>
    </div>`);
  bindSample();
  setButtons({
    quit: { label: "Home", run: goHome },
    next: { label: "Continue", run: () => withMic(() => startModule(0)) },
  });
}

/* ---------- Picture ---------- */

/** Reads the picture of the sentences to repeat. Shows an error and returns false if there is none. */
async function loadPicture() {
  const name = `exam/${examState.exam.id}.svg`;
  try {
    const res = await fetch(`${DATA_ROOT}${name}`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    pictureState.svg = await res.text();
    return true;
  } catch (err) {
    renderExamError(`Could not load the picture ${name} (${err.message}).`);
    return false;
  }
}

/** Gives the things that a sentence is about their colours and an outline. The rest stays grey. */
function highlightSpots(picture, spots) {
  for (const name of spots) {
    const spot = picture.querySelector(`[data-spot="${CSS.escape(name)}"]`);
    if (!spot) continue; // the validator reports it
    const outline = spot.cloneNode(true);
    outline.removeAttribute("data-spot");
    outline.setAttribute("class", "spot-outline");
    spot.before(outline);
    spot.querySelectorAll("[data-color]").forEach((shape) => shape.setAttribute("fill", shape.dataset.color));
  }
}

function renderSpokenPart(part, html) {
  const isRepeat = part.type === "repeat";
  show(`
    <h1 class="exam-heading">${SPEAKING_HEADINGS[part.type]}</h1>
    <div class="speaking-stage">
      <div class="picture">${isRepeat ? pictureState.svg : speakersHtml(part)}</div>
      <div class="speaking-status">${html}</div>
    </div>`);
  if (isRepeat) highlightSpots(qs(".picture"), part.spots);
}

/* ---------- Microphone ---------- */

async function openMic() {
  closeMic();
  // The filters are made for calls: they turn other sounds down and change the voice.
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  micState.stream = await navigator.mediaDevices.getUserMedia({ audio });
  micState.context = new AudioContext();
  micState.analyser = micState.context.createAnalyser();
  micState.context.createMediaStreamSource(micState.stream).connect(micState.analyser);
}

function closeMic() {
  micState.stream?.getTracks().forEach((track) => track.stop());
  micState.context?.close();
  Object.assign(micState, { stream: null, context: null, analyser: null });
}

/** Runs begin() with an open microphone, and explains what to do when there is none. */
async function withMic(begin) {
  stopClip();
  setButtons({ quit: { label: "Home", run: goHome }, next: { label: "Continue", run: null } });
  try {
    await openMic();
  } catch (err) {
    closeMic();
    renderNoMic(err, begin);
    return;
  }
  begin();
}

function renderNoMic(err, begin) {
  const reason = err.name === "NotAllowedError"
    ? `The app may not use the microphone. Allow it in the settings of your computer (on a Mac: System Settings,
        Privacy &amp; Security, Microphone), and start the app again.`
    : `The microphone could not be opened (${escapeHtml(err.message || err.name)}). Is one connected?`;
  show(`
    <div class="exam-page-text">
      <h1>No microphone</h1>
      <p>${reason}</p>
      <p><button id="retry-mic">Try again</button></p>
    </div>`);
  onPress(qs("#retry-mic"), () => withMic(begin));
}

/* ---------- One answer ---------- */

/** Records until stop() is called. onFail is called if the recording ends in any other way. */
function startRecording(onFail) {
  // Without this check WebKit "records" a microphone that is gone, and the answer is empty.
  if (!micState.stream?.active) throw new Error("The microphone is gone");
  const recorder = new MediaRecorder(micState.stream, { audioBitsPerSecond: SOUND_BITS_PER_SECOND });
  const pieces = [];
  let stopping = false;
  const ended = new Promise((done) => {
    recorder.onstop = () => {
      done();
      if (!stopping) onFail();
    };
  });
  recorder.ondataavailable = (event) => pieces.push(event.data);
  recorder.start();
  return {
    /** A promise of the sound, or of null if nothing was recorded. */
    async stop() {
      stopping = true;
      if (recorder.state !== "inactive") recorder.stop();
      await Promise.race([ended, new Promise((done) => setTimeout(done, LAST_SOUND_MS))]);
      const blob = new Blob(pieces, { type: recorder.mimeType });
      return blob.size ? blob : null;
    },
  };
}

function runMeter() {
  const samples = new Float32Array(micState.analyser.fftSize);
  const startedAt = Date.now();
  let loudest = 0;
  micState.context.resume();
  return setInterval(() => {
    micState.analyser.getFloatTimeDomainData(samples);
    const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
    loudest = Math.max(loudest, peak);
    const share = peak ? Math.max(0, 1 - (20 * Math.log10(peak)) / METER_FLOOR_DB) : 0;
    qs("#mic-level").style.width = `${Math.min(1, share) * 100}%`;
    qs("#mic-warning").hidden = loudest > NOTHING_HEARD || Date.now() - startedAt < NOTHING_HEARD_MS;
  }, METER_MS);
}

function renderSpeaking(step) {
  const { current, steps, preview } = examState;
  let over = false;
  let recording = null;
  let meterId = null;
  const leave = () => {
    if (over) return false;
    over = true;
    clearInterval(meterId);
    stopClock();
    return true;
  };
  const fail = () => {
    if (leave()) renderRecordingFailed(step);
  };
  const next = () => {
    if (!leave()) return;
    examState.given[step.first] = recording.stop();
    goToListening(current + 1);
  };

  renderPart(step.part, `
    <div class="response-box">
      <b role="status">Response time</b>
      <div><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12"/><path d="M12 5a2.4 2.4 0 0 1 2.4 2.4v4a2.4 2.4 0 0 1-4.8 0v-4A2.4 2.4 0 0 1 12 5zM7.6 11.2a4.4 4.4 0 0 0 8.8 0M12 15.6V19"/></svg>
        <span id="response-time"></span></div>
      <div class="mic-meter" aria-hidden="true"><div id="mic-level"></div></div>
    </div>
    <p id="mic-warning" class="error-text" hidden>No sound arrives from the microphone. Is it muted?</p>`);
  try {
    recording = startRecording(fail);
  } catch {
    fail(); // the microphone was already gone
    return;
  }
  meterId = runMeter();
  setButtons({ quit: quitAction(), next: { label: preview && current === steps.length - 1 ? "Close" : "Next", run: next } });
  const seconds = answerSeconds(step.part);
  if (preview) { // one format on its own has no time limit
    qs("#response-time").textContent = formatElapsed(seconds).padStart(5, "0");
    return;
  }
  runClock(seconds, LAST_SECONDS, next);
  qs("#clock").hidden = true; // the time is in the box
}

function renderRecordingFailed(step) {
  renderPart(step.part, `
    <p>The microphone stopped, so this answer was not recorded. Connect it and record the answer again.</p>
    <p><button id="record-again">Record again</button></p>`);
  onPress(qs("#record-again"), async () => {
    qs("#record-again").disabled = true;
    try {
      await openMic();
      renderSpeaking(step);
    } catch {
      renderRecordingFailed(step);
    }
  });
  setButtons({ quit: quitAction() });
}

/* ---------- End ---------- */

/** Replaces the promises among the answers by the names of the files, which saveRecordings() writes. */
async function collectRecordings() {
  const run = newRecordId(examState.exam.id);
  const blobs = await Promise.all(examState.finished.flatMap((module) => module.answers));
  closeMic();
  recordingState.files = blobs.map((blob, i) => blob && {
    name: `${run}/${String(i + 1).padStart(2, "0")}.${blob.type.startsWith("audio/mp4") ? "m4a" : "webm"}`, blob,
  });
  let index = 0;
  for (const module of examState.finished) {
    module.answers = module.answers.map(() => recordingState.files[index++]?.name || null);
  }
}

function toBase64(blob) {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result.slice(reader.result.indexOf(",") + 1));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function saveRecordings() {
  for (const file of recordingState.files.filter(Boolean)) {
    await sendToApp("recordings", { action: "save", name: file.name, data: await toBase64(file.blob) });
  }
}

function recordingsHtml() {
  const parts = examState.exam.modules.flatMap((module) => module.parts);
  const items = recordingState.files.map((file, i) => `
    <li><p>${escapeHtml(parts[i].lines[0].text)}</p>
      ${file ? `<audio controls src="${URL.createObjectURL(file.blob)}"></audio>` : '<p class="error-text">Not recorded.</p>'}</li>`);
  return `<ol class="recordings">${items.join("")}</ol>`;
}

/** Only one recording plays at a time. */
function bindRecordings() {
  const players = [...document.querySelectorAll(".recordings audio")];
  players.forEach((player) => player.addEventListener("play", () =>
    players.forEach((other) => { if (other !== player) other.pause(); })));
}

function renderSpeakingResult(elapsedSec) {
  setModuleName("");
  show(`
    <div class="exam-page-text">
      <h1>Result</h1>
      <p>Time ${formatElapsed(elapsedSec)}. Your answers are not scored. Listen to them here:</p>
      <p class="hint" id="save-status"></p>
      ${recordingsHtml()}
    </div>`);
  bindRecordings();
}

window.addEventListener("pagehide", closeMic); // also when the learner quits
