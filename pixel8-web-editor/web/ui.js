"use strict";
// The pieces that all tabs are made of: buttons, steppers, popups, dialogs and toasts.

// Makes an element. An attribute that is a function listens to the event of that name; one that is
// false, null or undefined is left out. Children that are strings become text, never markup.
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === "function") node.addEventListener(name, value);
    else if (value !== false && value != null) node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children);
  return node;
}

// A button with an icon above a short label. `hint` is the full name, for screen readers and for a
// mouse that rests on it.
function iconButton(iconName, label, hint, action) {
  return el("button", {
    type: "button", class: "tool", title: hint, "aria-label": hint, click: action,
  }, icon(iconName), el("span", {}, label));
}

// Leaves all touches on an element to its pointer events. Otherwise an iPhone takes a drag from the
// edge of the screen for a way back, and shows its magnifier over a finger that rests. After a
// short slide, a browser would also still click on what the finger touched first.
function keepTouches(node) {
  node.addEventListener("touchstart", (event) => {
    // A finger that joins one that scrolls belongs to the browser already.
    if (event.cancelable) event.preventDefault();
  }, { passive: false });
}

// Shows whether a toggle is on. `mixed` stands for on in a part of what it applies to.
function setPressed(button, on) {
  button.setAttribute("aria-pressed", String(on));
}

// A row of buttons, one of which is chosen. Each option has a `value`, a `label`, a `hint` and
// perhaps an `icon`. `show(value)` marks the chosen one, or none.
function choices(name, options, choose) {
  const buttons = options.map((option) => {
    const action = () => choose(option.value);
    if (option.icon) return iconButton(option.icon, option.label, option.hint, action);
    return el("button", {
      type: "button", title: option.hint, "aria-label": option.hint, click: action,
    }, option.label);
  });
  const node = el("div", { class: "choices", role: "group", "aria-label": name }, ...buttons);
  const show = (value) => buttons.forEach((b, i) => setPressed(b, options[i].value === value));
  return { node, show };
}

// A number between two buttons, with its name below. The buttons call `step` with -1 or 1, again
// and again while they are held, and then `done` once. `done(true)` asks for these steps to be
// taken back, because the touch went on to scroll the page. `hints` says what the buttons do.
// `show(number, atStart, atEnd)` sets the number and turns off a button that has nowhere to go.
// `letGo()` has a button that is held do no more.
function stepper(name, hints, step, done) {
  const value = el("output", { "aria-label": name });
  const less = stepButton("minus", hints[0], () => step(-1), done);
  const more = stepButton("plus", hints[1], () => step(1), done);
  const node = el("div", { class: "stepper", role: "group", "aria-label": name },
    less.node, el("div", { class: "captioned" }, value, el("span", {}, name)), more.node);
  const show = (number, atStart, atEnd) => {
    value.textContent = String(number);
    less.node.disabled = atStart;
    more.node.disabled = atEnd;
  };
  const letGo = () => {
    less.letGo();
    more.letGo();
  };
  return { node, show, letGo };
}

function stepButton(iconName, hint, step, done) {
  let timer = 0;
  let stepped = false;
  let isHeld = false;
  const letGo = (isCancelled = false) => {
    clearTimeout(timer);
    if (!isHeld) return;
    isHeld = false;
    done(isCancelled);
  };
  const repeat = (wait) => {
    isHeld = true;
    step();
    // A button that has been turned off may not hear that it is let go.
    if (node.disabled) letGo();
    else timer = setTimeout(repeat, wait, REPEAT_EVERY);
  };
  const node = el("button", {
    type: "button", title: hint, "aria-label": hint,
    pointerdown(event) {
      // Some browsers also tell a button that is turned off.
      if (event.button !== 0 || node.disabled) return;
      stepped = true;
      repeat(REPEAT_AFTER);
    },
    pointerup: () => letGo(),
    pointerleave: () => letGo(),
    pointercancel: () => letGo(true),
    // A pointer has made its step already. A key or a screen reader clicks without one.
    click(event) {
      if (event.detail === 0 || !stepped) {
        step();
        done(false);
      }
      stepped = false;
    },
  }, icon(iconName));
  // What another finger or a key does is not a part of these steps.
  for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => letGo(), true);
  return { node, letGo };
}

