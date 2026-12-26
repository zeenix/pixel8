"use strict";
// The canvases to draw in: `Pad`, which takes the strokes of a finger, and `Viewport`, a pad that
// shows a grid of cells to move around and zoom.

// A canvas that a finger draws in. A second finger takes its stroke back. Fingers that remain after
// that do nothing until all are up. A mouse draws with its left button.
class Pad {
  // `options`:
  // - `name`: what a screen reader calls the canvas.
  // - `paint(ctx)`: paints the canvas, at most once a frame.
  // - `down(x, y)`, `move(x, y)`, `up()`, `cancel()`: a stroke, in pixels of the canvas.
  constructor(options) {
    this.options = options;
    this.canvas = el("canvas", { role: "img", "aria-label": options.name });
    this.node = el("div", { class: "view" }, this.canvas);
    // Canvas pixels to a CSS pixel.
    this.density = 1;
    // Where each finger is on the canvas, in CSS pixels, by pointer id. A mouse and a pen are
    // fingers here, too.
    this.fingers = new Map();
    // What the fingers do: "draw", or "rest" until all of them are up.
    this.gesture = null;
    this.penIsDown = false;
    this.frame = 0;

    const { canvas } = this;
    canvas.addEventListener("pointerdown", (event) => this.pointerDown(event));
    canvas.addEventListener("pointermove", (event) => this.pointerMove(event));
    canvas.addEventListener("pointerup", (event) => this.pointerUp(event));
    canvas.addEventListener("pointercancel", (event) => this.pointerUp(event));
    keepTouches(canvas);
    // Chrome gives a touch close to a button to that button, unless what is under the finger takes
    // clicks, too.
    canvas.addEventListener("click", () => {});
    const observer = new ResizeObserver(([entry]) =>
      this.resize(entry.devicePixelContentBoxSize?.[0]));
    try {
      // This tells the size in whole screen pixels, also on a phone with 2.625 of them to a CSS
      // pixel. Safari cannot tell, but there the two are always in a whole proportion.
      observer.observe(canvas, { box: "device-pixel-content-box" });
    } catch {
      observer.observe(canvas);
    }
  }

  // Paints the canvas before the next frame is shown.
  redraw() {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.paint());
  }

  // Takes back a stroke in progress and forgets the fingers that are down, for when the canvas goes
  // away under them.
  letGo() {
    if (this.gesture === "draw") this.options.cancel();
    this.gesture = null;
    this.fingers.clear();
    this.penIsDown = false;
  }

  // Has the fingers that are down do no more until all are up.
  rest() {
    if (this.fingers.size) this.gesture = "rest";
  }

  // The canvas pixels that make up a length in CSS pixels.
  px(length) {
    return Math.round(length * this.density);
  }

  paint() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    // A tab that has never been in front has no size yet.
    if (this.canvas.clientWidth) this.options.paint(this.canvas.getContext("2d"));
  }

  // Takes on the size that the layout gives the canvas. `pixels` is the size in screen pixels, if
  // the browser tells it.
  resize(pixels) {
    const { canvas } = this;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    canvas.width = pixels?.inlineSize ?? Math.round(width * devicePixelRatio);
    canvas.height = pixels?.blockSize ?? Math.round(height * devicePixelRatio);
    this.density = canvas.width / width;
    this.fill(width, height);
    // The new size has emptied the canvas, and waiting for the next frame would show that.
    this.paint();
  }

  pointerDown(event) {
    const isPen = event.pointerType === "pen";
    // The hand that holds a pen touches the screen, too, before the pen or after it.
    if (isPen) this.letGo();
    else if (this.penIsDown) return;
    if (!this.takes(event)) return;
    this.penIsDown = isPen;

    this.box = this.canvas.getBoundingClientRect();
    this.fingers.set(event.pointerId, this.pointOf(event));
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is up again already, and its end is about to be reported.
    }
    if (this.fingers.size === 1) this.begin(event);
    else this.join();
  }

  pointerMove(event) {
    if (!this.fingers.has(event.pointerId)) return;
    this.fingers.set(event.pointerId, this.pointOf(event));
    this.follow(event);
  }

  // Ends what the finger does. A stroke is taken back if the browser took the finger away, such as
  // for a gesture of the system.
  pointerUp(event) {
    if (!this.fingers.delete(event.pointerId)) return;
    if (this.gesture === "draw") {
      if (event.type === "pointercancel") this.options.cancel();
      else this.options.up();
    }
    this.gesture = this.fingers.size ? "rest" : null;
    if (!this.fingers.size) this.penIsDown = false;
  }

  // ---- What a viewport does differently ----

  // Called when the canvas has a new size, in CSS pixels, before it is painted.
  fill() {}

  // Whether a pointer that comes down counts as a finger.
  takes(event) {
    return event.button === 0;
  }

  // The first finger.
  begin(event) {
    this.gesture = "draw";
    this.last = this.placeOf(event);
    this.options.down(...this.last);
  }

  // One more finger.
  join() {
    if (this.gesture === "draw") this.options.cancel();
    this.gesture = "rest";
  }

  // A finger that moves. The stroke goes through all the points that the browser has gathered since
  // the last frame, so that a fast curve stays round.
  follow(event) {
    if (this.gesture !== "draw") return;
    const points = event.getCoalescedEvents?.() ?? [];
    for (const point of points.length ? points : [event]) {
      const [x, y] = this.placeOf(point);
      if (x === this.last[0] && y === this.last[1]) continue;
      this.last = [x, y];
      this.options.move(x, y);
    }
  }

  // Where an event is, as a stroke tells it.
  placeOf(event) {
    return this.pointOf(event).map((at) => at * this.density);
  }

  // Where an event is on the canvas, in CSS pixels.
  pointOf(event) {
    return [event.clientX - this.box.left, event.clientY - this.box.top];
  }
}

