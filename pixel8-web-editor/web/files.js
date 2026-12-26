"use strict";
// Files, the clipboard, and the copies of the work that the browser keeps.

const FILE_NAME = "assets.pixel8.json";

// The name to share it by. Chrome and its relatives do not share JSON files, but text. `canShare`
// does not tell.
const SHARED_NAME = navigator.userAgentData ? `${FILE_NAME}.txt` : FILE_NAME;

// The file that the document came from, if Save can write to it: its `handle`, the `bytes` that
// this page last read from it or wrote to it, and the save that was asked for last, `wanted`.
let linkedFile = null;

// The text of the document that is in a file, or null if none is, and whether that file is known to
// exist. The browser does not tell what became of a download.
let savedText = null;
let saveIsCertain = true;
// Counts the changes of these two. Of the pages that have the same document, the one with the
// highest count knows best.
let saveCount = 0;

// Counts the documents that have been opened, for the editors to notice that there is another one.
let documentCount = 0;

function isUnsaved() {
  return kept.text !== savedText;
}

function setSaved(text, isCertain = true) {
  savedText = text;
  saveIsCertain = isCertain;
  saveCount++;
  // This is not a `refresh`, because a stroke may have begun while the file was written.
  showProject();
  // The end of a save can wake up a page that was asleep. It takes a moment until that sees what
  // another page has stored since.
  storeSoon();
}

// Shows a document that has just replaced the one before.
function documentReplaced(handle = null, bytes = null) {
  // Other pages may still have that one. They have to know what is in its file.
  store();
  documentCount++;
  stored = neverStored();
  linkedFile = handle && { handle, bytes, wanted: null };
  refresh();
  setSaved(kept.text);
}

// ---- Opening ----

async function openFile() {
  let handle, file;
  try {
    [handle] = await showOpenFilePicker();
    file = await handle.getFile();
  } catch (error) {
    // Some browsers lack this picker, and a page in a frame may not use it. The plain one works
    // there, but Save cannot write to a file that comes from it.
    if (error.name !== "AbortError") fileInput.click();
    return;
  }
  loadFile(file, handle);
}

// It has no `accept`, because an iPhone would not let a file of a type it does not know be chosen.
const fileInput = el("input", {
  type: "file", hidden: true,
  change() {
    const [file] = fileInput.files;
    if (file) loadFile(file);
    // The same file can be chosen again.
    fileInput.value = "";
  },
});
document.body.append(fileInput);

async function loadFile(file, handle = null) {
  let bytes = null;
  try {
    // A phone may not have the memory for a whole video.
    if (file.size <= MOST_BYTES) bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    toast(`${file.name} could not be read. Try to open it again.`, { failure: true });
    return;
  }
  // A file from a cloud can take a while to arrive, and there may be new work by then.
  if (bytes && !(await mayReplace(`Open ${file.name}?`, "Open"))) return;
  if (!bytes || !putBytes(bytes)) {
    toast(`${file.name} is too large for a cart or an ${FILE_NAME}.`, { failure: true });
    return;
  }
  const format = wasm.pixel8_edit_load();
  if (format === 0) {
    toast(`${file.name} did not open. ${outText()}`, { failure: true });
    return;
  }
  // A cart is only read. Save puts its assets into a file of their own.
  const isAssets = format === 1;
  documentReplaced(isAssets ? handle : null, bytes);
  toast(isAssets ? `Opened ${file.name}` : `Opened the assets of ${file.name}`);
}

async function newDocument() {
  if (!(await mayReplace("Start a new project?", "Start new"))) return;
  wasm.pixel8_edit_new_document();
  documentReplaced();
  toast("Started a new project");
}

// Asks before work goes away that is in no file, or perhaps in none.
async function mayReplace(title, verb) {
  // A file can arrive while the user is in another page that goes on with the same document. This
  // page may only see that when the user comes back.
  if (document.hidden) {
    await new Promise((resolve) => {
      document.addEventListener("visibilitychange", resolve, { once: true });
    });
  }
  if (!isUnsaved() && saveIsCertain) return true;
  return confirmed(title, verb, isUnsaved() ? "Your unsaved changes will be lost."
    : `Make sure that the ${FILE_NAME} you saved has arrived. This page cannot see that.`);
}

async function confirmed(title, verb, text) {
  const buttons = [{ label: "Cancel", value: false }, { label: verb, value: true }];
  return (await ask({ title, body: [text], buttons })) === true;
}

