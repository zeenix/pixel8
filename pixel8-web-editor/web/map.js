"use strict";
// The map tab: a view of the whole map that moves and zooms, with tools and the sheet, whose
// selected block of sprites is the brush.

const mapTab = (() => {
  const tab = { id: "map", title: "Map", icon: "map", build, update, hide };

  let view, picker, tools, pictureCtx;
  // Whether a finger moves the map instead of using the core's tool.
  let isMoving = false;
  // Whether tiles or sprites can have changed since the picture of the map was last got.
  let stale = true;

  function build(panel) {
    const picture = el("canvas", { width: WIDTH * TILE, height: HEIGHT * TILE });
    // It gets new pixels often, which is faster for a canvas that is kept in main memory.
    pictureCtx = picture.getContext("2d", { willReadFrequently: true });
    view = new Viewport({
      name: "Map canvas",
      cells: () => [WIDTH, HEIGHT],
      first: SCREEN,
      paint, down, move, up, cancel,
    });
    picker = new SheetPicker();
    tools = choices("Tool", [...DRAWING_TOOLS,
      { value: MOVE, icon: "hand", label: "Move", hint: "Move the map" }], useTool);
    panel.append(view.node,
      el("div", { class: "controls" }, toolRow(tools), picker.head, picker.sheet));
  }

  function update(change) {
    stale = true;
    tools.show(isMoving ? MOVE : state.map.tool);
    view.setHand(isMoving);
    refreshSheet();
    picker.update();
    if (change?.map) {
      const { x, y, w, h } = change.map;
      view.reveal(x, y, w, h);
    }
    view.redraw();
  }

  function hide() {
    view.letGo();
  }

  // ---- The canvas ----

  function paint(ctx) {
    if (stale) refreshPicture();
    // Only the tiles that are in sight are drawn.
    const [left, top] = view.gridPoint([0, 0]).map((at) => Math.max(Math.floor(at), 0));
    const [right, bottom] = view.gridPoint([view.width, view.height]).map(Math.ceil);
    const [columns, rows] = [Math.min(right, WIDTH) - left, Math.min(bottom, HEIGHT) - top];
    const [x, y] = [view.x(left), view.y(top)];
    // A map that is shown smaller than it is would lose whole lines of pixels without this.
    ctx.imageSmoothingEnabled = view.scale * view.density < TILE;
    ctx.drawImage(pictureCtx.canvas, left * TILE, top * TILE, columns * TILE, rows * TILE,
      x, y, view.x(left + columns) - x, view.y(top + rows) - y);
    ctx.imageSmoothingEnabled = false;
    // The strong lines are around each screen of the console.
    view.drawGrid(ctx, SCREEN, view.scale >= 12 ? "#2c2c2c" : null);
  }

  // Copies the core's picture of the map without a copy in between, which counts while a finger
  // draws.
  function refreshPicture() {
    const [width, height] = [WIDTH * TILE, HEIGHT * TILE];
    const at = wasm.pixel8_edit_map_picture();
    const pixels = new Uint8ClampedArray(wasm.memory.buffer, at, width * height * 4);
    pictureCtx.putImageData(new ImageData(pixels, width, height), 0, 0);
    stale = false;
  }

  function down(x, y) {
    wasm.pixel8_edit_map_down(x, y);
    drawn();
  }

  function move(x, y) {
    wasm.pixel8_edit_map_move(x, y);
    drawn();
  }

  function drawn() {
    stale = true;
    view.redraw();
  }

  function up() {
    const { revision, block, map: { tool } } = state;
    wasm.pixel8_edit_map_up();
    refresh();
    const isEmpty = block.sprite === 0 && block.size === 1;
    if (isEmpty && tool !== ERASE && state.revision === revision) {
      toast("Sprite 0 is the empty tile. Choose another one to draw with.");
    }
  }

  function cancel() {
    wasm.pixel8_edit_cancel();
    refresh();
  }

  function useTool(tool) {
    isMoving = tool === MOVE;
    if (!isMoving) wasm.pixel8_edit_map_tool(tool);
    refresh();
  }

  // The size of the map in tiles, of a tile in pixels, and of a screen of the console in tiles.
  const WIDTH = 128;
  const HEIGHT = 64;
  const TILE = 8;
  const SCREEN = 16;

  // The one tool that the core does not know.
  const MOVE = -1;

  return tab;
})();
