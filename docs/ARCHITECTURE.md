# Pixel8 architecture

```text
            +------------------------------------------------------+
            |                  pixel8-console                        |
            |  winit window . wgpu blit . shell . prompt . editors  |
            +-----------+------------------------------+-----------+
                        |                              |
            draws into  v                              v  runs carts
            +------------------------------------------------------+
            |                  pixel8-runtime                        |
            |  Framebuffer (128x128 indexed) . font . palette       |
            |  GameVm (wasmi + ABI) . InputState . Synth (4ch)      |
            |  Assets . Project . PNG cart codec                    |
            +-----------+------------------------------------------+
                        ^
              ABI calls |  (module "pixel8", ~50 C-like imports)
            +-----------+------------------------------------------+
            |  game cart: wasm32-unknown-unknown cdylib             |
            |  built from user Rust code against the pixel8 SDK      |
            +------------------------------------------------------+
```

## One screen, one rasterizer

Everything visible — running carts, the boot console, every editor —
is software-rendered into a single 128x128 buffer of palette indices
(`pixel8_runtime::fb::Framebuffer`). The GPU's only job
(`pixel8-console/src/gpu.rs`) is to upload that as a texture and blit it
at the largest
integer scale that fits the window, letterboxed, nearest-filtered.
That is what makes the UI incapable of looking native: there is no
other way to put pixels on screen.

This also makes the whole console testable headless: tests and the
`verify`/`snap` subcommands drive the same framebuffer with no window.

The web editor is the one exception. It is not a part of the console but
a web page made for fingers, with controls of its own (see below).

## The SDK (`pixel8`)

Carts depend on one crate, and in its default build it is deliberately
dependency-free. Of the off-by-default effect families only `plume-effects`
pulls a dependency in — `heapless`, for its fixed-capacity particle buffers;
`physics` is plain arithmetic over the SDK's own types and adds nothing.
`ffi.rs` declares the raw ABI imports
(stubbed on non-wasm targets so carts also type-check natively);
`lib.rs` wraps them in `Context` (update-time: input, map, audio,
logging) and `Graphics` (draw-time), both zero-sized. The `game!`
macro exports `pixel8_init/update/draw` and installs a panic hook that
forwards panic messages to the host before the trap, which is how a
cart panic becomes a readable error screen. The game itself lives in a
`static` the macro declares. In the preset `game!` forms it is initialized
by the constant the cart hands over — the opening state placed by
instantiation rather than built on the stack — while the `defer` and
`Default` forms build it inside `pixel8_init`. Either way `pixel8_init`
then runs the cart's `Game::boot`, where whatever needed a `Context` to
be settled is settled.

## The VM (`pixel8-runtime/src/vm.rs`)

`GameVm::load` compiles the module with wasmi, links exactly the
`"pixel8"` import set, and runs `pixel8_init`. The host state owns the
cart's framebuffer, input state, and a *copy* of the sprite/map assets
(so runtime `mset` writes are RAM-only, like a real cartridge). Fuel
metering is on: every `update`/`draw` call gets a fixed budget, and
exhaustion is reported as "ran too long (infinite loop?)" instead of a
freeze. Unknown imports fail instantiation — the sandbox is allowlist-
only.

The host state also owns the cart's persistent key-value store
(`pixel8-runtime/src/storage.rs`), handed to `GameVm::load` by the
frontend: the desktop console and player back it with a JSON file in the
user's cache directory keyed by cart name (saved when the VM drops), the
web player and headless `verify` keep it in memory.

## The shell (`pixel8-console/src/shell.rs`)

A mode machine: `Console`, `Run`, and the five editors. The console
owns the loaded state, which is either a *project* (directory: code +
assets, full build/run/export workflow) or a *cart* (PNG loaded
directly: runs as-is). `run` saves the project, spawns
`cargo build --release --target wasm32-unknown-unknown` on a thread,
streams trimmed errors to the console on failure, and boots the VM on
success. While running, the wasm file's mtime is polled once a second;
external rebuilds hot-reload the cart. The tick lives in `main.rs`
(`ControlFlow::WaitUntil` + an accumulator); it runs at 30 fps for the
console and editors, or the cart's rate (60 by default) while a game runs.

