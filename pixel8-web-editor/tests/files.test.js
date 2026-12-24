"use strict";
// Tests of the page's files.js: saving, the clipboard, and the copies of the work that the browser
// keeps. Node runs them, with nothing to install or to build:
//
//   node --test pixel8-web-editor/tests/*.js
//
// files.js is the page's own. The browser, the core and the rest of the page are stand-ins that do
// just enough for it. Their document is a text, and each edit of it is a step to undo.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

test("a save waits for the one before it", async () => {
  const file = new WritableFile("as opened");
  const page = openPage();
  await page.open(file);

  const goOn = file.holdNextRead();
  page.edit("first");
  const first = page.save();
  await turns();
  page.edit("second");
  const second = page.save();
  await turns();
  assert.deepEqual(file.writes, [], "the first save still looks at the file");
  goOn();
  await Promise.all([first, second]);

  assert.deepEqual(file.writes, ["first", "second"]);
  assert.ok(!page.isUnsaved());
  assert.deepEqual(page.questions, []);
  assert.deepEqual(page.downloads, []);
});

test("only the newest of the saves that wait is written", async () => {
  const file = new WritableFile("as opened");
  const page = openPage();
  await page.open(file);

  const goOn = file.holdNextRead();
  const saves = [];
  for (const text of ["first", "second", "third"]) {
    page.edit(text);
    saves.push(page.save());
    await turns();
  }
  page.edit("not to be saved");
  goOn();
  await Promise.all(saves);

  assert.deepEqual(file.writes, ["first", "third"]);
  assert.ok(page.isUnsaved());
});

test("the work is not saved as long as a newer save of the file waits", async () => {
  const file = new WritableFile("as opened");
  const page = openPage();
  await page.open(file);

  const goOn = file.holdNextRead();
  page.edit("first");
  const first = page.save();
  await turns();
  page.edit("second");
  const second = page.save();
  const goOnAgain = file.holdNextRead();
  goOn();
  await first;
  assert.deepEqual(file.writes, ["first"]);

  // The file has this for now, but the second save will replace it.
  page.edit("first");
  assert.ok(page.isUnsaved());
  goOnAgain();
  await second;
  assert.equal(file.text, "second");
  assert.ok(page.isUnsaved());
});

test("an edit that is taken back leaves the work saved", async () => {
  const page = openPage();
  await page.open(new WritableFile("as opened"));
  page.edit("something else");
  assert.ok(page.isUnsaved());
  page.edit("as opened");
  assert.ok(!page.isUnsaved());
});

test("a save goes to the file it was asked for", async () => {
  for (const goElsewhere of [
    (page) => page.open(new WritableFile("another file")),
    (page) => page.files.newDocument(),
  ]) {
    const file = new WritableFile("as opened");
    const page = openPage();
    await page.open(file);

    const goOn = file.holdNextRead();
    page.edit("first");
    const save = page.save();
    page.answer(true);
    await goElsewhere(page);
    page.edit("of the next document");
    goOn();
    await save;

    assert.deepEqual(file.writes, ["first"]);
    assert.deepEqual(page.downloads, []);
    assert.equal(page.questions.length, 1, "only about the unsaved work");
    assert.ok(page.isUnsaved(), "the next document is in no file");
  }
});

test("a file that something else has changed is only written after a yes", async () => {
  const file = new WritableFile("as opened");
  const page = openPage();
  await page.open(file);
  file.text = "by the console";

  // Both saves are asked for before the question comes up, so its answer is for both.
  const goOn = file.holdNextRead();
  page.edit("first");
  const first = page.save();
  await turns();
  page.edit("second");
  const second = page.save();
  page.answer(false);
  goOn();
  await Promise.all([first, second]);
  assert.equal(page.questions.length, 1);
  assert.equal(file.text, "by the console");
  assert.ok(page.isUnsaved());

  page.answer(true);
  await page.save();
  assert.equal(page.questions.length, 2);
  assert.equal(file.text, "second");
  assert.ok(!page.isUnsaved());
});

test("a file that the page may not write to makes way for one download", async () => {
  const file = new WritableFile("as opened");
  const page = openPage();
  await page.open(file);
  file.isWritable = false;

  const goOn = file.holdNextRead();
  page.edit("first");
  const first = page.save();
  await turns();
  page.edit("second");
  const second = page.save();
  goOn();
  await Promise.all([first, second]);
  assert.deepEqual(file.writes, []);
  assert.deepEqual(page.downloads, ["second"]);
  assert.match(page.toasts.at(-1), /Downloaded a copy instead/);
  assert.ok(!page.isUnsaved());

  // That does not keep the next save from its turn.
  file.isWritable = true;
  page.edit("third");
  await page.save();
  assert.deepEqual(file.writes, ["third"]);
});

test("the work is stored when the user may leave the page", () => {
  // Browsers differ in which of these events they send.
  for (const goAway of ["blur", "leave", "vanish", "close"]) {
    const browser = new Browser();
    const page = openPage(browser);
    page.edit("a star");
    page[goAway]();
    assert.equal(openPage(browser).core.text, "a star", goAway);
  }
});

