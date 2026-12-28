# Web export

```text
pixel8 export-web <project-dir|cart.png> <out.html>   # headless
pixel8 export-web <in> <out.html> --no-controls       # ... without controls
> export mygame.html                                 # from the console
> export mygame.html -noctrl                         # ... without controls
```

Either produces **one self-contained HTML file**. No server, no asset
folder, no build step for the player of the page — send the file,
double-click it, play. Opening it shows the cartridge art; clicking
boots the cart (the click also satisfies the browser's autoplay rule,
so audio just works).

## How it works

The page embeds two base64 payloads:

- **the cart PNG** — the exact same cartridge `export` produces (also
  used as the boot screen image), and
- **the browser player** — the `pixel8-web` crate: `pixel8-runtime`
  (rasterizer, font, palette, wasmi sandbox, synthesizer, cart codec)
  compiled to `wasm32-unknown-unknown` behind a tiny C-like export
  surface (`pixel8_web_load`, `pixel8_web_tick`, `pixel8_web_fb_ptr`, …).

The page's JavaScript is deliberately as thin as the desktop's wgpu
layer: decode base64, instantiate the player (it imports nothing),
hand it the cart bytes, then per frame blit the RGBA framebuffer to a
128x128 canvas (CSS-scaled with `image-rendering: pixelated`), map
key events to the six buttons, and feed synth samples to WebAudio via
a short scheduled-buffer queue.

Yes, the cart's wasm runs in wasmi *inside* the player's wasm. The
double interpretation costs far less than a 128x128/60 fps cart can
spend, and it buys bit-identical behavior with the desktop console —
same rasterizer, same font, same synth, same error screens.

## Presentation

Black page, cartridge art, "click to play", pixel-perfect integer-ish
scaling, title underneath. Runtime errors show the same friendly
Pixel8 error screen as the desktop console, drawn by the player
itself. Keys match the desktop: arrows + `Z`/`X` (also `C`/`V`,
`N`/`M`).

While a cart runs, small `pause` / `stop` controls sit under the
canvas. `Esc` (or `pause`) freezes the game and suspends audio,
resumable in place; `stop` returns to the click-to-play screen, and
the next boot starts the cart fresh. Hiding the tab pauses
automatically, so a backgrounded page never keeps playing music.

On touch devices (detected via `pointer: coarse`) the page shows
on-screen controls under the canvas, PICO-8-web style: a d-pad on the
left and round `O`/`X` buttons on the right. The d-pad is one touch
zone with 8-way sectors, so diagonals and sliding between directions
work, and multi-touch lets you hold a direction while tapping a
button.

Not every cart is a game, though: an animation, a demo or a
visualization reads no input, and a d-pad it ignores is furniture that
also costs the screen the room it takes. `--no-controls` (`-noctrl`
from the console prompt) leaves them out — no touch pad, no
`arrows + z/x` hint, and the canvas takes the width the pad would have
had. The page keeps everything that isn't the cart's input: `pause`,
`stop`, `Esc`, and the keys themselves, which still reach a cart that
turns out to want them.

## Limitations

- **Play only.** No console, no editors, no `Esc` to the prompt. Web
  pages are players, not consoles.
- **File size.** The embedded player weighs ~1.7 MB (wasmi and the
  runtime), so every export is ~2.4 MB regardless of cart size.
- **Audio latency.** The scheduled-buffer queue adds ~100 ms; fine for
  jingles and blips, noticeable for rhythm games.
- **Source is not included.** Web exports embed a playable cart only;
  ship the `.png` cart alongside if you want people to `import` it.
- **Exporting needs the Pixel8 source tree** (the player is compiled
  on first export; afterwards it's cached). Installed binaries can
  point elsewhere with `PIXEL8_WEB=/path/to/pixel8-web`.
- **No state saving.**

## License

You choose the license of a web export, as you do for the cart in it.
The page and the player are a part of Pixel8, which is under the GPL,
but an [exception](../GPL-EXCEPTION.md) lets you publish the web
export as a whole under terms of your choice. The player itself stays
under the GPL, and the exception has two conditions for it:

- The page must let people run only carts that you publish together
  with it.
- If you use a changed version of the player, the source code of that
  version must be public under the GPL.

A page that an unmodified Pixel8 exports meets both conditions as it
is. You can also change its HTML, CSS and JavaScript, as long as it
still meets the first one. For example, a page on which people can
open their own cart files does not.

Pixel8 0.2.1 and older versions do not have this exception, and their
SDK is under the GPL, too. So use newer versions, both to build the
cart and to export the page. The export fails if `PIXEL8_WEB` points
to the source tree of such an old version. If you export a PNG
cartridge, the page contains the SDK that the cartridge was built
with. To get a newer one, update the SDK in the project and export the
project instead.

### License texts

A web export also contains the SDK, which is under the MIT license,
the Rust standard library, and other libraries, such as wasmi. Their
licenses allow all of this, but most of them ask you to pass on their
text. Pixel8 does this for you: a comment at the end of the HTML lists
the SDK and the libraries in the player, with their license texts. If
you change the page, keep this comment.

For the Rust standard library, the comment has the license texts for
the parts that the player uses. The notices for the whole library are
in `share/doc/rust/COPYRIGHT-library.html`, in the directory that
`rustc --print sysroot` prints.

The comment does not cover the other libraries that your cart uses.
If their licenses ask you to pass on a text, put it into the HTML,
too, or into a file that you publish with the page. This command lists
the libraries in your cart, with their licenses and the repositories
that contain the texts. Run it in the directory of your project:

```sh
cargo tree -e normal,no-proc-macro --prefix none \
    --target wasm32-unknown-unknown -f '{p} | {l} | {r}'
```
