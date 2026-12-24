"use strict";
// The frame around the tabs: the header, the tab bar, the menu, undo, the shortcuts and the start.
//
// Each editor is a tab, an object that its script makes and `TABS` lists. All scripts share one
// scope, so a tab's script keeps its names in a function and adds only the tab to that scope. A tab
// has these members:
//
//   id              Its name for `showTab`, which is also the name of its part in a `Change`.
//   title, icon     Its label and its icon (see icons.js) in the tab bar.
//   build(panel)    Fills its panel. Called once, before the tab is shown for the first time.
//   update(change)  Shows `state`, which has just been read again. Called when something may have
//                   changed and when the tab comes to the front. After an undo or a redo, `change`
//                   is what that changed, for the tab to bring into view.
//   hide()          Ends what is in progress, such as a stroke or a sound. Called when another tab
//                   comes to the front and when the page goes to the background.
//   play()          Plays or stops its sound, for the space bar. Optional.
//   clip            What copy and paste need to know, on a tab that has them:
//     number          its number in the core's clipboard functions,
//     copies()        what is copied, for the message, such as "sprite 1".
//
// A tab calls into the core as it likes and then `refresh()`, which reads the state again and
// passes it on to the frame, the front tab and the autosave. While a finger draws, it is enough to
// paint the canvas again. A step that has several calls goes between `pixel8_edit_begin` and
// `pixel8_edit_commit`.
//
// What tabs are made of: buttons, popups and toasts (ui.js), canvases to draw in (viewport.js), the
// sheet to select a block of sprites (sheet.js), the clipboard buttons (files.js) and the sound
// (audio.js).

const TABS = [spritesTab, mapTab, sfxTab, musicTab];

const UNSAVED = "Not saved yet";

// The core's state, as `refresh` has read it last. Only the core changes it.
let state = null;

// The tab that is shown.
let front = null;

const bar = {
  menu: iconButton("menu", "Menu", "Menu", () => {
    shareItem.hidden = !canShare();
    togglePopup(menu, bar.menu);
  }),
  name: el("h1", {}),
  dot: el("span", { class: "dot", role: "img", title: UNSAVED, "aria-label": UNSAVED }),
  undo: iconButton("undo", "Undo", "Undo (Ctrl+Z)", () => step(true)),
  redo: iconButton("redo", "Redo", "Redo (Ctrl+Y)", () => step(false)),
  save: iconButton("save", "Save", "Save (Ctrl+S)", saveFile),
};

const shareItem = menuItem("share", "Share", shareFile);
const menu = el("div", {
  class: "popup menu scrolls", role: "group", "aria-label": "Menu", hidden: true,
}, menuItem("open", "Open", openFile), shareItem, menuItem("page", "New project", newDocument),
  menuItem("help", "Help", showHelp));

const tabBar = choices("Tabs", TABS.map(({ id, title, icon }) => ({
  value: id, label: title, hint: title, icon,
})), (id) => showTab(id));
tabBar.node.id = "tabs";

document.getElementById("bar").append(bar.menu, el("div", { class: "project" }, bar.name, bar.dot),
  tabBar.node, bar.undo, bar.redo, bar.save);
document.getElementById("app").append(menu);

start().catch((error) => {
  console.error(error);
  document.getElementById("loading").textContent = `The editor could not start: ${error.message}`;
});

async function start() {
  await startCore(stopped);
  restore();
  document.getElementById("loading").remove();
}

// Reads the state and shows it. After an undo or a redo, `change` is what the core says about it.
function refresh(change = null) {
  state = readState();
  // First, because the header shows whether the text that this keeps is in a file.
  keepSoon();
  showProject();
  front?.update(change);
}

// Shows in the header what the state says about the whole document.
function showProject() {
  const name = state.name || "untitled";
  bar.name.textContent = name;
  bar.dot.hidden = !isUnsaved();
  bar.undo.disabled = !state.undo;
  bar.redo.disabled = !state.redo;
  document.title = `${name} - pixel8 editor`;
}

// Brings a tab to the front, the first one if there is none by that name.
function showTab(name, change = null) {
  const tab = TABS.find((candidate) => candidate.id === name) ?? TABS[0];
  const { id } = tab;
  closePopup();
  if (front !== tab) {
    front?.hide();
    front = tab;
    for (const panel of document.querySelectorAll("#main > .tab")) panel.hidden = true;
    let panel = document.getElementById(`tab-${id}`);
    if (!panel) {
      panel = el("section", { id: `tab-${id}`, class: "tab", "aria-label": tab.title });
      document.getElementById("main").append(panel);
      state = readState();
      tab.build(panel);
    }
    panel.hidden = false;
    document.getElementById("app").dataset.tab = id;
    tabBar.show(id);
  }
  refresh(change);
}

// Undoes or redoes a step and goes to the tab where it can be seen.
function step(back) {
  closePopup();
  if (!(back ? wasm.pixel8_edit_undo() : wasm.pixel8_edit_redo())) {
    // The core has ended the stroke that was in progress all the same.
    refresh();
    return;
  }
  const change = JSON.parse(outText());
  if (change[front.id]) {
    refresh(change);
    return;
  }
  const place = TABS.find((tab) => change[tab.id]);
  showTab(place.id, change);
  toast(`${back ? "Undid" : "Redid"} a change in ${place.title}`);
}

function menuItem(iconName, label, action) {
  return el("button", { type: "button", click: choosing(action) }, icon(iconName), label);
}

function showHelp() {
  const topics = [
    ["One finger", "Draws with the tool you chose."],
    ["Two fingers", `Move and zoom the map and larger sprites. What the first finger drew on the way
      is taken back.`],
    ["Your work", `The browser keeps it for your next visit, but can also throw it away. Save gives
      you an ${FILE_NAME} for the folder of your project.`],
    ["The rest", `Effects, filters and loops of sounds are in the console. A sound loses them when
      you erase its last audible note or, if all are muted, its last note. One with a drawn waveform
      keeps them, because other sounds can use it as an instrument.`],
  ];
  if (matchMedia("(any-hover: hover)").matches) {
    topics.push(
      ["Mouse", "The wheel zooms, and the middle button moves the view."],
      ["Keys", "Ctrl+Z, Y, S, C and V do the usual, and Space plays."]);
  }
  const list = topics.flatMap(([topic, text]) => [el("dt", {}, topic), el("dd", {}, text)]);
  ask({
    title: "Help",
    body: [el("dl", {}, ...list)],
    buttons: [{ label: "Done", value: true }],
  });
}

addEventListener("keydown", (event) => {
  if (coreStopped || dialogIsOpen()) return;
  // These press the button that has the focus.
  if (event.target.matches?.("button") && (event.key === " " || event.key === "Enter")) return;
  if (event.key === "Escape") {
    closePopup();
  } else if (event.ctrlKey || event.metaKey) {
    const action = {
      z: () => step(!event.shiftKey), y: () => step(false), s: saveFile,
    }[event.key.toLowerCase()];
    if (!action) return;
    event.preventDefault();
    // Only undo and redo go on while the key is held.
    if (!event.repeat || action !== saveFile) action();
  } else if (event.key === " " && !event.repeat) {
    front?.play?.();
  }
});

// A long press opens no menu of the browser.
addEventListener("contextmenu", (event) => event.preventDefault());

// On a Mac, Safari would zoom the whole page by a pinch on the touchpad.
addEventListener("gesturestart", (event) => event.preventDefault());

// A browser can drop the pictures in the canvases of a page in the background, and tells when it
// takes new ones.
addEventListener("contextrestored", () => front?.update(), true);