// A pad that shows a grid of square cells, such as the pixels of a sprite or the tiles of a map.
// One finger draws, or moves the view after `setHand`. Two fingers move and zoom it, and so do the
// middle button and the wheel of a mouse.
class Viewport extends Pad {
  // `options`, besides those of a pad:
  // - `cells()`: the size of the grid, as [columns, rows].
  // - `first`: how many cells to show in each direction at first, from the top left. Without it,
  //   the view starts with the whole grid.
  // A stroke is told in cells, which can be off the grid. To paint them, `x(column)` and `y(row)`
  // are the canvas pixels where a cell starts.
  constructor(options) {
    super(options);
    // The size of the canvas and of a cell, and where the grid's top left corner is on the canvas,
    // all in CSS pixels.
    this.width = 0;
    this.height = 0;
    this.scale = 1;
    this.left = 0;
    this.top = 0;
    // Whether the view shows the whole grid, and goes on to when its size changes.
    this.fitted = !options.first;
    this.hand = false;
    // The lines of the grid, before they go onto the canvas.
    this.lines = document.createElement("canvas");
    this.canvas.addEventListener("wheel", (event) => this.wheel(event), { passive: false });
  }

  // Has one finger move the view instead of drawing.
  setHand(on) {
    this.hand = on;
    this.canvas.classList.toggle("grab", on);
  }

  // Shows the whole grid.
  fit() {
    const [columns, rows] = this.options.cells();
    this.place(0, [columns / 2, rows / 2], [this.width / 2, this.height / 2]);
  }

  // Moves the view to these cells, unless a part of them is in it already.
  reveal(column, row, columns, rows) {
    // A tab that has only just come to the front has not been measured yet.
    if (!this.width) this.resize();
    const [left, top] = this.gridPoint([0, 0]);
    const [right, bottom] = this.gridPoint([this.width, this.height]);
    if (column + columns - 1 >= left && column + 1 <= right
      && row + rows - 1 >= top && row + 1 <= bottom) return;
    const middle = [column + columns / 2, row + rows / 2];
    this.place(this.scale, middle, [this.width / 2, this.height / 2]);
  }

  // The canvas pixel where a column or a row starts.
  x(column) {
    return Math.round((this.left + column * this.scale) * this.density);
  }

  y(row) {
    return Math.round((this.top + row * this.scale) * this.density);
  }