test("a page that another one has only looked at keeps its steps to undo", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  assert.equal(other.core.text, "a star");
  other.showTab("map");
  other.leave();

  page.comeBack();
  assert.equal(page.core.steps, 1);
  assert.deepEqual(page.toasts, []);
  assert.ok(page.isUnsaved());

  // They still work on the same document.
  page.edit("two stars");
  page.leave();
  other.comeBack();
  assert.equal(other.core.text, "two stars");
});

test("a page learns that another one has saved the work", async () => {
  // It can store its own work before it hears of that.
  for (const learn of ["comeBack", "blur"]) {
    const browser = new Browser();
    const page = openPage(browser);
    page.edit("a star");
    page.leave();
    const other = openPage(browser);
    await other.save();
    other.leave();
    assert.deepEqual(other.downloads, ["a star"]);

    page[learn]();
    assert.equal(page.core.steps, 1);
    assert.ok(!page.isUnsaved());

    // An edit that is taken back in the other page does not make it unsaved again.
    other.comeBack();
    other.edit("two stars");
    other.edit("a star");
    other.leave();
    page.comeBack();
    assert.ok(!page.isUnsaved());

    // It was a download, and the browser does not tell whether that has arrived.
    page.answer(false);
    await page.files.newDocument();
    assert.deepEqual(page.questions, ["Start a new project?"]);
  }
});

test("a page tells of a save that another one did not know when it changed the work", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  other.fallAsleep();
  page.comeBack();
  await page.save();
  page.pause();
  other.edit("two stars");
  other.pause();
  page.hear();
  assert.equal(page.core.text, "two stars");
  assert.ok(page.isUnsaved());

  other.wakeUp();
  other.edit("a star");
  assert.ok(!other.isUnsaved());
});

test("a page learns of a save by one that goes its own way", async () => {
  const browser = new Browser();
  const file = new WritableFile("a star");
  const page = openPage(browser);
  await page.open(file);
  page.pause();
  const other = openPage(browser);
  page.edit("two stars");
  other.edit("a moon");
  other.pause();
  page.hear();
  await page.save();
  page.pause();
  assert.equal(file.text, "two stars");
  assert.equal(openPage(browser).core.text, "a moon");

  other.hear();
  other.edit("a star");
  assert.ok(other.isUnsaved(), "the file has something else by now");
});

test("a page learns of a save although another project was stored since", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("a star"));
  page.edit("two stars");
  page.pause();
  const [other, elsewhere] = [openPage(browser), openPage(browser)];
  await page.save();
  page.pause();
  elsewhere.answer(true);
  for (let i = 0; i < 3; i++) await elsewhere.files.newDocument();
  elsewhere.pause();

  assert.ok(other.isUnsaved());
  other.hear();
  assert.ok(!other.isUnsaved());
  assert.equal(other.core.text, "two stars");
});

test("a page learns of a save although another project takes its place right away", async () => {
  const browser = new Browser();
  const file = new WritableFile("a star");
  const page = openPage(browser);
  await page.open(file);
  page.pause();
  const other = openPage(browser);
  page.edit("two stars");
  await page.save();
  await page.files.newDocument();
  page.pause();

  // The work itself is not there any more, but the news tells of the save.
  other.hear();
  assert.equal(other.core.text, "a star");
  assert.equal(file.text, "two stars");
  assert.ok(other.isUnsaved());
  // A copy of that page knows it, too.
  other.pause();
  assert.ok(openPage(browser, new Map(other.session)).isUnsaved());
});

test("a page learns of a save that it has replaced before it could see it", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("a star"));
  page.edit("two stars");
  page.pause();
  const other = openPage(browser);
  other.fallAsleep();
  await page.save();
  assert.ok(!page.close());
  other.edit("three stars");
  other.pause();

  other.wakeUp();
  other.edit("two stars");
  assert.ok(!other.isUnsaved());
  other.edit("a star");
  assert.ok(other.isUnsaved(), "the file has something else by now");
});

test("a page that has nothing new leaves what it has not heard of", () => {
  // When the browser quits, all pages go at once. With two windows side by side, none is hidden.
  for (const go of ["close", "vanish", "leave", "blur"]) {
    const browser = new Browser();
    const page = openPage(browser);
    page.edit("a star");
    page.pause();
    const other = openPage(browser);
    other.showTab("map");
    other.fallAsleep();
    page.edit("two stars");
    page[go]();
    other[go]();
    assert.equal(openPage(browser).core.text, "two stars");
  }
});

test("a page takes over what another one has changed", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  other.edit("two stars");
  other.leave();

  page.comeBack();
  assert.equal(page.core.text, "two stars");
  assert.deepEqual(page.toasts, ["Took over your changes from another tab"]);
});

