"use strict";
// The sprites tab: a canvas for the selected block of sprites, with tools, colors and the sheet.

const spritesTab = (() => {
  const tab = {
    id: "sprites", title: "Sprites", icon: "sprites",
    build, update, hide,
    clip: { number: 0, copies: selection },
  };

  let view, picker, tools, swatches, flagsPanel, flags, flagMarks;
  // The block that the view shows.
  let shown;

  function build(panel) {
    view = new Viewport({
      name: "Sprite canvas",
      cells: () => [state.block.size * 8, state.block.size * 8],
      paint, down, move, up, cancel,
    });
    // A tap on a sprite or a size shows all of the block, also of the one that is selected already.
    picker = new SheetPicker(() => view.fit());
    tools = choices("Tool", DRAWING_TOOLS, useTool);
    panel.append(view.node, el("div", { class: "controls" },
      toolRow(tools, ...clipboardButtons(), flagsButton()), palette(), picker.head, picker.sheet,
      flagsPanel));
  }

  function update(change) {
    tools.show(state.sprite.tool);
    swatches.forEach((swatch, color) => setPressed(swatch, color === state.sprite.color));
    showFlags();
    // What an undo has changed must not be out of sight.
    const { col, row, size, sprite } = state.block;
    if (sprite !== shown?.sprite || size !== shown.size) {
      view.fit();
    } else if (change?.sprites) {
      const { x, y, w, h } = change.sprites;
      view.reveal(x - col * 8, y - row * 8, w, h);
    }
    shown = state.block;
    picker.update();
    view.redraw();
  }

  function hide() {
    view.letGo();
  }

  function selection() {
    const { sprite, size } = state.block;
    return size === 1 ? `sprite ${sprite}` : `${size}x${size} sprites`;
  }

  // ---- The canvas ----

  function paint(ctx) {
    // Getting the sheet's picture here gets it once a frame, however many points a stroke has.
    refreshSheet();
    picker.redraw();
    const { col, row, size } = state.block;
    const side = size * 8;
    const [x, y] = [view.x(0), view.y(0)];
    ctx.drawImage(sheetPicture, col * 8, row * 8, side, side,
      x, y, view.x(side) - x, view.y(side) - y);
    // Without lines that are easy to see, an empty canvas would not tell how many pixels it has.
    view.drawGrid(ctx, 8, "#484848");
  }

  function down(x, y) {
    wasm.pixel8_edit_sprite_down(x, y);
    view.redraw();
  }

  function move(x, y) {
    wasm.pixel8_edit_sprite_move(x, y);
    view.redraw();
  }

  function up() {
    wasm.pixel8_edit_sprite_up();
    refresh();
  }

  function cancel() {
    wasm.pixel8_edit_cancel();
    refresh();
  }

  // ---- The controls ----

  function useTool(tool) {
    wasm.pixel8_edit_sprite_tool(tool);
    refresh();
  }

  function palette() {
    swatches = COLORS.map((name, color) => el("button", {
      type: "button", class: "swatch", style: `background: var(--c${color})`,
      title: `${name} (${color})`, "aria-label": `${name} (${color})`,
      click: () => useColor(color),
    }));
    // The color follows a finger that slides, so that a thumb can land beside the right one.
    const slide = (event) => {
      if (event.buttons !== 1) return;
      useColor(swatches.indexOf(document.elementFromPoint(event.clientX, event.clientY)));
    };
    const node = el("div", {
      class: "palette", role: "group", "aria-label": "Color",
      pointerdown: slide, pointermove: slide,
    }, ...swatches);
    keepTouches(node);
    return node;
  }

  // Who chooses a color wants to draw with it, not to erase.
  function useColor(color) {
    const isErasing = state.sprite.tool === ERASE;
    if (color < 0 || (color === state.sprite.color && !isErasing)) return;
    if (isErasing) wasm.pixel8_edit_sprite_tool(DRAW);
    wasm.pixel8_edit_sprite_color(color);
    refresh();
  }

  // The button for the eight flags of a sprite, which a game reads to tell a wall from a coin. A
  // row of marks on it shows which are set, if any.
  function flagsButton() {
    flags = Array.from({ length: 8 }, (_, bit) => el("button", {
      type: "button", class: "flag", title: `Flag ${bit}`, "aria-label": `Flag ${bit}`,
      click: () => {
        wasm.pixel8_edit_flag(bit, flagState(bit) === true ? 0 : 1);
        refresh();
      },
    }, String(bit)));
    flagsPanel = el("div", {
      class: "popup flags", role: "group", "aria-label": "Flags", hidden: true,
    }, ...flags);
    const button = iconButton("flag", "Flags", "Flags of the sprite", () =>
      togglePopup(flagsPanel, button));
    flagMarks = el("span", { class: "marks" }, ...flags.map(() => el("i")));
    button.append(flagMarks);
    return button;
  }

  function showFlags() {
    flags.forEach((flag, bit) => {
      setPressed(flag, flagState(bit));
      flagMarks.children[bit].classList.toggle("on", flagState(bit) !== false);
    });
    flagMarks.hidden = !state.flags.any;
  }

  // Whether a flag is set on all sprites of the block, or "mixed" if only on some.
  function flagState(bit) {
    const { all, any } = state.flags;
    if (all & (1 << bit)) return true;
    return any & (1 << bit) ? "mixed" : false;
  }

  const COLORS = [
    "Black", "Dark blue", "Dark purple", "Dark green", "Brown", "Dark grey", "Light grey", "White",
    "Red", "Orange", "Yellow", "Green", "Blue", "Lavender", "Pink", "Peach",
  ];

  return tab;
})();
