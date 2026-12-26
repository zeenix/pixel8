# The web editor

Draw sprites and maps, and make sounds and music, for a Pixel8 project on a phone or a tablet:

**<https://zeenix.github.io/pixel8/editor/>**

It is a web page made for fingers. There is nothing to install and no account, and your work stays
on your device. With a mouse and a keyboard it works on a computer, too.

The web editor edits the four kinds of assets in a project's `assets.pixel8.json`. It has the
essentials for that and leaves the rest, the code and running the game to the console.

## From your device to your project

An `assets.pixel8.json` holds all the assets of a project, so that one file is all there is to move
between the two:

- **Save** (in the header) gives you the file. Put it into the folder of your project, in place of
  the one that is there. The name has to stay `assets.pixel8.json`: a phone may call the second one
  that it downloads `assets.pixel8 (1).json`. If the project is already open, the console
  automatically reloads the assets and restarts any running game. If you have unsaved edits in the
  console, it tells you instead: type `reload` to take the file, or `save` to keep the edits.
- **Open** (in the menu) reads the file of a project, so that you can go on with it. A browser that
  lets a page write to the files it has opened, such as Chrome, then saves to the same file. It asks
  first if something else has changed that in the meantime. A file in a folder that your devices
  share is the shortest way back and forth.
- **Share** (in the menu) hands the file to another app, such as a mail or a chat, on browsers that
  can. Chrome shares it as `assets.pixel8.json.txt`, because it does not share JSON files. Take the
  `.txt` off again for your project.

**Open** also takes the assets out of a Pixel8 cart (`.png`) and out of a PICO-8 cart (`.p8` or
`.p8.png`). The cart itself stays as it is.

To move a sprite or a sound instead of the whole file, copy it. **Copy** puts it on the clipboard as
text. Send that text to your computer in any way you like, copy it there, and paste it in the
console's editor with `Ctrl+V`. It works the other way around, too. See
[CLIPBOARD_FORMAT.md](CLIPBOARD_FORMAT.md).

## Touch

One finger draws, or does whatever the selected tool does. Two fingers move and zoom the map, and
sprites that are larger than 8x8. What the first finger has drawn on the way is taken back.

All four tabs share one undo history of 100 steps. Undo and redo go to the tab where the change is,
so you see what they do.

## The tabs

### Sprites

Tap a sprite on the sheet at the bottom to draw it. The canvas shows as many pixels as the size
above the sheet says: **8x8** is one sprite, and **16x16** and **32x32** are blocks of 2x2 and 4x4
sprites, to draw a larger picture in one piece. If you have zoomed in, tap the size or the sprite to
see all of it again.

- **Draw** draws in the color that is selected, and **Fill** fills an area with it.
- **Erase** draws in black, which is transparent in a game unless its code says otherwise.
- **Copy** and **Paste** work on the selected sprites, with their flags.
- **Flags** opens the eight flags of the selected sprites. What they mean is up to the game, such as
  that a tile is solid. Small marks on the button show which ones are set.

### Map

The sprites that are selected on the sheet are the brush. Sprite 0 is the empty tile and shows
nothing, whatever you draw in it. The strong lines of the grid are 16 tiles apart, which is one
screen of the console.

- **Draw** places the brush, and **Erase** empties as many tiles.
- **Fill** fills the area of equal tiles around the one that you tap.
- **Move** moves the map with one finger, which two fingers do with every tool.

### SFX

The graph shows the 32 steps of a sound: the pitches, and the volumes in the strip below them. A red
line marks the end of a shorter sound. To make it longer, add a note behind the line.

- **Draw** draws pitches with the selected waveform, one of the eight below the tools. In the strip,
  it draws volumes.
- **Erase** empties the steps that your finger crosses. Empty all of them to start over.
- **Notes** brings a piano. Tap a step of the graph, then enter notes from there on. In a step that
  has a note already, a key changes only its pitch, and a waveform only what plays it.
- **Copy** and **Paste** work on the whole sound.

The button with the number shows all 64 sounds and goes to the one that you tap. **Play** starts and
stops the sound. **Speed** is how long each step takes, so a higher number is slower.

### Music

The grid has the 64 patterns. Tap one, then one of its four channels below to choose the SFX that
the channel plays, or **Off**. **Play** plays the music from the selected pattern on.

**Loop start**, **Loop back** and **Stop at end** say where the music goes on after a pattern: a
pattern with **Loop back** leads back to the last one with **Loop start**.

## Mouse and keyboard

The wheel zooms and the middle button moves the view. `Ctrl+Z`, `Ctrl+Y`, `Ctrl+S`, `Ctrl+C` and
`Ctrl+V` undo, redo, save, copy and paste. `Space` plays a sound or the music.

## What the browser keeps

The browser keeps your work, so you can close the page and go on later. This is a safety net and not
a place to store your work: a browser can delete what a page has kept, for example if you have not
been there for some time. Save your work to a file.

It keeps one project for the next time you open the page, the one that you have opened or changed
last. A new tab goes on with that one, too. From then on, the tabs with that project take over each
other's changes. A tab that takes over a change loses its undo history. If two tabs change the
project before they see each other's change, each one goes on with its own version.

A tab in which you open a file or start a new project has a project of its own. It does not share
changes with the other tabs, even if they have opened the same file. If tabs have different projects
or versions, the browser keeps only one of them. A tab with other unsaved work warns you. Save the
work in each tab before you close it.

## Building it

```text
./scripts/build-web-editor.sh <out-dir>
```

writes one self-contained `index.html`. It needs no server of its own: put it on any web host, or
open it as a local file. The site that is built from the `main` branch has it at `/editor/`.

`cargo test -p pixel8-web-editor` tests the editing itself. How the page saves files, uses the
clipboard and shares its work with other tabs of the browser has tests that run on Node.js:

```text
node --test pixel8-web-editor/tests/*.js
```

## Limitations

- Effects, filters, loops and drawn waveforms of a sound, and sounds as instruments, are in the SFX
  editor of the console. The web editor plays them and shows the loop. When you change such a sound
  here, it keeps them. Only an erased step loses its effect.
- A sound starts over with nothing but its speed when you erase its last audible note. One that has
  only muted notes, which the graph does not show, starts over when you erase the last of them.
  Erasing a step that is blank already changes nothing. A sound with a drawn waveform never starts
  over: it keeps the waveform and its settings, because other sounds can use it as their instrument.
- The title and the author of a cart are set in the console, with `title` and `author`. The label,
  the picture on a cart, is made there, too: press `F6` while the game runs. The web editor keeps
  all of them as they are in the file.
- There is no way to merge two files. Opening one replaces what is in the editor.
- Only some browsers can save to the file that you have opened, and they forget it when the page is
  closed or loaded again. In all other cases, **Save** downloads a new file.