test("a page follows another one while that is in front", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  // They are in windows side by side.
  page.blur();
  const other = openPage(browser);
  assert.equal(other.core.text, "a star");
  other.edit("two stars");
  other.blur();

  page.hear();
  assert.equal(page.core.text, "two stars");
  assert.deepEqual(page.toasts, []);
  // It tells when the user comes back to it, and only once.
  page.focus();
  page.focus();
  assert.deepEqual(page.toasts, ["Took over your changes from another tab"]);

  // The user can be faster than the last change.
  other.focus();
  page.blur();
  other.edit("three stars");
  page.focus();
  assert.equal(page.core.text, "two stars");
  other.blur();
  page.hear();
  assert.equal(page.core.text, "three stars");
  assert.equal(page.toasts.length, 2);
});

test("a page that wakes up leaves what is newer than what it hears of", () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  page.fallAsleep();
  other.edit("two stars");
  other.pause();
  other.edit("three stars");
  other.close();

  page.wakeUp();
  page.comeBack();
  assert.equal(page.core.text, "three stars");
  assert.equal(openPage(browser).core.text, "three stars");
});

test("a page follows another one that has not seen an edit that was taken back", async () => {
  for (const isSaved of [false, true]) {
    const browser = new Browser();
    const page = openPage(browser);
    page.edit("a star");
    page.leave();
    const other = openPage(browser);
    other.leave();
    page.comeBack();
    page.edit("two stars");
    page.pause();
    page.edit("a star");
    page.leave();

    other.comeBack();
    if (isSaved) await other.save();
    other.edit("three stars");
    other.leave();
    page.comeBack();
    assert.equal(page.core.text, "three stars");
    assert.ok(page.isUnsaved());
  }
});

test("an edit that was taken back does not return with outdated work", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.pause();
  const before = openPage(browser);
  before.fallAsleep();
  page.edit("two stars");
  page.pause();
  const between = openPage(browser);
  between.leave();
  page.edit("a star");
  page.pause();

  // This one has the same text as the page, but does not know that it is the newer one. Its work
  // must not make what the next one has look newer.
  await before.save();
  before.pause();
  page.hear();
  between.comeBack();
  for (const { core } of [page, between, openPage(browser)]) assert.equal(core.text, "a star");
});

test("pages that change the work at the same time go separate ways", () => {
  // It makes no difference whether the other page is still there when its change arrives.
  for (const isGone of [false, true]) {
    const browser = new Browser();
    const page = openPage(browser);
    page.edit("a star");
    page.leave();
    const other = openPage(browser);
    page.comeBack();
    // This is not stored yet when the change of the other page arrives.
    page.edit("two stars");
    other.edit("a moon");
    other.blur();
    if (isGone) assert.ok(!other.close(), "a new page would go on with it");
    page.hear();
    assert.equal(page.core.text, "two stars");
    assert.equal(openPage(browser).core.text, "a moon");

    // The next changes leave it there, too.
    page.edit("three stars");
    page.leave();
    if (!isGone) {
      other.comeBack();
      assert.equal(other.core.text, "a moon");
      other.edit("two moons");
      assert.ok(!other.close());
    }
    page.comeBack();
    page.edit("four stars");
    assert.ok(page.close(), "it is the only one that has this");
    assert.equal(openPage(browser).core.text, isGone ? "a moon" : "two moons");
    assert.equal(openPage(browser, page.session).core.text, "four stars");
  }
});

test("pages that change the work at the same moment keep both versions", async () => {
  // Neither the number of changes nor the order in which the pages are closed makes a difference.
  for (const edits of [["a star"], ["half a star", "a star"]]) {
    for (const isLastFirst of [false, true]) {
      const browser = new Browser();
      const page = openPage(browser);
      await page.open(new WritableFile("as opened"));
      page.pause();
      const other = openPage(browser);

      // It takes a moment until a page sees what another one has stored.
      page.fallAsleep();
      for (const text of edits) {
        other.edit(text);
        other.pause();
      }
      page.edit("two stars");
      page.pause();
      page.wakeUp();
      other.hear();
      page.hear();
      assert.equal(page.core.text, "two stars");
      assert.equal(other.core.text, "a star");
      assert.equal(other.core.steps, edits.length);

      // A new page goes on with one of them, so the page that has that closes without a question.
      // The other one has to ask.
      const kept = openPage(browser).core.text;
      for (const each of isLastFirst ? [page, other] : [other, page]) {
        assert.equal(each.close(), each.core.text !== kept);
      }
      assert.equal(openPage(browser).core.text, kept);
      assert.equal(openPage(browser, page.session).core.text, "two stars");
      assert.equal(openPage(browser, other.session).core.text, "a star");
    }
  }
});

test("a page puts back what it has replaced before it could see it", () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.pause();
  const other = openPage(browser);
  page.fallAsleep();
  for (const text of ["a moon", "two moons", "three moons"]) {
    other.edit(text);
    other.pause();
  }
  assert.ok(!other.close(), "a new page would go on with it");
  page.edit("two stars");
  page.pause();
  assert.equal(openPage(browser).core.text, "two stars");

  page.wakeUp();
  assert.equal(openPage(browser).core.text, "three moons");
  assert.equal(page.core.text, "two stars");
  assert.ok(page.close(), "it is the only one that has this");
});

