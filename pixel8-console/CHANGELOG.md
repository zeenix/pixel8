# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.2.4 - 2026-12-29

The code is the same as in 0.2.3.

### ✨ Added
- Add the texts of the GPL and its exception for generated files to the package.

### 📦 Dependencies
- Update quick-xml to 0.41.0 and wayland-scanner to 0.31.11. The first one fixes two
  denial-of-service bugs (RUSTSEC-2026-0194 and RUSTSEC-2026-0195). Pixel8 was not affected, because
  it only uses quick-xml at build time.

## 0.2.3 - 2026-12-28

Web exports made with 0.2.2 lack a few license notices from the Rust standard library. If you have
published such a page, update `pixel8-console`, export the cart again and replace the page. The cart
needs no change.

### 📦 Dependencies
- Update memmap2 to 0.9.12, rustix to 1.1.7 and libc to 0.2.192. The first two fix unsound functions
  (RUSTSEC-2026-0186 and RUSTSEC-2026-0486) that Pixel8 does not use.

### 🐛 Fixed
- Add missing license notices of Rust's math functions to web exports.

## 0.2.2 - 2026-12-28

You can now publish your carts, PNG cartridges and web exports under a license of your choice. The
SDK is under the MIT license, and the license of the console, the GPL, has an exception for the
files that Pixel8 generates. The
[book](https://zeenix.github.io/pixel8/sharing.html#licensing-your-cart) has the details.

If `PIXEL8_WEB` points to a source tree of Pixel8 0.2.1 or older, update that tree. The player in it
does not have the exception, so the console refuses to put it into web exports.

### ✨ Added
- Add the license texts of the SDK and other libraries to web exports.

### 📦 Dependencies
- Update arboard to 3.7.0.
- Update base64 to 0.23.1.
- Update pollster to 1.0.3.
- Update serde_json to 1.0.157.
- Update wasmi to 2.0.6.
- Update wgpu to 31.0.1.
- Replace yanked versions of clipboard-win, owned_ttf_parser and pin-project-lite, and update
  ab_glyph to match.

### 📝 Documentation
- Document that cart authors own their carts and choose the license.
- Document the web editor.

### 🐛 Fixed
- Find the web player when cargo's config sets the target directory.
- Keep the music editor from panicking on loops past the last step.
- Clip the flags of pasted sprites at the sheet's right edge.
- Refuse PNG carts that claim impossible sizes.

### ⚙️ Other
- 📄 Let cart authors choose the license of the files Pixel8 generates.

## 0.2.1 - 2026-12-21

Only the lockfile changed since 0.2.0: `cargo install --locked` builds the `pixel8` binary with the
versions below.

### 📦 Dependencies
- Update anyhow to 1.0.105.
- Update bytemuck to 1.25.2.
- Update cpal to 0.18.2.
- Update crc32fast to 1.5.6.
- Update serde to 1.0.230.

## 0.2.0 - 2026-09-27

### ✨ Added
- Let the World draw its cast.
- Show the F1 overlay's worst second, not its latest frame.
- Give a Kinetic one rectangle, and judge everything against it.
- Add an explosion to the plume effects.
- Add a physics module: gravity, wind, air and mass for cart entities.
- Let the map editor stamp multi-sprite blocks.
- Add fire and smoke plume effects to the SDK.
- Add pause and stop controls to web exports.

### 💥 Breaking
- Ship a cart's opening state as data, and boot into it.

### ♻️ Changed
- Format editor comments with current nightly.
- Add icon to the README.
- Remove a redundant empty line.
- Zoom the map view out with the brush size.
- Show a whole 8x8 block on the sprite strip.

### 📝 Documentation
- Call the built-in font 4x7, the cell it is drawn in.
- Tell xterm users to start it as a VT340 for sixels.
- Count the ABI's fifty imports in the README.
- Keep the window in a silent console build.
- Build the published libraries with all features on docs.rs.
- Point the README, agents guide and SDK docs at the tutorial book.

### 🐛 Fixed
- Let input through while the console catches up on ticks.
- Join up a dragged pencil stroke in the sprite editor.

## 0.1.0 - 2026-07-13

### Added
- ✨ Add pixel8-tui, a terminal frontend for the console.
- ✨ Give carts a persistent key-value save store.
- ✨ Make ABI positions and sizes f32 for sub-pixel drawing.

### Changed
- 🏗️ Scaffold new projects against the released SDK.
- ♻️ Expose the console as a library, gating the window stack.
- 🏗️ Mark clipboard blobs with an in-body app field, not a wrapper tag.
- 🏗️ Store project assets as human-readable JSON.
- 🔧 Publish the README on each crate's crates.io page.
- 🚚 Rename the project from RICO-8 to Pixel8.

### Documentation
- 📝 Document the terminal frontend.
- 📝 Document the JSON asset, cart, and clipboard formats.
- 📝 Remove the "Status" section.
- 📝 Stop implying carts depend on heapless by default.
- 📝 Recast the README as the crates.io landing page.
- 📝 Reflow the README prose to 100 columns.
- 📝 Move the PICO-8 comparison out of the README description.
- 📝 Document the windowed desktop player and picker quit.
- 📝 Document the static-musl KMS handheld player.
- 📝 Document the renamed flags-typed SDK API.
- 📝 document PICO-8 asset import.
- 📝 no_std is the default cart path.
- 📝 document the 128K cart limits and the no_std path.

### Fixed
- 🐛 Hide the software cursor in the terminal frontend.
- 🐛 Keep the pixel8 binary building without the window feature.
- 🐛 Fix the non-compiling example in the README.

### Other
- Drop redundant Rico8 prefix from the game trait.
- Run carts at 60 fps by default, selectable down to 30.
- Add rico8-player: SDL2 cart player for aarch64 handhelds.
- Visible save feedback and a background check build.
- Add web export (stage 10): single-file playable HTML pages.
- Split the console back into its own crate: rico8-console.
- Add Fedora ALSA package name.
- Implement RICO-8: a PICO-8-like fantasy console for Rust games.
