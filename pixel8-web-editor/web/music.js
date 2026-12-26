"use strict";
// The music tab: the 64 patterns of the music, the SFX that the four channels of the selected one
// play, and where the music goes on after it.

const musicTab = (() => {
  const tab = {
    id: "music", title: "Music", icon: "music",
    build, update, hide, play: () => play.press(),
  };

  let cells, channels, flows, play;
  // The pattern that is heard, or -1.
  let heardPattern = -1;

  function build(panel) {
    flows = FLOWS.map(({ label, hint }, i) => toggleButton(label, hint, () => toggleFlow(i)));
    play = playButton(start);
    panel.append(patternGrid(), el("div", { class: "controls" },
      channelRow(), el("div", { class: "flow" }, ...flows), play.node));
    sound.listen(hear);
  }

  function update() {
    showPatterns();
    showChannels();
    FLOWS.forEach(({ field }, i) => setPressed(flows[i], selected()[field]));
  }

  function hide() {
    sound.stop();
  }

  function selected() {
    return state.music.patterns[state.music.pattern];
  }

  // ---- The patterns ----

  function patternGrid() {
    cells = Array.from({ length: 64 }, (_, pattern) => el("div", {
      class: "pattern", role: "option",
    }, el("span", {}, twoDigits(pattern)),
      el("span", { class: "bars" }, ...COLORS.map((color) =>
        el("i", { style: `--color: var(--c${color})` })))));
    // The selection follows a finger that slides, so that it can land beside the right pattern.
    const slide = (event) => {
      if (event.buttons !== 1) return;
      const at = document.elementFromPoint(event.clientX, event.clientY);
      select(cells.indexOf(at?.closest(".pattern")));
    };
    const node = el("div", {
      class: "view patterns", role: "listbox", "aria-label": "Patterns",
      pointerdown: slide, pointermove: slide,
      // A screen reader clicks without a pointer.
      click: (event) => {
        if (event.detail === 0) select(cells.indexOf(event.target.closest(".pattern")));
      },
    }, ...cells);
    keepTouches(node);
    return node;
  }

  function select(pattern) {
    if (pattern < 0 || pattern === state.music.pattern) return;
    wasm.pixel8_edit_music_select(pattern);
    refresh();
  }

  function showPatterns() {
    const { pattern: current, patterns } = state.music;
    patterns.forEach((pattern, i) => {
      const cell = cells[i];
      cell.setAttribute("aria-selected", String(i === current));
      cell.classList.toggle("unused", isEmpty(pattern));
      for (const { field } of FLOWS) cell.classList.toggle(field, pattern[field]);
      pattern.channels.forEach((sfx, channel) =>
        cell.lastChild.children[channel].classList.toggle("on", sfx !== null));
      const used = pattern.channels.filter((sfx) => sfx !== null).map(twoDigits);
      const parts = [used.length ? `SFX ${used.join(", ")}` : "empty",
        ...FLOWS.filter(({ field }) => pattern[field]).map(({ label }) => label.toLowerCase())];
      cell.setAttribute("aria-label", `Pattern ${i}: ${parts.join(", ")}`);
    });
  }

  function isEmpty({ channels }) {
    return channels.every((sfx) => sfx === null);
  }

  // ---- The selected pattern ----

  function channelRow() {
    channels = COLORS.map((color, channel) => {
      const number = el("span");
      const picture = el("canvas", { width: 32, height: 16 });
      const button = el("button", {
        type: "button", class: "channel", style: `--color: var(--c${color})`,
        title: `SFX of channel ${channel}`,
        click: () => sfxPicker.toggle(button, selected().channels[channel],
          (sfx) => setChannel(channel, sfx ?? -1), true),
      }, number, el("span", { class: "thumb" }, picture));
      return { button, number, picture };
    });
    return el("div", { class: "channels" }, ...channels.map(({ button }) => button));
  }

  function setChannel(channel, sfx) {
    wasm.pixel8_edit_music_channel(channel, sfx);
    refresh();
  }

  function showChannels() {
    sfxPicker.refresh();
    selected().channels.forEach((sfx, channel) => {
      const { button, number, picture } = channels[channel];
      const isOff = sfx === null;
      number.textContent = isOff ? "Off" : twoDigits(sfx);
      picture.parentNode.hidden = isOff;
      button.setAttribute("aria-label",
        `Channel ${channel}: ${isOff ? "off" : `SFX ${twoDigits(sfx)}`}`);
      if (!isOff) sfxPicker.draw(sfx, picture.getContext("2d"));
    });
  }

  function toggleFlow(i) {
    wasm.pixel8_edit_music_flow(i, selected()[FLOWS[i].field] ? 0 : 1);
    refresh();
  }

  // ---- The sound ----

  function start() {
    if (isEmpty(selected())) toast("This pattern is empty. Choose an SFX for a channel first.");
    else sound.playMusic();
  }

  // Marks the pattern that plays, and where the channels are in their SFX.
  function hear(heard) {
    const pattern = heard?.pattern ?? -1;
    cells[heardPattern]?.classList.remove("heard");
    cells[pattern]?.classList.add("heard");
    heardPattern = pattern;
    channels.forEach(({ picture: { parentNode: thumb } }, channel) => {
      const step = pattern === state.music.pattern ? heard?.steps[channel] ?? -1 : -1;
      thumb.classList.toggle("heard", step >= 0);
      thumb.style.setProperty("--step", String(step));
    });
  }

  // The colors of the channels, as in the console.
  const COLORS = [9, 10, 11, 12];
  // The switches, in the order of the core's numbers.
  const FLOWS = [
    { field: "start", label: "Loop start", hint: "A Loop back leads here" },
    { field: "back", label: "Loop back", hint: "Go back to the last Loop start" },
    { field: "stop", label: "Stop at end", hint: "End the music here" },
  ];

  return tab;
})();