test("a change stays when another page stores at the same moment", async () => {
  for (const isClosed of [false, true]) {
    const browser = new Browser();
    const page = openPage(browser);
    await page.open(new WritableFile("as opened"));
    page.pause();
    const other = openPage(browser);
    // This page only has to store that its save has ended.
    await page.save();
    other.edit("a star");

    page.fallAsleep();
    other.pause();
    if (isClosed) assert.ok(!other.close(), "a new page would go on with it");
    page.pause();
    page.wakeUp();
    if (!isClosed) {
      other.hear();
      assert.equal(other.core.text, "a star");
      assert.equal(other.core.steps, 1);
      assert.ok(other.isUnsaved());
      assert.deepEqual(other.toasts, []);
    }
    assert.equal(openPage(browser).core.text, "a star");
    page.hear();
    assert.equal(page.core.text, "a star");
  }
});

test("a page that is about to close does not give up its place", () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.pause();
  const other = openPage(browser);
  page.fallAsleep();
  for (const text of ["a moon", "two moons"]) {
    other.edit(text);
    other.pause();
  }
  page.edit("two stars");
  assert.ok(!page.close(), "a new page would go on with it");
  // It takes a moment until the page is gone, and it hears of the other one before that.
  page.wakeUp();
  assert.equal(openPage(browser).core.text, "two stars");
  other.hear();
  assert.ok(other.close(), "it is the only one that has this");

  // Another page can keep the browser from quitting. This one then goes on as before.
  const last = openPage(browser);
  page.fallAsleep();
  last.edit("a comet");
  assert.ok(!last.close());
  page.edit("three stars");
  page.pause();
  page.wakeUp();
  assert.equal(openPage(browser).core.text, "a comet");
});

test("a page that is about to close gives up its place if its work is in a file", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.pause();
  const other = openPage(browser);
  page.fallAsleep();
  other.edit("a moon");
  assert.ok(!other.close(), "a new page would go on with it");
  page.edit("two stars");
  await page.save();
  assert.ok(!page.close(), "it is in a file");
  page.wakeUp();
  assert.equal(openPage(browser).core.text, "a moon");
});

test("a page that is about to close leaves what it has only just taken over", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("a star"));
  page.pause();
  const other = openPage(browser);
  page.fallAsleep();
  other.edit("two stars");
  assert.ok(!other.close(), "a new page would go on with it");
  // This tells of the save, and replaces the other one's work before the page could see that.
  await page.save();
  page.pause();
  const last = openPage(browser);
  assert.equal(last.core.text, "a star");
  last.edit("a moon");
  last.pause();

  // Now it hears of all that, and puts back the work that nobody else has.
  assert.ok(!page.close(), "it is in a file");
  page.wakeUp();
  assert.equal(openPage(browser).core.text, "two stars");
  last.hear();
  assert.ok(last.close(), "it is the only one that has this");
});

test("three pages that change the work at the same moment keep what they have", () => {
  const browser = new Browser();
  const first = openPage(browser);
  first.edit("a star");
  first.pause();
  const pages = [first, openPage(browser), openPage(browser)];
  const texts = ["one moon", "two moons", "three moons"];
  for (const page of pages) page.fallAsleep();
  pages.forEach((page, i) => {
    page.edit(texts[i]);
    page.pause();
  });
  // There is only one place for the three, so nobody may go on putting work back there.
  for (const page of pages) page.wakeUp();
  for (let i = 0; i < 10; i++) for (const page of pages) page.hear();
  const { length } = browser.stored;
  for (const page of pages) page.hear();
  assert.equal(browser.stored.length, length);
  const kept = openPage(browser).core.text;
  pages.forEach((page, i) => {
    assert.equal(page.core.text, texts[i]);
    assert.equal(page.close(), texts[i] !== kept);
  });
});

test("a change goes on from an edit that another page has taken back", () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.pause();
  const other = openPage(browser);
  for (const text of ["two stars", "a star"]) {
    other.edit(text);
    other.pause();
  }
  page.edit("a moon");
  page.hear();
  assert.equal(openPage(browser).core.text, "a moon");
  other.hear();
  assert.equal(other.core.text, "a moon");
});

test("pages that come to the same text go on together", () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  page.comeBack();
  page.edit("two stars");
  other.edit("two stars");
  other.leave();
  page.hear();
  assert.equal(warningsIn(page), 0);
  page.edit("three stars");
  page.leave();
  other.comeBack();
  assert.equal(other.core.text, "three stars");
});

test("a page warns once that only the work of another one is kept", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  other.answer(true);
  await other.files.newDocument();
  other.edit("a moon");
  other.leave();
  for (let i = 0; i < 2; i++) {
    page.comeBack();
    page.leave();
  }
  assert.equal(warningsIn(page), 1);
  // It is news again for a page that the browser has thrown away.
  assert.equal(openPage(browser, new Map(page.session)).greetings.at(-1), WARNING);

  // A change makes the browser keep this one, so the other one has to warn now.
  page.comeBack();
  page.edit("two stars");
  page.leave();
  other.comeBack();
  assert.equal(warningsIn(other), 1);
  other.edit("two moons");
  other.leave();
  page.comeBack();
  assert.equal(warningsIn(page), 2);

  // Work that is in a file is safe without the browser.
  await other.save();
  page.edit("three stars");
  page.leave();
  other.comeBack();
  assert.equal(warningsIn(other), 1);
});