// A button that turns something on and off, with a box in front of its name that shows which.
// `setPressed` sets it.
function toggleButton(label, hint, action) {
  return el("button", { type: "button", class: "toggle", title: hint, click: action },
    el("span", {}, label));
}

// The tools of a tab in a row, and after a gap the buttons that do something at once.
function toolRow(tools, ...actions) {
  const node = el("div", { class: "tools" }, tools.node);
  if (actions.length) node.append(el("div", {}, ...actions));
  return node;
}

// The drawing tools, by the numbers that the core has for them on sprites and on the map.
const DRAW = 0;
const ERASE = 1;
const FILL = 2;
const DRAWING_TOOLS = [
  { value: DRAW, icon: "pencil", label: "Draw", hint: "Draw" },
  { value: ERASE, icon: "eraser", label: "Erase", hint: "Erase" },
  { value: FILL, icon: "fill", label: "Fill", hint: "Fill an area" },
];

// How long a held step button waits before it repeats, and then between steps, in milliseconds.
const REPEAT_AFTER = 400;
const REPEAT_EVERY = 90;

// How far the two taps of a double tap are from each other at most, in milliseconds and in pixels.
const DOUBLE_TAP_TIME = 300;
const DOUBLE_TAP_SIZE = 40;

// The popup that is open, such as the menu. There is one at most.
let popup = null;

// Shows `panel`, a hidden element of the page, next to `opener`, the button that it belongs to. It
// goes away at a touch outside, which does nothing else, at Escape and at `closePopup`.
function openPopup(panel, opener) {
  closePopup();
  // An old message would cover the top of the menu.
  document.getElementById("toasts").replaceChildren();
  popup = { panel, opener };
  panel.hidden = false;
  opener.setAttribute("aria-expanded", "true");
  floatNextTo(panel, opener);
  // Only the keyboard gives an opener the focus, and only it needs to go on in the panel.
  if (document.activeElement !== opener) return;
  panel.querySelector("button:not(:disabled):not([hidden])")?.focus({ preventScroll: true });
}

function closePopup() {
  if (!popup) return;
  const { panel, opener } = popup;
  popup = null;
  const hadFocus = panel.contains(document.activeElement);
  panel.hidden = true;
  opener.setAttribute("aria-expanded", "false");
  if (hadFocus) opener.focus({ preventScroll: true });
}

function togglePopup(panel, opener) {
  if (popup?.panel === panel) closePopup();
  else openPopup(panel, opener);
}

// Above the opener, where the hand does not hide the panel, or below it. A panel that is too high
// for both goes over it, below the header.
function floatNextTo(panel, opener) {
  const at = opener.getBoundingClientRect();
  panel.style.maxHeight = "";
  const { offsetWidth: width, offsetHeight: height } = panel;
  const bar = document.getElementById("bar");
  // The header has the room beside a notch as its padding.
  const { paddingLeft, paddingRight } = getComputedStyle(bar);
  const left = clamp(at.left + (at.width - width) / 2,
    parseFloat(paddingLeft), innerWidth - parseFloat(paddingRight) - width);
  const above = at.top - height;
  const least = bar.offsetHeight;
  const top = above >= least ? above : at.bottom + height <= innerHeight ? at.bottom : least;
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
  panel.style.maxHeight = `${innerHeight - top}px`;
}

// The click handler of a button in a popup that closes the popup and does `action`.
function choosing(action) {
  return (event) => {
    closePopup();
    lastChoice = event;
    action();
  };
}

// The click that closed a popup that way, until the next touch.
let lastChoice = null;