## Assets (`pixel8-runtime/src/assets.rs`)

One set of serde data models shared by the editors (which mutate
them), the VM (which draws/plays from them) and the cart codec (which
embeds them). Fixed sizes everywhere — 256 sprites, 128x64 map, 64
SFX, 64 patterns — because the constraints are the product. On disk
inside a project they are one JSON, version-headered
`assets.pixel8.json` file; inside a cart they ride in the `pxRt` chunk
(see CART_FORMAT.md).

## Audio (`pixel8-runtime/src/audio.rs`)

A pure 4-channel synthesizer (8 classic waveforms, per-step effects,
an SFX-chaining music sequencer) that renders one sample at a time,
plus a thin cpal output layer behind the `audio` feature. The synth is
fully testable without a device; on headless machines the console runs
silent but otherwise identical. The VM and the editors talk to it
through a shared `AudioHandle`.

## The pipeline, end to end

```text
new      ->  Cargo crate (cdylib) + template + empty assets.pixel8.json
edit     ->  code editor writes src/lib.rs; asset editors write assets.pixel8.json
run      ->  cargo build --target wasm32-unknown-unknown
         ->  GameVm::load(wasm, assets)  ->  update/draw (60 fps, or the cart's rate)
export   ->  Cart { wasm, assets, source? }  ->  json -> deflate
         ->  pxRt chunk inside the label PNG
load     ->  validate + decode  ->  run, or extract back to a project
```

Every stage of that pipeline also exists as a headless subcommand
(`new`, `build`, `export`, `extract`, `export-web`, `verify`), which is
how CI keeps the examples runnable.

## The web player (`pixel8-web`)

Stage 10 reuses everything above: the runtime crate itself is compiled
to `wasm32-unknown-unknown` (wasmi runs fine inside wasm) and wrapped
in a C-like export surface mirroring the desktop frontend's needs —
load cart, tick, framebuffer pointer, audio samples, buttons. The
exported HTML page embeds that player and the cart PNG as base64 and
adds ~100 lines of JavaScript: canvas blit, key mapping, WebAudio
buffer queue. One runtime, two frontends. See WEB_EXPORT.md.

## The web editor (`pixel8-web-editor`)

The console's editors are drawn on the 128x128 screen for a mouse and a
keyboard. On a phone their buttons would be a few millimeters wide, and
there is nothing to hover or right-click with. So the web editor is not
the console in a browser but a frontend of its own over the same runtime,
in two layers:

- **The core** (`src/`) is Rust compiled to `wasm32-unknown-unknown`
  behind a C-like export surface, like the web player. It holds the
  document and all the logic that is easy to get wrong: strokes, fills,
  undo, reading and writing files, the clipboard, the synth.
  All of it is tested on the host with `cargo test`.
- **The page** (`web/`) is hand-written HTML, CSS and JavaScript with no
  dependencies. It lays out the controls, turns touches into calls to the
  core, and copies the pictures that the core renders to canvases. The
  document lives in the core, whose state the page reads after each change.
  What the page itself has to get right, the order of the saves and what
  two tabs of the browser share, is tested with Node.js in `tests/`.

`scripts/build-web-editor.sh` packs both into one HTML file that needs no
server. The core reads and writes files with the functions that the
console uses, so an `assets.pixel8.json` that the same version of the
console has written comes out byte for byte the same if nothing in it is
changed. One that is laid out in another way gets the layout of the
console, and a cart becomes an assets file. The page has only the
essentials. What a file holds beyond them, such as the filters of a sound,
stays as it is, but for the few exceptions in WEB_EDITOR.md.