test("a page says that the browser does not keep its work", () => {
  const browser = new Browser();
  const page = openPage(browser);
  browser.isFull = true;
  page.edit("a star");
  page.leave();
  page.comeBack();
  assert.ok(page.close());
  assert.deepEqual(page.toasts,
    ["This browser does not keep your work. Save it before you leave."]);
});

test("a page warns when somebody sees it", async () => {
  const browser = new Browser();
  const file = new WritableFile("as opened");
  const page = openPage(browser);
  await page.open(file);
  const goOn = file.holdNextRead();
  page.edit("a star");
  const save = page.save();
  page.edit("two stars");
  page.leave();
  const other = openPage(browser);
  other.answer(true);
  await other.files.newDocument();
  other.leave();
  goOn();
  await save;
  page.pause();
  assert.equal(warningsIn(page), 0);
  page.comeBack();
  assert.equal(warningsIn(page), 1);
});

test("a page that goes its own way warns as soon as that has something unsaved", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("as opened"));
  page.pause();
  const other = openPage(browser);
  page.edit("a star");
  await page.save();
  other.edit("a moon");
  other.blur();
  page.hear();
  assert.equal(warningsIn(page), 0);
  page.edit("two stars");
  page.pause();
  assert.equal(warningsIn(page), 1);
});

test("a page keeps to its own project when another one is stored", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  for (const text of ["a star", "two stars", "three stars"]) {
    page.edit(text);
    page.pause();
  }
  const other = openPage(browser);
  page.answer(true);
  await page.files.newDocument();
  page.edit("a moon");
  page.pause();
  other.edit("four stars");
  other.pause();

  // What it has made of the project before does not count for this one.
  page.hear();
  assert.equal(page.core.text, "a moon");
  assert.ok(page.close(), "a new page would go on with the other project");
  await page.save();
  for (let i = 0; i < 5; i++) await other.save();
  other.pause();
  page.leave();
  assert.ok(!page.isUnsaved());
});

test("pages follow each other again after another project was stored", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  other.leave();
  const elsewhere = openPage(browser);
  elsewhere.answer(true);
  await elsewhere.files.newDocument();
  elsewhere.edit("a moon");
  elsewhere.leave();

  page.comeBack();
  assert.equal(page.core.text, "a star");
  page.edit("two stars");
  page.leave();
  other.comeBack();
  assert.equal(other.core.text, "two stars");
  elsewhere.comeBack();
  assert.equal(elsewhere.core.text, "a moon");
});

test("a save that ends late leaves what another page has stored since", async () => {
  for (const isAsleep of [false, true]) {
    const browser = new Browser();
    const file = new WritableFile("as opened");
    const page = openPage(browser);
    await page.open(file);
    const goOn = file.holdNextRead();
    page.edit("a star");
    const save = page.save();
    page.leave();

    const other = openPage(browser);
    if (isAsleep) page.fallAsleep();
    other.edit("two stars");
    assert.ok(!other.close(), "a new page would go on with it");
    // The end of the save is what wakes the page up, so that comes first.
    goOn();
    await save;
    assert.deepEqual(file.writes, ["a star"]);
    if (isAsleep) page.wakeUp();
    page.pause();
    assert.equal(openPage(browser).core.text, "two stars");

    page.comeBack();
    assert.equal(page.core.text, "two stars");
    assert.ok(page.isUnsaved());
  }
});

test("a page learns of a save that ends while the user is there", async () => {
  const browser = new Browser();
  const file = new WritableFile("as opened");
  const page = openPage(browser);
  await page.open(file);
  const goOn = file.holdNextRead();
  page.edit("a star");
  const save = page.save();
  page.leave();
  const other = openPage(browser);
  assert.ok(other.isUnsaved());
  goOn();
  await save;
  page.pause();
  other.hear();
  assert.ok(!other.isUnsaved());
});

test("a page learns that the file has something else than its text", async () => {
  for (const isLate of [false, true]) {
    const browser = new Browser();
    const file = new WritableFile("a star");
    const page = openPage(browser);
    await page.open(file);
    page.leave();
    const other = openPage(browser);
    other.edit("no star");
    other.pause();
    other.edit("a star");
    other.leave();
    assert.ok(!other.isUnsaved());

    // Here, the text ends as it was. In the meantime, another one goes to the file.
    page.comeBack();
    const goOn = isLate ? file.holdNextRead() : () => {};
    page.edit("two stars");
    const save = page.save();
    if (!isLate) await save;
    page.edit("a star");
    page.leave();

    other.comeBack();
    assert.ok(other.isUnsaved(), isLate ? "the file will change" : "the file has changed");
    assert.equal(other.core.steps, 2);
    goOn();
    await save;
    assert.equal(file.text, "two stars");
    other.comeBack();
    assert.ok(other.isUnsaved());
  }
});