// Whether the slides and the click of the current touch are to be ignored, because its start closed
// a popup.
let swallowTouch = false;

addEventListener("pointerdown", (event) => {
  // The second tap of a double tap is not meant for what the popup has covered.
  const isSecondTap = lastChoice && event.timeStamp - lastChoice.timeStamp < DOUBLE_TAP_TIME
    && Math.hypot(event.x - lastChoice.x, event.y - lastChoice.y) < DOUBLE_TAP_SIZE;
  lastChoice = null;
  const isOutside = popup
    && !popup.panel.contains(event.target) && !popup.opener.contains(event.target);
  swallowTouch = event.button === 0 && (isSecondTap || isOutside);
  if (isOutside) closePopup();
  if (isSecondTap || isOutside) event.stopImmediatePropagation();
}, true);

addEventListener("pointermove", (event) => {
  if (swallowTouch) event.stopImmediatePropagation();
}, true);

addEventListener("click", (event) => {
  if (!swallowTouch) return;
  swallowTouch = false;
  event.stopPropagation();
  event.preventDefault();
}, true);

addEventListener("resize", closePopup);

// Shows a button as pressed from the moment a finger lands on it, and long enough to be seen. A
// browser's own `:active` waits until it is clear that the finger does not scroll.
addEventListener("pointerdown", (event) => {
  const button = event.target.closest("button:enabled");
  if (!button) return;
  button.classList.add("down");
  const release = () => {
    for (const type of ["pointerup", "pointercancel"]) removeEventListener(type, release, true);
    setTimeout(() => button.classList.remove("down"), 100);
  };
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, release, true);
}, true);

// Leaves the keyboard's focus where it is when a mouse presses a button, so that the space bar
// plays a sound instead of pressing that button again.
addEventListener("mousedown", (event) => {
  if (event.target.closest("button")) event.preventDefault();
});

// Asks something in a dialog over the page and resolves to the `value` of the button that was
// pressed, or to null when the dialog was dismissed. The last button is the main one. `body` holds
// elements and strings.
function ask({ title, body = [], buttons }) {
  closePopup();
  // Fingers and mice leave the focus where it is. Only a keyboard has moved it to a control.
  const usesKeyboard = document.activeElement !== document.body;
  return new Promise((resolve) => {
    const finish = (value) => {
      resolve(value);
      dialog.close();
    };
    const actions = buttons.map(({ label, value }) =>
      el("button", { type: "button", click: () => finish(value) }, label));
    const content = body.map((part) => (typeof part === "string" ? el("p", {}, part) : part));
    const dialog = el("dialog", {
      "aria-label": title, tabindex: "-1",
      // The dialog's box fills it, so what lands on the dialog itself is on the backdrop.
      pointerdown: (event) => {
        if (event.target !== dialog) return;
        swallowTouch = event.button === 0;
        dialog.close();
      },
      close: () => {
        dialog.remove();
        // If no button has done it.
        resolve(null);
      },
    }, el("div", { class: "box" }, el("h2", {}, title),
      el("div", { class: "content" }, ...content), el("div", { class: "actions" }, ...actions)));
    document.body.append(dialog);
    dialog.showModal();
    // The browser has put the focus on the first button, where it only shows a ring that says
    // nothing to those who do not use the keyboard.
    if (!usesKeyboard) dialog.focus();
  });
}

function dialogIsOpen() {
  return document.querySelector("dialog[open]") !== null;
}

// Says what happened in a line over the top of the page's main part. It moves nothing, takes no
// touches and goes away by itself. A failure stays longer and says what to do next, so only another
// failure takes its place.
function toast(text, { failure = false } = {}) {
  const lines = document.getElementById("toasts");
  for (const old of lines.querySelectorAll(failure ? "p" : "p:not(.failure)")) old.remove();
  const line = el("p", { class: failure && "failure" }, text);
  lines.append(line);
  setTimeout(() => line.remove(), failure ? 6000 : 2500);
}
