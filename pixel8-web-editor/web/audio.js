"use strict";
// The sound: plays what the core's synthesizer makes, and tells what is heard.
//
// The core renders samples when it is asked to. `sound` asks for them shortly before they are due
// and puts them in a queue of the browser's audio, for as long as anything sounds. Then it stops
// asking, and a little later it sends the browser's audio to sleep, so that an idle page uses no
// power.

const sound = (() => {
  // Times are in frames, which are samples at this rate, the core's own. At another one the browser
  // would convert each piece of the queue for itself, and the seams would click.
  const RATE = 44100;
  // How many frames the browser's audio works on at a time.
  const QUANTUM = 128;
  // The samples that the core renders in one call. What plays is noted for each of these blocks.
  // The shortest step of an SFX is a little longer.
  const BLOCK = 256;

  // How much of a sound is queued. A note that is tapped while an SFX plays has to wait for all of
  // it, but a queue that is too short runs dry while the page is busy, and stutters. So that one
  // starts short and gets longer when that happens. Nothing waits for music or for a single note.
  const SHORTEST = 0.08 * RATE;
  const LONGEST = 0.18 * RATE;
  const AMPLE = 0.2 * RATE;
  // How often the queue is filled up, in milliseconds.
  const FILL_EVERY = 15;
  // The least time between the start of a sound and its first sample.
  const HEAD_START = 0.01 * RATE;
  // The time that a stop takes, which is too short to hear but keeps it from clicking.
  const FADE = 0.005;

  // A sound is over after this much silence. That bridges the pause before an echo, and the silent
  // start of an SFX that a note uses as its instrument.
  const QUIET = 0.25 * RATE;
  const SILENCE = 0.0001;
  // How long the browser's audio stays awake after that, because it is slow to wake up, and how
  // long it may take to do so, in milliseconds.
  const SLEEP_AFTER = 5000;
  const PATIENCE = 1500;

  // The browser's audio. It is made for the first sound, because a browser wants a touch or a key
  // before it lets a page make any.
  let context = null;
  // The sound that was started last: its place in the queue and what it plays. See `begin`.
  let run = null;
  let shortest = SHORTEST;
  let filling = 0;
  let following = 0;
  let sleeping = 0;
  let isHeld = false;
  const complaints = new Set();
  const listeners = [];

  // Plays the selected SFX, or the music from the selected pattern, instead of what plays now.
  function playSfx() {
    play(0, shortest);
  }

  function playMusic() {
    play(1, AMPLE);
  }

  function play(what, lead) {
    // Whoever presses Play wants an answer each time.
    complaints.clear();
    stop();
    if (!wake()) return;
    wasm.pixel8_edit_play(what);
    begin(lead);
    follow();
  }

  // Plays a short note with the selected instrument. It sounds along with what plays, and instead
  // of the last such note.
  function preview(pitch) {
    playAlong(() => wasm.pixel8_edit_preview(pitch));
  }

  // Does the same for the note at a step of the selected SFX, with the instrument it has.
  function previewStep(step) {
    playAlong(() => wasm.pixel8_edit_preview_step(step));
  }

  function playAlong(start) {
    if (isPlaying() && filling) {
      start();
      run.quiet = 0;
      return;
    }
    stop();
    if (!wake()) return;
    start();
    begin(AMPLE);
  }

  // Silences everything at once, also what is queued.
  function stop() {
    if (!run) return;
    const wasPlaying = isPlaying();
    drop();
    wasm.pixel8_edit_stop();
    if (wasPlaying) tell(null);
  }

  // Whether an SFX or music plays. A single note does not count.
  function isPlaying() {
    return Boolean(run?.heard);
  }

  // Has `listener` called with what is heard, whenever that changes: an object with the `pattern`
  // and the `steps` that the channels are at in their SFX, each of them -1 where there is none.
  // When an SFX or music has ended, it is called with null.
  function listen(listener) {
    listeners.push(listener);
  }

  function tell(heard) {
    for (const listener of listeners) listener(heard);
  }

  // ---- The queue ----

  // Starts to queue what the core plays now.
  function begin(lead) {
    const out = context.createGain();
    out.connect(context.destination);
    run = {
      // What all of its samples go through.
      out,
      // How much of it to queue, the frame after the last one that is, and its pieces.
      lead, end: null, pieces: [],
      // How long it has been silent there.
      quiet: 0,
      // What plays from which frame on, and which of that is heard.
      log: [], heard: null,
      // When its time last went on.
      time: 0, movedAt: performance.now(),
    };
    fill();
    filling = setInterval(() => fill(), FILL_EVERY);
  }

  // Queues more than usual, once. This is for just before a tab changes so much on the page that
  // the browser is busy with it for a while.
  function brace() {
    if (filling) fill(LONGEST);
  }

  // Renders what is missing at the end of the queue.
  function fill(lead = run.lead) {
    if (coreStopped) {
      drop();
      return;
    }
    if (!goesOn()) return;
    const { end } = run;
    const missing = end === null ? lead : Math.min(now() + lead - end, lead);
    if (missing <= 0) return;
    const { buffer, plays } = render(Math.ceil(missing / BLOCK));
    const piece = context.createBufferSource();
    piece.buffer = buffer;
    piece.connect(run.out);
    // All of this has taken a while, so it is only now clear where the samples go.
    if (end === null || end < now()) {
      run.end = now() + headStart();
      if (end !== null) lengthen();
    }
    piece.start(run.end / RATE);
    plays.forEach((what, block) => note(run.end + block * BLOCK, what));
    run.end += buffer.length;
    run.pieces.push({ piece, end: run.end });
    while (run.pieces[0].end < now()) run.pieces.shift();

    if (run.quiet < QUIET) return;
    clearInterval(filling);
    filling = 0;
    sleepSoon();
  }

  function render(blocks) {
    const buffer = context.createBuffer(1, blocks * BLOCK, RATE);
    const samples = buffer.getChannelData(0);
    const plays = [];
    for (let block = 0; block < blocks; block++) {
      const what = whatPlays();
      plays.push(what);
      wasm.pixel8_edit_audio_render(BLOCK);
      const at = wasm.pixel8_edit_audio_ptr();
      const rendered = new Float32Array(wasm.memory.buffer, at, BLOCK);
      samples.set(rendered, block * BLOCK);
      const isQuiet = !what && rendered.every((sample) => Math.abs(sample) < SILENCE);
      run.quiet = isQuiet ? run.quiet + BLOCK : 0;
    }
    return { buffer, plays };
  }

  // What the core plays where it renders next. Null if that is nothing, or only a single note.
  function whatPlays() {
    const pattern = wasm.pixel8_edit_playing_pattern();
    const steps = [0, 1, 2, 3].map((channel) => wasm.pixel8_edit_playing_step(channel));
    return pattern < 0 && steps.every((step) => step < 0) ? null : { pattern, steps };
  }

  function note(frame, what) {
    const key = JSON.stringify(what);
    if (run.log.at(-1)?.key !== key) run.log.push({ frame, what, key });
  }

  // After the queue has run dry.
  function lengthen() {
    if (run.lead >= LONGEST) return;
    shortest = Math.min(shortest * 1.5, LONGEST);
    run.lead = shortest;
  }

  // How far ahead of `now` a sound has to start. The browser works on several frames at once, and a
  // piece that comes too late for its place would sound together with the next one.
  function headStart() {
    return Math.ceil(Math.max(HEAD_START, (context.baseLatency || 0) * RATE)) + QUANTUM;
  }

  // Takes away all that is queued. The core still plays then.
  function drop() {
    clearInterval(filling);
    filling = 0;
    cancelAnimationFrame(following);
    const { gain } = run.out;
    const end = context.currentTime + FADE;
    gain.setValueAtTime(1, context.currentTime);
    gain.linearRampToValueAtTime(0, end);
    for (const { piece } of run.pieces) piece.stop(end);
    run = null;
    sleepSoon();
  }

  // The frame that the browser's audio works on. It is ahead of what is heard.
  function now() {
    return Math.round(context.currentTime * RATE);
  }

  // ---- What is heard ----

  // Tells the listeners what is heard, once a frame of the screen, until there is nothing.
  function follow() {
    const { log } = run;
    const heardFrame = (context.currentTime - (context.outputLatency || 0)) * RATE;
    while (log.length > 1 && log[1].frame <= heardFrame) log.shift();
    const { what } = log[0];
    if (what !== run.heard) {
      run.heard = what;
      tell(what);
    }
    if (what) following = requestAnimationFrame(follow);
  }

  // ---- The browser's audio ----

  // Gets the browser's audio ready to play. False if there is none.
  function wake() {
    clearTimeout(sleeping);
    if (!globalThis.AudioContext) {
      complain("This browser cannot play sounds. Everything else works.");
      return false;
    }
    if (!context) {
      // Without this, an iPhone whose ring switch is on silent would play nothing.
      if (navigator.audioSession) navigator.audioSession.type = "playback";
      try {
        context = new AudioContext({ sampleRate: RATE });
      } catch {
        complain("The browser does not let this page play sounds. Everything else works.");
        return false;
      }
    }
    resume();
    return true;
  }

  // It can be suspended because it was sent to sleep, because no touch has allowed it yet, or on an
  // iPhone because of a call.
  function resume() {
    context.resume().catch(() => {});
  }

  function sleepSoon() {
    clearTimeout(sleeping);
    sleeping = setTimeout(() => context.suspend().catch(() => {}), SLEEP_AFTER);
  }

  // Whether the time of the browser's audio goes on. If it stands still for too long, this stops
  // the sound and gives the audio up, so that the next sound gets a new one.
  function goesOn() {
    const { currentTime } = context;
    // Some browsers only allow sounds once the finger that asked for them is up.
    if (currentTime !== run.time || isHeld) {
      run.time = currentTime;
      run.movedAt = performance.now();
    }
    if (performance.now() - run.movedAt < PATIENCE) return true;
    stop();
    clearTimeout(sleeping);
    context.close().catch(() => {});
    context = null;
    complain("The browser does not start the sound. Try to play it again.");
    return false;
  }

  function complain(text) {
    if (complaints.has(text)) return;
    complaints.add(text);
    toast(text, { failure: true });
  }

  addEventListener("pointerdown", () => {
    isHeld = true;
  }, true);
  for (const type of ["pointerup", "pointercancel", "touchend", "click", "keydown"]) {
    addEventListener(type, () => {
      isHeld = false;
      if (filling && context.state !== "running") resume();
    }, true);
  }

  return { playSfx, playMusic, preview, previewStep, stop, brace, isPlaying, listen };
})();

// The button that starts a sound with `play` and stops it again. `press` does the same for a key.
function playButton(play) {
  let isOn = null;
  const press = () => (sound.isPlaying() ? sound.stop() : play());
  const node = el("button", { type: "button", class: "tool play", click: press });
  const show = () => {
    if (isOn === sound.isPlaying()) return;
    isOn = sound.isPlaying();
    const name = isOn ? "Stop" : "Play";
    node.replaceChildren(icon(isOn ? "stop" : "play"), el("span", {}, name));
    node.title = `${name} (Space)`;
    node.setAttribute("aria-label", name);
    node.classList.toggle("on", isOn);
  };
  sound.listen(show);
  show();
  return { node, press };
}