test("a page that starts with unsaved work learns which text is saved", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("a star"));
  page.edit("two stars");
  page.leave();
  const other = openPage(browser);
  assert.ok(other.isUnsaved());
  other.leave();

  page.comeBack();
  page.edit("a star");
  page.leave();
  other.comeBack();
  assert.equal(other.core.text, "a star");
  assert.ok(!other.isUnsaved());
  other.close();
  assert.ok(!openPage(browser).isUnsaved());
});

test("a page that is closed from behind tells nothing outdated", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("a star"));
  page.leave();
  const other = openPage(browser);
  other.leave();
  page.comeBack();
  page.edit("two stars");
  await page.save();
  page.edit("a star");
  page.leave();

  // It still takes its text for saved.
  assert.ok(!other.isUnsaved());
  other.close();
  assert.ok(openPage(browser).isUnsaved());
});

test("a file that arrives late does not replace what another page has made", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("a star"));
  const late = new WritableFile("from the cloud");
  const goOn = late.holdNextRead();
  page.picked = late;
  page.files.openFile();
  page.leave();
  const other = openPage(browser);
  page.fallAsleep();
  other.edit("two stars");
  other.close();

  // The end of the read is what wakes the page up, so that comes first.
  goOn();
  await turns();
  page.wakeUp();
  await turns();
  assert.deepEqual(page.questions, []);
  page.answer(false);
  page.comeBack();
  await turns();
  assert.deepEqual(page.questions, ["Open assets.pixel8.json?"]);
  assert.equal(page.core.text, "two stars");
});

test("a page that is loaded again is where the user was", () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.pause();
  page.showTab("map");
  page.leave();
  const again = openPage(browser, page.session);
  assert.equal(again.files.front.id, "map");

  // Another page can go on with the work somewhere else.
  const other = openPage(browser);
  other.showTab("sfx");
  other.edit("two stars");
  other.leave();
  const last = openPage(browser, again.session);
  assert.equal(last.core.text, "two stars");
  assert.equal(last.files.front.id, "map");
  assert.deepEqual(last.greetings, ["Your unsaved work is back"]);
});

test("a page that the browser has thrown away has what it took over", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  other.edit("two stars");
  other.leave();
  assert.equal(openPage(browser, new Map(page.session)).core.text, "two stars");
  other.comeBack();
  await other.save();
  other.pause();
  page.hear();
  // Another project takes the place of this one in what the pages share.
  other.answer(true);
  await other.files.newDocument();
  other.pause();

  assert.equal(openPage(browser).core.text, "");
  const again = openPage(browser, page.session);
  assert.equal(again.core.text, "two stars");
  assert.ok(!again.isUnsaved());
});

test("a page that is loaded again learns of a save from the other pages", async () => {
  const browser = new Browser();
  const file = new WritableFile("a star");
  const page = openPage(browser);
  await page.open(file);
  page.pause();
  const other = openPage(browser);
  page.edit("two stars");
  other.edit("a moon");
  page.blur();
  other.hear();
  other.edit("a star");
  other.leave();
  await page.save();
  assert.ok(!page.close(), "it is in the file");

  // The browser has thrown the other one away before that, so it still took its text for saved.
  const again = openPage(browser, other.session);
  assert.equal(again.core.text, "a star");
  assert.ok(again.isUnsaved(), "the file has something else");
  assert.deepEqual(again.greetings, ["Your unsaved work is back", WARNING]);
  again.answer(false);
  await again.files.newDocument();
  assert.deepEqual(again.questions, ["Start a new project?"]);
  assert.equal(again.core.text, "a star");
});

test("a page that is loaded again knows more of a save than the other pages", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.open(new WritableFile("a star"));
  page.edit("two stars");
  page.pause();
  const other = openPage(browser);
  other.fallAsleep();
  await page.save();
  page.leave();
  // This one has not heard of the save, and will not while it sleeps.
  other.edit("three stars");
  other.pause();

  const again = openPage(browser, page.session);
  assert.equal(again.core.text, "three stars");
  assert.ok(again.isUnsaved());
  again.edit("two stars");
  assert.ok(!again.isUnsaved(), "the file has this");
  again.edit("a star");
  assert.ok(again.isUnsaved(), "the file had this before");
  // It passes that on.
  again.leave();
  assert.ok(openPage(browser).isUnsaved());
});

test("a page that is loaded again goes on with the others if they have its text", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  page.leave();
  const other = openPage(browser);
  other.fallAsleep();
  page.comeBack();
  page.edit("two stars");
  page.pause();
  page.edit("a star");
  page.leave();
  // This one has not heard of that, and gets back to the same text on a way of its own.
  other.edit("no star");
  other.pause();
  other.edit("a star");
  other.pause();

  const again = openPage(browser, page.session);
  assert.deepEqual(again.greetings, ["Your unsaved work is back"]);
  again.edit("three stars");
  again.leave();
  other.wakeUp();
  assert.equal(other.core.text, "three stars");
});