  // Draws lines between the cells and strong ones between every so many. They shift the color under
  // them by a grey, which shows on dark and on light colors alike. `grey` is that of the lines
  // between the cells, or null for none.
  drawGrid(ctx, every, grey) {
    const [columns, rows] = this.options.cells();
    const [left, top] = [this.x(0), this.y(0)];
    const [across, down] = [this.x(columns) - left, this.y(rows) - top];
    const { width, height } = this.canvas;
    const lines = this.lines.getContext("2d");
    lines.clearRect(0, 0, width, height);
    const draw = (every, grey, width) => {
      const thick = Math.max(1, this.px(width));
      const half = thick >> 1;
      lines.fillStyle = grey;
      for (let x = every; x < columns; x += every) {
        lines.fillRect(this.x(x) - half, top, thick, down);
      }
      for (let y = every; y < rows; y += every) {
        lines.fillRect(left, this.y(y) - half, across, thick);
      }
    };
    if (grey) draw(1, grey, Math.min(1, this.scale / 16));
    draw(every, "#808080", 2);
    // All of them at once, because where two lines cross, the color would be shifted back.
    ctx.globalCompositeOperation = "difference";
    ctx.drawImage(this.lines, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  }

  paint() {
    const ctx = this.canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // The grid lies on the panel in a black frame, which shows where it ends whatever its colors.
    const [columns, rows] = this.options.cells();
    const [left, top] = [this.x(0), this.y(0)];
    const frame = this.px(MARGIN_Y);
    ctx.fillStyle = "#000000";
    ctx.fillRect(left - frame, top - frame,
      this.x(columns) - left + 2 * frame, this.y(rows) - top + 2 * frame);
    super.paint();
  }

  // What is in the middle of the view stays there.
  fill(width, height) {
    this.lines.width = this.canvas.width;
    this.lines.height = this.canvas.height;
    const isNew = !this.width;
    const middle = this.gridPoint([this.width / 2, this.height / 2]);
    this.width = width;
    this.height = height;
    if (this.fitted) this.fit();
    else if (isNew) this.place(Math.min(width, height) / this.options.first, [0, 0], [0, 0]);
    else this.place(this.scale, middle, [width / 2, height / 2]);
  }

  // The point of the grid, in cells, at a point of the canvas.
  gridPoint([x, y]) {
    return [(x - this.left) / this.scale, (y - this.top) / this.scale];
  }

  // Shows the grid at a scale and with one of its points at a point of the canvas, both as far as
  // the limits allow: a grid that is smaller than the view sits in its middle, and a larger one
  // leaves no gap at the edges.
  place(scale, [column, row], [x, y]) {
    const [columns, rows] = this.options.cells();
    const least = this.scaleFor(columns, rows);
    const most = Math.max(least, this.scaleFor(CLOSEST, CLOSEST));
    const keep = (at, size, room) => (size <= room ? (room - size) / 2 : clamp(at, room - size, 0));
    this.scale = clamp(scale, least, most);
    this.left = keep(x - column * this.scale, columns * this.scale, this.width);
    this.top = keep(y - row * this.scale, rows * this.scale, this.height);
    this.fitted = this.scale === least;
    this.redraw();
  }

  // The scale at which this many cells fit, with whole canvas pixels to a cell so that all cells
  // come out the same size. The margin keeps strokes away from the edges of the screen, where a
  // phone takes a swipe for a way back.
  scaleFor(columns, rows) {
    const [width, height] = [this.width - 2 * MARGIN_X, this.height - 2 * MARGIN_Y];
    const pixels = Math.floor(Math.min(width / columns, height / rows) * this.density);
    return Math.max(pixels, 1) / this.density;
  }

  takes(event) {
    return super.takes(event) || event.button === 1;
  }

  begin(event) {
    if (!this.hand && event.button === 0) {
      super.begin(event);
      return;
    }
    this.gesture = "pan";
    this.held = this.gridPoint(this.pointOf(event));
  }

  join() {
    if (this.gesture === "rest" || this.gesture === "zoom") return;
    super.join();
    this.gesture = "zoom";
    const { middle, distance } = this.spread();
    this.held = this.gridPoint(middle);
    this.scalePerPixel = this.scale / distance;
  }

  follow(event) {
    if (this.gesture === "pan") {
      this.place(this.scale, this.held, this.pointOf(event));
    } else if (this.gesture === "zoom") {
      const { middle, distance } = this.spread();
      this.place(this.scalePerPixel * distance, this.held, middle);
    } else {
      super.follow(event);
    }
  }

  // Where the first two fingers are, together.
  spread() {
    const [[x0, y0], [x1, y1]] = this.fingers.values();
    return {
      middle: [(x0 + x1) / 2, (y0 + y1) / 2],
      distance: Math.max(Math.hypot(x1 - x0, y1 - y0), 1),
    };
  }

  // Zooms by a notch of a mouse wheel or by a pinch on a touchpad, which comes as a wheel with the
  // control key.
  wheel(event) {
    event.preventDefault();
    if (this.fingers.size) return;
    this.box = this.canvas.getBoundingClientRect();
    const isPixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL;
    const pixels = event.deltaY * (isPixels ? 1 : 33);
    const factor = Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.002));
    const point = this.pointOf(event);
    this.place(this.scale * factor, this.gridPoint(point), point);
  }

  placeOf(event) {
    return this.gridPoint(this.pointOf(event)).map(Math.floor);
  }
}

// How many cells still fit in each direction when a view is zoomed in all the way. A single sprite
// has no more, so that its canvas always shows all of it.
const CLOSEST = 8;

// The least room around a grid that is shown whole, in CSS pixels. It holds the frame.
const MARGIN_X = 10;
const MARGIN_Y = 2;

function clamp(value, least, most) {
  return Math.min(Math.max(value, least), most);
}