// Dropping a file on the page opens it.
addEventListener("dragover", (event) => event.preventDefault());
addEventListener("drop", async (event) => {
  event.preventDefault();
  const [item] = event.dataTransfer.items;
  const file = item?.getAsFile();
  if (!file || dialogIsOpen()) return;
  // Both have to be asked for before the first wait, because the event's data is gone after it.
  const handle = item.getAsFileSystemHandle?.().catch(() => null);
  loadFile(file, await handle);
});

// ---- Saving ----

// The saves to files, one after another. If two went on at once, the older one could be the last to
// write.
let saves = Promise.resolve();

async function saveFile() {
  const bytes = documentBytes();
  refresh();
  const { text } = kept;
  if (!linkedFile) {
    download(bytes);
    if (window.parent !== window) {
      // A frame can keep a download from happening at all.
      toast(`Downloading ${FILE_NAME}. If it does not arrive, open the editor in its own tab.`);
      return;
    }
    setSaved(text, false);
    toast(`Downloaded ${FILE_NAME}`);
    return;
  }
  const file = linkedFile;
  const save = { bytes, text };
  file.wanted = save;
  // Nothing else stays in the file. Other pages have to know that before they come to the front,
  // which can be before this has ended.
  if (savedText !== text) setSaved(null);
  saves = saves.then(() => writeTo(file, save));
  await saves;
}

// Writes a save to the file it was asked for, unless that is not wanted any more: a newer save of
// that file takes the place of those that wait.
async function writeTo(file, save) {
  if (file.wanted !== save) return;
  const { handle } = file;
  let isWritten = false;
  try {
    if (!(await mayWrite(file))) {
      // The answer is also for a save that was asked for before the question came up.
      file.wanted = null;
      return;
    }
    const writer = await handle.createWritable();
    await writer.write(save.bytes);
    await writer.close();
    isWritten = true;
    file.bytes = save.bytes;
    toast(`Saved to ${handle.name}`);
  } catch {
    // The newer save tells if it fails, too.
    if (file.wanted !== save) return;
    download(save.bytes);
    toast(`Could not write to ${handle.name}. Downloaded a copy instead.`, { failure: true });
  }
  // Another document may have been opened in the meantime, or a newer save asked for.
  if (file === linkedFile && file.wanted === save) setSaved(save.text, isWritten);
}

// Asks before what another program has written to the file goes away.
async function mayWrite({ handle, bytes }) {
  const found = new Uint8Array(await (await handle.getFile()).arrayBuffer());
  const isOurs = found.length === bytes.length && found.every((b, i) => b === bytes[i]);
  return isOurs || confirmed(`Save over ${handle.name}?`, "Save over it",
    "Something else has changed this file, such as the console. Those changes will be lost.");
}

function download(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
  el("a", { href: url, download: FILE_NAME }).click();
  // The browser may take a while to ask what to do with it.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function canShare() {
  try {
    return navigator.canShare({ files: [shareable(new Uint8Array(1))] });
  } catch {
    return false;
  }
}

async function shareFile() {
  const bytes = documentBytes();
  refresh();
  const { text } = kept;
  try {
    await navigator.share({ files: [shareable(bytes)] });
  } catch (error) {
    if (error.name === "AbortError") return;
    toast("This browser does not share the file. Use Save instead.", { failure: true });
    return;
  }
  setSaved(text, false);
  if (SHARED_NAME !== FILE_NAME) toast(`Shared as ${SHARED_NAME}. Take the .txt off again.`);
}

function shareable(bytes) {
  const type = SHARED_NAME === FILE_NAME ? "application/json" : "text/plain";
  return new File([bytes], SHARED_NAME, { type });
}

// ---- The clipboard ----

// What was copied here last, and whether the system's clipboard has it, too. A browser can keep the
// page away from that.
let copiedText = "";
let copyIsShared = false;

// The buttons that work on what the front tab has selected. While the browser asks whether the page
// may use the clipboard, another tab can come to the front.
function clipboardButtons() {
  return [
    iconButton("copy", "Copy", "Copy (Ctrl+C)", async () => {
      const name = front.clip.copies();
      const text = textToCopy();
      if (text === null) return;
      copyIsShared = await writeClipboard(text);
      toast(`Copied ${name}${copyIsShared ? "" : ", for the Paste button on this page only"}`);
    }),
    iconButton("paste", "Paste", "Paste (Ctrl+V)", async () => {
      const { clip } = front;
      paste(clip, await textToPaste());
    }),
  ];
}

