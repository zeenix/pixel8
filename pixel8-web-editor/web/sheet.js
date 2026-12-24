"use strict";
// The sprite sheet: its picture, which the tabs' canvases draw from, and the picker that selects a
// block of sprites on it.

// The sheet's 128x128 pixels, as of the last `refreshSheet`.
const sheetPicture = el("canvas", { width: 128, height: 128 });

function refreshSheet() {
  blit(wasm.pixel8_edit_sheet_picture(), sheetPicture);
}

// Selects a block of sprites by its top left cell, for the sprites tab and the map tab alike.
function selectBlock(column, row, size) {
  wasm.pixel8_edit_select(column, row, size);
  refresh();
}

// Selects the block of sprites to draw in and to place on the map. A tab makes one for itself and
// puts its two parts where it likes: `head`, with the sprite's number and the sizes of a block, and
// `sheet`, the sprites in 16 columns, which scroll. The style sheet makes `sheet` at least two and
// a half rows high, so that it looks like there is more below.
class SheetPicker {
  // `picked` is called after a finger has selected a block, which can be the same as before.
  constructor(picked = () => {}) {
    this.picked = picked;
    this.number = el("output", { class: "sprite-number" });
    this.sizes = choices("Size", SIZES.map(([size, label, hint]) => ({ value: size, label, hint })),
      (size) => this.select(state.block.col, state.block.row, size));
    this.head = el("div", { class: "picker-head" }, this.number, this.sizes.node);

    this.canvas = el("canvas", {
      width: 128, height: 128, role: "img", "aria-label": "Sprite sheet",
      click: (event) => this.click(event),
    });
    this.mark = el("div", { class: "picker-mark" });
    this.cells = el("div", { class: "picker-cells" }, this.canvas, this.mark);
    this.sheet = el("div", { class: "picker scrolls" }, this.cells);
    new ResizeObserver(() => this.resize()).observe(this.sheet);
    this.shown = "";
  }

  // Shows the state's block, and scrolls to it if it is not the one that was shown before.
  update() {
    const { col, row, size, sprite } = state.block;
    this.number.textContent = `Sprite ${sprite}`;
    this.sizes.show(size);
    this.redraw();
    Object.assign(this.mark.style, {
      left: percent(col), top: percent(row), width: percent(size), height: percent(size),
    });
    const shown = `${col} ${row} ${size}`;
    if (shown !== this.shown) this.scrollToBlock();
    this.shown = shown;
  }

  // Copies the sheet's picture, after `refreshSheet` has renewed it.
  redraw() {
    this.canvas.getContext("2d").drawImage(sheetPicture, 0, 0);
  }

  click(event) {
    const box = this.canvas.getBoundingClientRect();
    const cell = (at) => Math.floor((at / box.width) * COLUMNS);
    this.select(cell(event.clientX - box.left), cell(event.clientY - box.top), state.block.size);
  }

  select(column, row, size) {
    selectBlock(column, row, size);
    this.picked();
  }

  // Makes the sheet as wide as it can be with sprite pixels that all have the same size.
  resize() {
    const room = this.sheet.clientWidth * devicePixelRatio;
    if (!room) return;
    this.cells.style.width = `${(Math.floor(room / 128) * 128) / devicePixelRatio}px`;
    this.scrollToBlock();
  }

  // Scrolls no further than it takes. Of a block that is higher than the picker, the top shows.
  // `scrollIntoView` would also move what is around the picker.
  scrollToBlock() {
    const mark = this.mark.getBoundingClientRect(), room = this.sheet.getBoundingClientRect();
    const above = mark.top - 2 - room.top, below = mark.bottom + 2 - room.bottom;
    this.sheet.scrollTop += above < 0 ? above : clamp(below, 0, above);
  }
}

// Sprites along each side of the sheet.
const COLUMNS = 16;

// The sprites along each side of a block, and what that is in pixels.
const SIZES = [
  [1, "8x8", "One sprite, 8x8 pixels"],
  [2, "16x16", "2x2 sprites, 16x16 pixels"],
  [4, "32x32", "4x4 sprites, 32x32 pixels"],
];

function percent(cells) {
  return `${(cells / COLUMNS) * 100}%`;
}