test("the keyboard pastes what the clipboard has", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  // The browser keeps the copy away from the system's clipboard.
  browser.clipboard.isWritable = false;
  await page.press("Copy");
  page.pasteByKey("from the console");
  assert.deepEqual(page.core.pasted, ["from the console"]);

  // An image has no text.
  page.pasteByKey("");
  assert.deepEqual(page.core.pasted, ["from the console"]);
  assert.match(page.toasts.at(-1), /nothing to paste/);
});

test("the Paste button pastes the page's own copy if that is all there is", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  page.edit("a star");
  browser.clipboard.isWritable = false;
  browser.clipboard.text = "older";
  await page.press("Copy");
  await page.press("Paste");
  assert.deepEqual(page.core.pasted, ["copy of a star"]);

  // This copy gets there, but the page may not read it.
  page.edit("two stars");
  browser.clipboard.isWritable = true;
  browser.clipboard.isReadable = false;
  await page.press("Copy");
  await page.press("Paste");
  assert.equal(page.core.pasted.at(-1), "copy of two stars");
});

test("the Paste button pastes what the clipboard has if the page can tell", async () => {
  const browser = new Browser();
  const page = openPage(browser);
  await page.press("Copy");
  browser.clipboard.text = "from the console";
  await page.press("Paste");
  assert.deepEqual(page.core.pasted, ["from the console"]);

  // An image has no text.
  browser.clipboard.text = "";
  await page.press("Paste");
  assert.deepEqual(page.core.pasted, ["from the console"]);
  assert.match(page.toasts.at(-1), /nothing to paste/);
});

// What a page says when a new page would not go on with its unsaved work.
const WARNING =
  "A new tab will not have these changes. Save them to a file before you close this one.";

function warningsIn(page) {
  return page.toasts.filter((text) => text === WARNING).length;
}

// ---- The stand-ins ----

// What the pages of a browser share. `stored` has all that they have put into their storage.
class Browser {
  stored = [];
  isFull = false;
  clipboard = { text: "", isReadable: true, isWritable: true };
}

// A file on the disk that a page can write to. `writes` has all that was written to it.
class WritableFile {
  name = "assets.pixel8.json";
  isWritable = true;
  writes = [];
  held = null;

  constructor(text) {
    this.text = text;
  }

  // Pauses the next read until the returned function is called.
  holdNextRead() {
    let goOn;
    this.held = new Promise((resolve) => {
      goOn = resolve;
    });
    return goOn;
  }

  async getFile() {
    const { held } = this;
    this.held = null;
    await held;
    const bytes = new TextEncoder().encode(this.text);
    return { name: this.name, size: bytes.length, arrayBuffer: async () => bytes.buffer };
  }

  async createWritable() {
    if (!this.isWritable) throw new Error("not allowed");
    let text = "";
    return {
      write: async (bytes) => {
        text += new TextDecoder().decode(bytes);
      },
      close: async () => {
        this.text = text;
        this.writes.push(text);
      },
    };
  }
}