// The clipboard text of what the tab has selected. Null after saying why there is none.
function textToCopy() {
  const done = wasm.pixel8_edit_copy(front.clip.number);
  const text = outText();
  refresh();
  if (done) return (copiedText = text);
  toast(text, { failure: true });
  return null;
}

// What the Paste button pastes: the text of the system's clipboard, or what was copied here if that
// did not get there or the browser does not let the page read it.
async function textToPaste() {
  const shared = await readClipboard();
  return copyIsShared && shared !== null ? shared : copiedText || shared;
}

// Pastes a text on the tab that `clip` is of.
function paste(clip, text) {
  if (!text || !putText(text)) {
    toast("There is nothing to paste. Copy something first.", { failure: true });
    return;
  }
  const done = wasm.pixel8_edit_paste(clip.number);
  const message = outText();
  refresh();
  toast(message, { failure: !done });
}

async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return writeClipboardFromSelection(text);
  }
}

// The way before `navigator.clipboard`, which works in more places.
function writeClipboardFromSelection(text) {
  const area = el("textarea", { readonly: true, class: "off-screen" });
  area.value = text;
  document.body.append(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

// The text of the system's clipboard, which is empty if that has something else, such as a picture.
// Null if the browser does not tell.
async function readClipboard() {
  try {
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

// On Linux, a click of the middle mouse button pastes, too. Here, that button moves the view.
let middleClickTime = -Infinity;
addEventListener("mouseup", (event) => {
  if (event.button === 1) middleClickTime = event.timeStamp;
}, true);

// The keyboard's copy and paste come as events that carry the clipboard, so no browser asks for
// permission. Where no text is selected, Safari only sends them if the ones before them are
// cancelled.
for (const type of ["beforecopy", "beforepaste"]) {
  addEventListener(type, (event) => event.preventDefault());
}
addEventListener("copy", (event) => {
  // The text area is the one of `writeClipboardFromSelection`.
  if (event.target.matches?.("textarea") || dialogIsOpen() || !front?.clip) return;
  const text = textToCopy();
  if (text === null) return;
  event.preventDefault();
  event.clipboardData.setData("text/plain", text);
  copyIsShared = true;
  toast(`Copied ${front.clip.copies()}`);
});
addEventListener("paste", (event) => {
  if (dialogIsOpen() || !front?.clip) return;
  event.preventDefault();
  if (event.timeStamp - middleClickTime < 200) return;
  paste(front.clip, event.clipboardData.getData("text/plain"));
});

// ---- The browser's copies of the work ----
//
// There are two of them. One is only for this page, because a browser throws away pages that are in
// the background and loads them again later. The other one is what a new page starts with. All
// pages share that, so it holds the document that was changed last. Pages that have the same
// document take over from it what the others have made of that.

// The text of the document at a revision, for `store` to write. It is null as long as there is
// nothing to write.
let kept = { revision: null, text: null };
// The document as this page has last stored it or taken it over. Pages that go on with the same
// document have the same `id` for it. `changes` is a version vector: it has the number of changes
// that each page has made, by its `pageId`. It tells whether a page has seen those of another one.
const pageId = newId();
let stored = neverStored();
// Whether the user has not been told yet that this page shows what another one has changed.
let hasTakenOver = false;
// Whether the user has been told that the browser only keeps the work of another page, since it has
// last kept the work of this one.
let hasWarned = false;
// Whether the browser is about to close this page without a question.
let isClosing = false;
let keepTimer = 0;
let storageWorks = true;

// Has the document stored shortly after it has changed. Its text is taken from the core right away,
// because taking it ends a stroke, and one may have begun by then.
function keepSoon() {
  const { revision } = state;
  if (kept.revision === revision) return;
  // The user goes on here. Another page can have kept the browser from quitting.
  isClosing = false;
  kept = { revision, text: new TextDecoder().decode(documentBytes()) };
  storeSoon();
}

function storeSoon() {
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => {
    store();
    warn();
  }, STORE_AFTER);
}

// Stores the work, for the other pages, too, if it has something new for them. Otherwise, it leaves
// what they share, which can be newer than what this page has heard of: when the browser quits, all
// pages store at the same moment. A change replaces another document there. It does not replace
// changes to this one that this page has not seen: nobody else may have them, because a page whose
// work is there closes without a question.
function store() {
  clearTimeout(keepTimer);
  if (kept.text === null) return;
  const shared = sharedWork();
  const isSame = shared?.id === stored.id;
  if (isSame) {
    // Another page may have saved it since.
    learnFrom(shared);
    showProject();
  }
  const hasChanged = kept.text !== stored.text;
  if (hasChanged) stored.changes[pageId] = (stored.changes[pageId] ?? 0) + 1;
  const saves = { savedText, saveIsCertain, saveCount };
  const own = { ...stored, text: kept.text, ...saves, tab: front.id, ...selections() };
  // Whether this page knows of all changes that they share, and of one more.
  const isNewer = lacks(shared, own) && !lacks(own, shared);
  let forAll = null;
  if (isNewer || (!isSame && hasChanged)) forAll = own;
  // Which text is saved does not depend on whose version they share.
  else if (isSame && shared.saveCount < saveCount) forAll = { ...shared, ...saves };
  writeWork(own, forAll);
  if (hasWarned && isShared()) hasWarned = false;
}

// Writes the work to the browser's storage: to the copy that is only for this page and, if there is
// something `forAll`, to the shared one.
function writeWork(own, forAll) {
  try {
    const text = JSON.stringify(own);
    sessionStorage.setItem(STORAGE_KEY, text);
    if (forAll) localStorage.setItem(STORAGE_KEY, forAll === own ? text : JSON.stringify(forAll));
    stored.text = own.text;
    storageWorks = true;
  } catch {
    // It can be full, or missing, such as in a frame. Once is enough to say so.
    if (storageWorks) {
      toast("This browser does not keep your work. Save it before you leave.", { failure: true });
    }
    storageWorks = false;
  }
}

// The work that the pages share. Null if there is none, or none from here.
function sharedWork() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

// What is selected on the tabs.
function selections() {
  const { block: { col, row, size }, sfx: { slot }, music: { pattern } } = state;
  return { block: [col, row, size], slot, pattern };
}

// Whether a new page would go on with this page's work.
function isShared() {
  return storageWorks && hasAllOf(sharedWork(), stored);
}

// Loads the work that the browser has kept and shows it. If it does not open, it stays in the
// storage until something changes here, so that it is not lost.
function restore() {
  let work = null, other = null, place = null, hasFailed = false;
  try {
    const shared = sharedWork();
    const own = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    // Another page may have gone on with this one's document.
    [work, other] = own && !hasAllOf(shared, own) ? [own, shared] : [shared, own];
    // The user comes back to where this page was left.
    place = own ?? shared;
    hasFailed = sessionStorage.getItem(RESTORING_KEY) !== null;
    // This stays there if the work stops the editor, which would otherwise happen each time.
    if (work) sessionStorage.setItem(RESTORING_KEY, "yes");
  } catch {
    // There is no storage, or this is not from here.
  }
  const text = work?.text;
  const opens = text && !hasFailed && putText(text) && wasm.pixel8_edit_load() === 1;
  if (opens) {
    goOnWith(work, place);
    // The file can have another text by now, and maybe only the other copy tells of that.
    if (other?.id === work.id) learnFrom(other);
  } else {
    kept.revision = readState().revision;
  }
  showTab(opens ? place.tab : null);
  if (text) sessionStorage.removeItem(RESTORING_KEY);
  if (opens && isUnsaved()) toast("Your unsaved work is back");
  comeBack();
  if (text && !opens) rescue(text);
}

// Takes over what another page has made of this page's document, for the next change here to go on
// from that. If both have changed it without seeing each other's change, each goes on with its own.
function catchUp() {
  if (coreStopped || !front) return;
  const work = sharedWork();
  if (work?.id !== stored.id) return;
  // The steps to undo do not survive a load, so the same text is not loaded again.
  if (work.text !== stored.text && kept.text === stored.text && hasAllOf(work, stored)) {
    const selected = selections();
    front.hide();
    if (!putText(work.text) || wasm.pixel8_edit_load() !== 1) return;
    goOnWith(work, selected);
    refresh();
    hasTakenOver = true;
  }
  // The other page may lack a change or a save that this one knows of.
  store();
}

// Two pages can store at the same moment, before they see each other's work. The one that was last
// learns of a save from what it has replaced, and puts that back: the other page can be closed by
// now, without a question, because its work was there.
function putBack(text) {
  try {
    const work = JSON.parse(text), shared = sharedWork();
    if (work?.id === stored.id) {
      learnFrom(work);
      showProject();
      storeSoon();
    }
    // Nothing goes away with this. Either that work has all that they share now, or this page has,
    // and does not close with it unsaved.
    const isKept = hasAllOf(stored, shared) && !(isClosing && isUnsaved());
    if (lacks(shared, work) && (hasAllOf(work, shared) || isKept)) {
      localStorage.setItem(STORAGE_KEY, text);
    }
  } catch {
    // It is not from here, or there is no room for it.
  }
}

// Goes on with work from the storage that the core has just loaded.
function goOnWith(work, { block, slot, pattern }) {
  wasm.pixel8_edit_select(...block);
  wasm.pixel8_edit_sfx_select(slot);
  wasm.pixel8_edit_music_select(pattern);
  kept = { revision: readState().revision, text: work.text };
  stored = { id: work.id, text: work.text, changes: work.changes };
  learnFrom(work);
}

// What `stored` is for a document that is new to the browser's storage.
function neverStored() {
  return { id: newId(), text: null, changes: {} };
}

function newId() {
  return Math.random().toString(36).slice(2);
}

// Whether some work has all the changes that other work of the same document has. If two pages have
// changed the document without seeing each other's change, neither has.
function hasAllOf(work, other) {
  return work?.id === other?.id
    && Object.entries(other.changes).every(([page, count]) => work.changes[page] >= count);
}

// Whether some work lacks a change that other work of the same document has.
function lacks(work, other) {
  return work?.id === other?.id && !hasAllOf(work, other);
}

// Takes over what stored work of this page's document tells about its changes and its saves, but
// not its text.
function learnFrom(work) {
  // After changes that this page has not seen, the document can be back at the same text.
  if (work.text === stored.text || work.text === kept.text) {
    for (const [page, count] of Object.entries(work.changes)) {
      stored.changes[page] = Math.max(count, stored.changes[page] ?? 0);
    }
  }
  if (work.saveCount > saveCount) ({ savedText, saveIsCertain, saveCount } = work);
}

// A page in the background can be thrown away at any time, without a word.
function leave() {
  if (coreStopped || !front) return;
  front.hide();
  refresh();
  store();
}

function comeBack() {
  catchUp();
  if (hasTakenOver) toast("Took over your changes from another tab");
  hasTakenOver = false;
  warn();
}

// Tells the user, once, that a new page would not go on with the unsaved work of this one. A phone
// does not ask before it closes a page.
function warn() {
  if (hasWarned || document.hidden || !storageWorks || !isUnsaved() || isShared()) return;
  toast("A new tab will not have these changes. Save them to a file before you close this one.",
    { failure: true });
  hasWarned = true;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) leave();
  else comeBack();
});
addEventListener("pagehide", leave);
addEventListener("beforeunload", (event) => {
  leave();
  isClosing = !isUnsaved() || isShared();
  if (isClosing) return;
  event.preventDefault();
  // Older browsers look at this instead.
  event.returnValue = true;
});
// With two windows side by side, the page that the user leaves is not hidden.
addEventListener("focus", comeBack);
addEventListener("blur", store);
// Another page has stored something. The user can be back from there before this arrives.
addEventListener("storage", ({ key, newValue }) => {
  if (key !== STORAGE_KEY) return;
  putBack(newValue);
  if (document.hasFocus()) comeBack();
  else catchUp();
});

// Offers a way on after the core has trapped. What is kept here is from before that.
async function stopped() {
  store();
  const buttons = [{ label: "Reload", value: "reload" }];
  if (kept.text !== null) buttons.unshift({ label: "Save as a file", value: "save" });
  let answer = null;
  // The page is of no use any more, so the question comes back when it is dismissed.
  while (answer !== "reload") {
    answer = await ask({
      title: "The editor has stopped",
      body: [storageWorks
        ? "Something went wrong. Your work is safe up to the last change. Reload the page to go on."
        : "Something went wrong. Save your work as a file, then reload the page and open it."],
      buttons,
    });
    if (answer === "save") {
      download(new TextEncoder().encode(kept.text));
      setSaved(kept.text, false);
    }
  }
  location.reload();
}

// Offers work that does not open as a file.
async function rescue(text) {
  let wanted = null;
  // The next change replaces it, so a stray tap must not count as an answer.
  while (wanted === null) {
    wanted = await ask({
      title: "Your last work does not open",
      body: [`The browser has kept it, but the editor cannot read it. Save it as a file if you need
        it.`],
      buttons: [{ label: "Start new", value: false }, { label: "Save as a file", value: true }],
    });
  }
  if (wanted) download(new TextEncoder().encode(text));
}

// The most that the core takes in. No cart comes close.
const MOST_BYTES = 32 << 20;

const STORAGE_KEY = "pixel8-editor";
const RESTORING_KEY = "pixel8-editor-restoring";
const STORE_AFTER = 400;
