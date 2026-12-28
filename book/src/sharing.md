# Sharing your cart

A finished Pixel8 game ships as one of two artifacts, both produced by
`export`: a **PNG cartridge** or a **single-file web page**.

## PNG cartridges

```text
> export mygame.png
```

or headless: `pixel8 export mygame/ mygame.png`. The output is a real PNG —
cartridge art, label, title — that any image viewer shows and any Pixel8
console plays:

```text
pixel8 mygame.png            # boot with the cart loaded, then `run`
pixel8 run mygame.png        # boot and run immediately
```

Before exporting, give the cartridge its face:

- **Label**: press `F6` while the game runs to capture the current screen as
  the cartridge label.
- **Metadata**: at the prompt, `title Space Miner 8` and `author you` (shown
  by `info` and on the cartridge).

By default the compressed Rust **source is embedded** in the cart, so anyone
can turn your cartridge back into an editable project — the console's
`import mygame.png mydir`, or `pixel8 extract mygame.png mydir` headless.
This is how fantasy-console culture spreads: play a cart, crack it open, see
how it's made. Export with `-nosrc` (`--no-source` headless) if you'd
rather not.

It's good hygiene to check a cart before sharing:

```text
pixel8 verify mygame.png     # load it and run 60 frames headless
```

## Web export

```text
> export mygame.html
```

or `pixel8 export-web mygame/ mygame.html` (it also accepts a `.png` cart as
input). This produces **one self-contained HTML file**: the cart plus the
whole console runtime compiled to WebAssembly, embedded. No server, no asset
folder — send the file, double-click it, play. Opening it shows the
cartridge art; clicking boots the cart (the click also satisfies the
browser's autoplay rule, so audio just works). While the cart runs,
`pause` and `stop` controls sit under the canvas — `Esc` pauses too,
a hidden tab pauses automatically, and `stop` returns to the
click-to-play screen. On touch screens the page grows an on-screen
d-pad and `O`/`X` buttons — unless you pass `-noctrl` (`--no-controls`
headless), which suits a cart that reads no input: no touch pad, no key
hint, and the screen keeps the room they would have taken.

The playable carts embedded throughout this book are exactly these files —
each frame is one `export-web` output. Anything that hosts static files can
host one: itch.io, GitHub Pages, your blog.

Two things to know: every export weighs ~1.7 MB regardless of cart size (the
embedded runtime dominates), and a web export is a *player*, not a console —
no editors, no prompt, and no source embedded (ship the `.png` alongside if
you want people to crack it open). Details in
[docs/WEB_EXPORT.md](https://github.com/zeenix/pixel8/blob/main/docs/WEB_EXPORT.md).

## The standalone player

`pixel8-player` plays carts with no editors attached — a console-style cart
picker over a folder of `.png` files:

```sh
cargo install pixel8-player
pixel8-player ~/carts
```

Its second life is on **retro handhelds** (PowKiddy RGB10S, Anbernic
RG351/353 and friends on ArkOS/ROCKNIX): a static-musl build runs on the bare
display with evdev input and ALSA sound — copy it into the ports folder, drop
carts next to it, play. The recipe is in
[docs/HANDHELD.md](https://github.com/zeenix/pixel8/blob/main/docs/HANDHELD.md).

## Which one, when

| you want                              | ship                        |
| ------------------------------------- | --------------------------- |
| players who have (or will get) Pixel8 | the `.png` cart             |
| anyone with a browser, zero friction  | the `.html` export          |
| a handheld in someone's pocket        | the `.png` cart + the player |
| people to learn from your code        | the `.png` cart with source (the default) |

## Licensing your cart

Your cart is yours. You hold the copyright to it, and you choose its license.
The same goes for the files that Pixel8 generates from your work, such as the
assets, the compiled code and the PNG cartridge.

Some generated files also contain code and art of Pixel8 itself, such as the
starter code of a new project, the frame of the PNG cartridge, and the page and
the player of a web export. You do not hold the copyright to these parts, but
an [exception](https://github.com/zeenix/pixel8/blob/main/GPL-EXCEPTION.md) to
Pixel8's license lets you publish the files under a license of your choice.

The player itself stays under the GPL, and the exception has two conditions for
it. The page must let people run only carts that you publish together with it.
If you use a changed version of the player, the source code of that version
must be public under the GPL. A page that an unmodified Pixel8 exports meets
both as it is.

The SDK, which becomes part of your cart, is under the
[MIT license](https://github.com/zeenix/pixel8/blob/main/pixel8/LICENSE), like
the [example carts](examples.md) and the code samples in this book. It allows
any license for your cart. The rest of Pixel8 is under the
[GPL](https://github.com/zeenix/pixel8/blob/main/LICENSE), which does not
extend to the carts that you build and run with it.

What you take from other people's carts stays under the licenses of those
carts, whether you import it or copy the code.

### Check the SDK in your cart

All of this needs a newer Pixel8 than the 0.2.1 release. That one and the older
ones are entirely under the GPL, and a cart contains the SDK that it was built
with. To list the libraries in your cart with their licenses, run this in the
directory of your project:

```sh
cargo tree -e normal,no-proc-macro --prefix none \
    --target wasm32-unknown-unknown -f '{p} | {l} | {r}'
```

If the line for `pixel8` does not say `MIT`, run `cargo update pixel8`. If that
does not help, raise the version of `pixel8` in your `Cargo.toml`. Then build
and export the cart again, with a newer console, too. An old PNG cartridge
keeps its old SDK, even if you turn it into a web export.

### Pass on the license texts

The MIT license asks you to pass on its text. In a web export, Pixel8 does this
for you: a comment at the end of the HTML has the license texts of the SDK and
of the libraries in the player. With a PNG cartridge, put the
[license of the SDK](https://github.com/zeenix/pixel8/blob/main/pixel8/LICENSE)
into a text file next to it.

If the command above lists other libraries, look at their licenses, too. Where
a license asks you to pass on its text, put the text next to the PNG cartridge
or into the HTML of the web export. The texts are in the repositories of the
libraries, which are in the last column.
