"use strict";
// The SFX tab: the 32 steps of a sound as a graph to draw in, with a piano to enter notes into it.
// What the music tab needs, too, is at the end: the popup to pick one of all SFX by its picture.

const sfxTab = (() => {
  const tab = {
    id: "sfx", title: "SFX", icon: "sfx",
    build, update, hide, play: () => play.press(),
    clip: { number: 1, copies: name },
  };

  let pad, hint, tools, waveforms, piano, keys, lower, higher, slotButton, slotNumber, play, speed;
  let tool = DRAW;
  // The waveform that was chosen last.
  let waveform = 0;
  // The step that the next key of the piano fills, and the octave of its keys.
  let cursor = 0;
  let octave;
  // The stroke in progress: whether it draws pitches, and the step and the value it has got to.
  let stroke = null;
  // The step that is heard, or -1.
  let heardStep = -1;
  // The document and the SFX that were shown last.
  let shown = "";
  // When a note was last tried out, and what waits for the next one to be.
  let triedAt = 0;
  let trying = 0;
  // Whether a button that changes the speed is held.
  let isTurning = false;

  function build(panel) {
    pad = new Pad({ name: "Graph", paint, down, move, up, cancel });
    hint = el("p", { class: "graph-hint" });
    pad.node.append(hint);
    tools = choices("Tool", [...DRAWING_TOOLS.filter(({ value }) => value !== FILL),
      { value: NOTES, icon: "piano", label: "Notes", hint: "Enter notes on a piano" }], useTool);
    panel.append(pad.node, el("div", { class: "controls" },
      toolRow(tools, ...clipboardButtons()), waveformRow(), pianoRow(), soundBar()));
    sound.listen(hear);
  }

  function update(change) {
    // Something else has happened during a stroke, such as an undo by a key.
    if (stroke) {
      pad.rest();
      clearTimeout(trying);
      up();
      return;
    }
    if (isTurning) {
      speed.letGo();
      return;
    }
    const { sfx } = state;
    if (shown !== `${documentCount} ${sfx.slot}`) {
      shown = `${documentCount} ${sfx.slot}`;
      cursor = 0;
      quiet();
    }
    if (tool === NOTES) cursor = change?.sfx?.step ?? cursor;
    // A key is to change only the pitch of a note that is there already, and not what plays it.
    const [, own, volume] = sfx.notes[cursor];
    const instrument = tool === NOTES && volume ? own : waveform;
    if (instrument !== sfx.instrument) {
      wasm.pixel8_edit_sfx_instrument(instrument);
      refresh();
      return;
    }

    tools.show(tool);
    waveforms.forEach((button, n) => setPressed(button, n === sfx.instrument));
    piano.hidden = tool !== NOTES;
    slotNumber.textContent = twoDigits(sfx.slot);
    slotButton.setAttribute("aria-label", name());
    showSpeed(sfx.speed);
    hint.textContent = isEmpty() ? HINTS[tool] ?? "" : "";
    pad.redraw();
  }

  function hide() {
    pad.letGo();
    speed.letGo();
    quiet();
  }

  function name() {
    return `SFX ${twoDigits(state.sfx.slot)}`;
  }

  function useTool(next) {
    tool = next;
    refresh();
  }

  // ---- The graph ----

  // Where everything is on the canvas, in its pixels: the columns of the steps, the bars in them,
  // and the graphs of the pitches and the volumes with the most that each can show.
  function places() {
    const { width, height } = pad.canvas;
    const step = Math.max(Math.floor((width - 2 * pad.px(MARGIN)) / STEPS), 1);
    const top = pad.px(RULER);
    const bottom = height - pad.px(4);
    const volumeTop = bottom - Math.min(Math.round(height * 0.22), pad.px(120));
    return {
      left: (width - step * STEPS) >> 1, step, bottom,
      wide: step - (step >= pad.px(7) ? pad.px(1) : 1),
      pitch: { top, height: volumeTop - pad.px(TITLE) - top, most: 63 },
      volume: { top: volumeTop, height: bottom - volumeTop, most: 7 },
    };
  }

  function paint(ctx) {
    // During a stroke, only the core knows what has been drawn.
    const { sfx } = stroke ? readState() : state;
    // A file that was edited by hand can have numbers out of range.
    const notes = sfx.notes.map(([pitch, instrument, volume]) =>
      [Math.min(pitch, 63), instrument, Math.min(volume, 7)]);
    const place = places();
    paintGround(ctx, place);
    notes.forEach((note, step) => {
      if (note[2]) paintNote(ctx, place, step, note, step >= sfx.length);
    });
    paintRuler(ctx, place, sfx);
    if (tool === NOTES) {
      const [pitch, , volume] = notes[cursor];
      paintCursor(ctx, place);
      if (volume) paintLabel(ctx, place, cursor, noteName(pitch));
    } else if (stroke && tool === DRAW) {
      const { isPitch, step, value } = stroke;
      paintLabel(ctx, place, step, isPitch ? noteName(value) : `Volume ${value}`);
    }
  }

  // What is behind the notes: every other beat of four steps a little lighter, a line at each C,
  // and the step that is heard.
  function paintGround(ctx, { left, step, pitch, volume }) {
    const columns = (from, count, color) => {
      ctx.fillStyle = color;
      for (const { top, height } of [pitch, volume]) {
        ctx.fillRect(left + from * step, top, count * step, height);
      }
    };
    ctx.fillStyle = COLORS[0];
    ctx.fillRect(0, 0, pad.canvas.width, pad.canvas.height);
    for (let i = 4; i < STEPS; i += 8) columns(i, 4, "#101010");
    ctx.fillStyle = "#333333";
    for (let note = 12; note < 64; note += 12) {
      const y = Math.round(pitch.top + pitch.height * (1 - note / 64));
      ctx.fillRect(left, y, step * STEPS, pad.px(1));
    }
    ctx.fillStyle = "#8a8a8a";
    ctx.font = `${pad.px(11)}px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.fillText("Volume", left, volume.top - pad.px(TITLE) / 2);
    if (heardStep >= 0) columns(heardStep, 1, "#4a4a4a");
  }

  // A bar for the pitch with a bright tip, and one for the volume. They are grey in a step that
  // is not played.
  function paintNote(ctx, place, i, [value, instrument, loudness], isOff) {
    const isHeard = i === heardStep;
    const color = isOff ? "#666666" : COLORS[isHeard ? 10 : colorOf(instrument)];
    const bar = ({ top, height }, part, color, most = height) => {
      const high = Math.round(height * part);
      ctx.fillStyle = color;
      ctx.fillRect(place.left + i * place.step, top + height - high,
        place.wide, Math.min(high, most));
    };
    bar(place.pitch, (value + 1) / 64, color);
    if (!isOff) bar(place.pitch, (value + 1) / 64, lighten(color), pad.px(4));
    bar(place.volume, loudness / 7, isOff || isHeard ? color : COLORS[14]);
  }

  // The numbers of the steps, with the loop behind them, or a line where the sound ends early.
  function paintRuler(ctx, { left, step, bottom }, { loop_start: from, loop_end: to, length }) {
    // A sound never gets to an end of its loop that is past the last step.
    const loops = to > from && to <= STEPS;
    const line = (at, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(left + at * step - pad.px(1), pad.px(1), pad.px(2), bottom - pad.px(1));
    };
    if (loops) {
      ctx.fillStyle = COLORS[3];
      ctx.fillRect(left + from * step, pad.px(1), (to - from) * step, pad.px(RULER - 3));
      line(from, COLORS[11]);
      line(to, COLORS[11]);
    } else if (length < STEPS) {
      line(length, COLORS[8]);
    }
    for (let i = 0; i < STEPS; i += 8) {
      ctx.fillStyle = loops && i >= from && i < to ? "#ffffff" : "#8a8a8a";
      ctx.fillText(String(i), left + i * step + pad.px(3), pad.px(RULER) / 2);
    }
  }

  // A frame around the step that the piano fills, in both graphs.
  function paintCursor(ctx, { left, step, wide, pitch, volume }) {
    const thick = pad.px(2);
    ctx.strokeStyle = COLORS[7];
    ctx.lineWidth = thick;
    for (const { top, height } of [pitch, volume]) {
      ctx.strokeRect(left + cursor * step - thick / 2, top - thick / 2,
        wide + thick, height + thick);
    }
  }

  // Writes into the ruler above a step, where the finger does not hide it.
  function paintLabel(ctx, { left, step }, at, text) {
    ctx.font = `${pad.px(14)}px ${FONT}`;
    const width = Math.ceil(ctx.measureText(text).width) + 2 * pad.px(5);
    const x = Math.round(clamp(left + (at + 0.5) * step - width / 2,
      left, left + STEPS * step - width));
    ctx.fillStyle = COLORS[7];
    ctx.fillRect(x, 0, width, pad.px(RULER));
    ctx.fillStyle = COLORS[0];
    ctx.fillText(text, x + pad.px(5), pad.px(RULER) / 2);
  }

  // ---- What a finger does on the graph ----

  function down(x, y) {
    if (tool !== NOTES) {
      const { pitch, volume, bottom } = places();
      // A tap that just misses a button above or below the graphs draws nothing.
      if (y < pitch.top || y >= bottom) {
        pad.rest();
        return;
      }
      // A stroke stays in the graph where it began.
      stroke = { isPitch: y < volume.top - pad.px(TITLE) };
      hint.textContent = "";
      wasm.pixel8_edit_begin();
    }
    move(x, y);
  }

  function move(x, y) {
    const { left, step: width, pitch, volume } = places();
    const step = clamp(Math.floor((x - left) / width), 0, STEPS - 1);
    if (!stroke) {
      moveCursor(step);
      return;
    }
    const { isPitch, step: from = step } = stroke;
    const { top, height, most } = isPitch ? pitch : volume;
    const value = clamp(Math.floor((top + height - y) / height * (most + 1)), 0, most);
    if (step === stroke.step && value === stroke.value) return;
    if (tool === ERASE) erase(from, step);
    else wasm.pixel8_edit_sfx_draw(isPitch ? PITCH : VOLUME, step, value);
    Object.assign(stroke, { step, value });
    pad.redraw();
    if (tool === DRAW && isPitch) tryOut(step);
  }

  function up() {
    if (!stroke) return;
    stroke = null;
    wasm.pixel8_edit_commit();
    refresh();
  }

  function cancel() {
    if (!stroke) return;
    stroke = null;
    clearTimeout(trying);
    wasm.pixel8_edit_cancel();
    refresh();
  }

  function erase(from, to) {
    for (let step = Math.min(from, to); step <= Math.max(from, to); step++) {
      wasm.pixel8_edit_sfx_note(step, -1);
    }
  }

  // Has the note under a finger heard, but no more notes in a second than the ear can follow. The
  // last one is always heard.
  function tryOut(step) {
    clearTimeout(trying);
    if (sound.isPlaying()) return;
    const wait = triedAt + TRY_EVERY - performance.now();
    if (wait > 0) {
      trying = setTimeout(tryOut, wait, step);
      return;
    }
    triedAt = performance.now();
    sound.previewStep(step);
  }

  function moveCursor(step) {
    if (step === cursor) return;
    cursor = step;
    refresh();
  }

  // ---- The waveforms and the piano ----

  function waveformRow() {
    waveforms = WAVEFORMS.map(([name, iconName, color], n) => el("button", {
      type: "button", class: "waveform", style: `--color: var(--c${color})`,
      title: name, "aria-label": name, click: () => useWaveform(n),
    }, icon(iconName)));
    return el("div", { class: "waveforms", role: "group", "aria-label": "Waveform" }, ...waveforms);
  }

  // Who chooses a waveform wants to draw with it, not to erase. The note at the cursor takes it on.
  function useWaveform(n) {
    if (tool === ERASE) tool = DRAW;
    waveform = n;
    wasm.pixel8_edit_sfx_instrument(n);
    const [pitch, , volume] = state.sfx.notes[cursor];
    const hasNote = tool === NOTES && volume;
    if (hasNote) wasm.pixel8_edit_sfx_note(cursor, pitch);
    sound.preview(hasNote ? pitch : CONCERT_PITCH);
    refresh();
  }

  function pianoRow() {
    keys = NOTE_NAMES.map((name, k) => {
      const isBlack = name.length > 1;
      return instant(el("button", {
        type: "button", class: isBlack ? "key black" : "key", title: name, "aria-label": name,
        // The number of white keys on its left.
        style: isBlack && `--at: ${(k + 2) >> 1}`,
      }, isBlack ? "" : name), () => enter(k));
    });
    lower = instant(iconButton("prev", "Lower", "An octave lower"), () => setOctave(octave - 1));
    higher = instant(iconButton("next", "Higher", "An octave higher"), () => setOctave(octave + 1));
    piano = el("div", { class: "piano", role: "group", "aria-label": "Piano" },
      lower, el("div", { class: "keys" }, ...keys), higher);
    keepTouches(piano);
    setOctave(2);
    return piano;
  }

  // Has a button act as soon as a finger lands on it, also while another finger is still down.
  function instant(button, action) {
    button.addEventListener("pointerdown", (event) => {
      if (event.button === 0 && !button.disabled) action();
    });
    // The keyboard and a screen reader click without a pointer.
    button.addEventListener("click", (event) => {
      if (event.detail === 0) action();
    });
    return button;
  }

  function enter(k) {
    const pitch = octave * 12 + k;
    sound.preview(pitch);
    wasm.pixel8_edit_sfx_note(cursor, pitch);
    cursor = (cursor + 1) % STEPS;
    refresh();
  }

  function setOctave(next) {
    octave = next;
    keys[0].textContent = `C${octave}`;
    keys.forEach((key, k) => {
      key.disabled = octave * 12 + k > 63;
    });
    lower.disabled = octave === 0;
    higher.disabled = octave === 5;
  }

  // ---- The sound ----

  function soundBar() {
    slotNumber = el("output");
    slotButton = el("button", {
      type: "button", class: "slot", title: "Choose from all SFX",
      click: () => sfxPicker.toggle(slotButton, state.sfx.slot, select),
    }, icon("grid"), el("span", { class: "captioned" }, slotNumber, "SFX"));
    play = playButton(start);
    speed = stepper("Speed", ["Faster", "Slower"], turn, settle);
    return el("div", { class: "sound-bar" }, slotButton, play.node, speed.node);
  }

  function select(slot) {
    wasm.pixel8_edit_sfx_select(slot);
    refresh();
  }

  function start() {
    if (isEmpty()) toast("This SFX is empty. Draw a sound or enter notes first.");
    else sound.playSfx();
  }

  function isEmpty() {
    return !state.sfx.notes.some((note) => note[2]);
  }

  // Changes the speed by a step of a button that may be held. All of its steps are one to undo,
  // which `settle` ends or takes back.
  function turn(by) {
    if (!isTurning) wasm.pixel8_edit_begin();
    isTurning = true;
    wasm.pixel8_edit_sfx_speed(readState().sfx.speed + by);
    showSpeed(readState().sfx.speed);
  }

  function settle(isCancelled) {
    isTurning = false;
    if (isCancelled) wasm.pixel8_edit_cancel();
    else wasm.pixel8_edit_commit();
    refresh();
  }

  function showSpeed(value) {
    speed.show(value, value <= 1, value >= 255);
  }

  function quiet() {
    clearTimeout(trying);
    sound.stop();
  }

  // Moves the playhead.
  function hear(heard) {
    heardStep = heard?.steps[0] ?? -1;
    pad.redraw();
  }

  function colorOf(instrument) {
    return WAVEFORMS[instrument]?.[2] ?? 15;
  }

  function noteName(pitch) {
    return `${NOTE_NAMES[pitch % 12]}${Math.floor(pitch / 12)}`;
  }

  // A color halfway to white, for the tips of bars.
  function lighten(color) {
    const parts = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
    return `rgb(${parts.map((part) => (part + 255) >> 1).join(" ")})`;
  }

  const STEPS = 32;
  // The one tool that the other tabs do not have.
  const NOTES = -1;
  // The graphs, by the core's numbers.
  const PITCH = 0;
  const VOLUME = 1;

  // What an SFX without notes says to do. There is nothing to erase.
  const HINTS = {
    [DRAW]: "Draw a sound here, then press Play.",
    [NOTES]: "Tap a step here, then a key below.",
  };

  // Sizes on the canvas, in CSS pixels: the margin at the sides, which keeps strokes away from the
  // edges of the screen, where a phone takes a swipe for a way back, the ruler at the top, and the
  // title of the volumes.
  const MARGIN = 10;
  const RULER = 20;
  const TITLE = 16;
  const FONT = "ui-monospace, monospace";

  // The least time between two notes that are tried out while a finger draws, in milliseconds.
  const TRY_EVERY = 120;
  // An A at 440 Hz, to try out a waveform.
  const CONCERT_PITCH = 33;

  // The name, the icon and the color, which is the console's.
  const WAVEFORMS = [
    ["Triangle", "triangle", 1], ["Tilted saw", "tiltedsaw", 12], ["Saw", "saw", 13],
    ["Square", "square", 3], ["Pulse", "pulse", 11], ["Organ", "organ", 9], ["Noise", "noise", 14],
    ["Phaser", "phaser", 6],
  ];
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  const style = getComputedStyle(document.documentElement);
  const COLORS = Array.from({ length: 16 }, (_, n) => style.getPropertyValue(`--c${n}`).trim());

  return tab;
})();

// The pictures of all 64 SFX, and the popup to pick one by them.
const sfxPicker = (() => {
  let panel, off, cells, choose;

  // Gets the pictures from the core.
  function refresh() {
    blit(wasm.pixel8_edit_sfx_picture(), pictures);
  }

  // Copies the picture of an SFX to a point of a canvas. There is none past the last SFX.
  function draw(slot, ctx, x = 0, y = 0) {
    ctx.clearRect(x, y, WIDTH, HEIGHT);
    ctx.drawImage(pictures, (slot % 8) * WIDTH, (slot >> 3) * HEIGHT, WIDTH, HEIGHT,
      x, y, WIDTH, HEIGHT);
  }

  // Opens the popup next to a button, or closes it. `selected` is the SFX to mark, and `pick` is
  // called with the one that the user picks. With `hasOff`, both can also be null, for none.
  function toggle(opener, selected, pick, hasOff = false) {
    sound.brace();
    if (!panel) build();
    choose = pick;
    off.hidden = !hasOff;
    setPressed(off, selected === null);
    cells.forEach((cell, slot) => {
      setPressed(cell, slot === selected);
      cell.classList.toggle("unused", !state.sfx.used.includes(slot));
    });
    togglePopup(panel, opener);
    if (!panel.hidden) drawAll();
  }

  // Draws the pictures where the buttons leave the room for them.
  function drawAll() {
    refresh();
    overlay.width = overlay.clientWidth;
    overlay.height = overlay.clientHeight;
    const ctx = overlay.getContext("2d");
    cells.forEach(({ lastChild: room }, slot) =>
      draw(slot, ctx, room.offsetLeft, room.offsetTop));
  }

  function build() {
    const cell = (sfx, name, ...content) => el("button", {
      type: "button", title: name, "aria-label": name, click: choosing(() => choose(sfx)),
    }, ...content);
    off = cell(null, "Off", "Off");
    cells = Array.from({ length: 64 }, (_, slot) =>
      cell(slot, `SFX ${twoDigits(slot)}`, twoDigits(slot), el("i")));
    panel = el("div", {
      class: "popup sfx-picker scrolls", role: "group", "aria-label": "All SFX", hidden: true,
    }, off, el("div", { class: "sfx-grid" }, ...cells, overlay));
    document.getElementById("app").append(panel);
  }

  // The size of a picture.
  const WIDTH = 32;
  const HEIGHT = 16;
  const pictures = el("canvas", { width: 8 * WIDTH, height: 8 * HEIGHT });
  // The pictures as they lie over the buttons of the popup. A canvas in each of the buttons would
  // take the browser a quarter of a second to show on a slow phone.
  const overlay = el("canvas", { "aria-hidden": "true" });

  return { refresh, draw, toggle };
})();

// An SFX or a pattern is known by a number of two digits.
function twoDigits(number) {
  return String(number).padStart(2, "0");
}