// Opens the editor in a page of its own, or again in one that had this session.
function openPage(browser = new Browser(), session = new Map()) {
  const core = { text: "", steps: 0, revision: 0, input: "", output: "", pasted: [] };
  const answers = [];
  const listeners = {};
  const addEventListener = (type, listener, { once = false } = {}) => {
    (listeners[type] ??= []).push({ listener, once });
  };
  const dispatch = (type, event = {}) => {
    const all = listeners[type];
    listeners[type] = all.filter(({ once }) => !once);
    for (const { listener } of all) listener(event);
  };
  const page = { core, session, toasts: [], questions: [], downloads: [] };
  const timers = new Map();
  let hasFocus = true;
  let showsUnsaved = false;
  // How much of what the pages have stored this one has heard of, and how much of it is there when
  // it looks.
  let heard = browser.stored.length;
  let seen = Infinity;
  const change = (text) => {
    core.text = text;
    core.revision++;
  };
  const readState = () => ({
    revision: core.revision, block: { col: 1, row: 0, size: 1 }, sfx: { slot: 0 },
    music: { pattern: 0 },
  });
  const { clipboard } = browser;

  const scope = {
    // The browser.
    TextEncoder, TextDecoder,
    URL: { createObjectURL: (blob) => blob, revokeObjectURL() {} },
    Blob: class {
      constructor([bytes]) {
        this.text = new TextDecoder().decode(bytes);
      }
    },
    document: {
      hidden: false, hasFocus: () => hasFocus, addEventListener,
      body: { append() {} }, execCommand: () => false,
    },
    navigator: {
      clipboard: {
        async writeText(text) {
          if (!clipboard.isWritable) throw new Error("not allowed");
          clipboard.text = text;
        },
        async readText() {
          if (!clipboard.isReadable) throw new Error("not allowed");
          return clipboard.text;
        },
      },
    },
    localStorage: {
      getItem: (key) => browser.stored.findLast(
        (item, i) => item.key === key && (i < seen || item.page === page))?.newValue ?? null,
      setItem(key, newValue) {
        if (browser.isFull) throw new Error("no room");
        browser.stored.push({ key, newValue, page });
      },
    },
    sessionStorage: {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, text) => session.set(key, text),
      removeItem: (key) => session.delete(key),
    },
    showOpenFilePicker: async () => [page.picked],
    addEventListener,
    // No time passes, except in `pause`.
    setTimeout(action) {
      const timer = Symbol("timer");
      timers.set(timer, action);
      return timer;
    },
    clearTimeout: (timer) => timers.delete(timer),

    // The core.
    coreStopped: false,
    wasm: {
      pixel8_edit_load() {
        change(core.input);
        core.steps = 0;
        return 1;
      },
      pixel8_edit_new_document() {
        change("");
        core.steps = 0;
      },
      pixel8_edit_copy() {
        core.output = `copy of ${core.text}`;
        return 1;
      },
      pixel8_edit_paste() {
        core.pasted.push(core.input);
        core.output = "Pasted";
        return 1;
      },
      pixel8_edit_select() {},
      pixel8_edit_sfx_select() {},
      pixel8_edit_music_select() {},
    },
    putBytes: (bytes) => scope.putText(new TextDecoder().decode(bytes)),
    putText(text) {
      core.input = text;
      return true;
    },
    outText: () => core.output,
    readState,
    documentBytes: () => new TextEncoder().encode(core.text),

    // The rest of the page.
    state: null,
    front: { id: "sprites", clip: { number: 0, copies: () => "sprite 1" }, hide() {} },
    refresh() {
      scope.state = readState();
      scope.keepSoon();
      scope.showProject();
    },
    showProject() {
      showsUnsaved = scope.isUnsaved();
    },
    showTab(id) {
      scope.front.id = id ?? "sprites";
      scope.refresh();
    },
    toast: (text) => page.toasts.push(text),
    async ask({ title }) {
      page.questions.push(title);
      assert.ok(answers.length, `nobody expects to be asked "${title}"`);
      return answers.shift();
    },
    dialogIsOpen: () => false,
    iconButton: (icon, label, hint, action) => ({ label, action }),
    el: (tag, attributes) => ({
      select() {},
      remove() {},
      click() {
        if (tag === "a") page.downloads.push(attributes.href.text);
      },
    }),
  };
  scope.window = { parent: null };
  scope.window.parent = scope.window;
  vm.createContext(scope);
  const file = path.join(__dirname, "../web/files.js");
  vm.runInContext(fs.readFileSync(file, "utf8"), scope, { filename: file });
  scope.restore();
  page.greetings = page.toasts.splice(0);
  const hide = (hidden) => {
    scope.document.hidden = hidden;
    dispatch("visibilitychange");
  };

  return Object.assign(page, {
    files: scope,
    async open(file) {
      page.picked = file;
      await scope.openFile();
      await turns();
      assert.equal(core.text, file.text);
    },
    edit(text) {
      change(text);
      core.steps++;
      scope.refresh();
    },
    save: () => scope.saveFile(),
    // Whether the header says so.
    isUnsaved: () => showsUnsaved,
    // Answers the next question.
    answer: (value) => answers.push(value),
    showTab: (id) => scope.showTab(id),
    // The user does nothing for a while.
    pause() {
      const due = [...timers.values()];
      timers.clear();
      for (const action of due) action();
    },
    // The user goes to another tab and comes back.
    leave() {
      hasFocus = false;
      hide(true);
    },
    comeBack() {
      hasFocus = true;
      hide(false);
    },
    // The same with a window next to this one.
    blur() {
      hasFocus = false;
      dispatch("blur");
    },
    focus() {
      hasFocus = true;
      dispatch("focus");
    },
    // What the other pages have stored arrives.
    hear() {
      while (heard < browser.stored.length) {
        const item = browser.stored[heard++];
        seen = Math.max(seen, heard);
        if (item.page !== page) dispatch("storage", item);
      }
    },
    // The browser puts the page to sleep. What others store after that arrives when it wakes up.
    fallAsleep() {
      seen = browser.stored.length;
    },
    wakeUp() {
      page.hear();
      seen = Infinity;
    },
    // The page is closed. Returns whether the browser asks the user first.
    close() {
      let asks = false;
      const preventDefault = () => {
        asks = true;
      };
      dispatch("beforeunload", { preventDefault });
      return asks;
    },
    // The page goes away, and the browser does not ask.
    vanish: () => dispatch("pagehide"),
    press: (label) => scope.clipboardButtons().find((button) => button.label === label).action(),
    pasteByKey(text) {
      dispatch("paste", {
        timeStamp: 1000, preventDefault() {}, clipboardData: { getData: () => text },
      });
    },
  });
}

// Lets everything go as far as it can. Nothing in the stand-ins takes time, so one turn of the
// event loop is enough for that.
function turns() {
  return new Promise(setImmediate);
}
