# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.2.4 - 2026-12-29

### ✨ Added
- Add the texts of the GPL and its exception for generated files to the package.

### 📦 Dependencies
- Update quick-xml to 0.41.0 and wayland-scanner to 0.31.11. The first one fixes two
  denial-of-service bugs (RUSTSEC-2026-0194 and RUSTSEC-2026-0195). Pixel8 was not affected, because
  it only uses quick-xml at build time.

### 🐛 Fixed
- Make `pixel8-player --smoke`, which runs a cart without a display, exit with a nonzero status if
  the file is not a valid cart, or if the cart does not start or crashes. In 0.2.3, the status was 0
  in these cases, so scripts could not detect them.

## 0.2.3 - 2026-12-28

The bundle for handhelds now has the license texts of the player, its libraries and the example
carts. In the player itself, only the lockfile changed since 0.2.2: `cargo install --locked` builds
it with the versions below.

### 📦 Dependencies
- Update memmap2 to 0.9.12, rustix to 1.1.7 and libc to 0.2.192. The first two fix unsound functions
  (RUSTSEC-2026-0186 and RUSTSEC-2026-0486) that Pixel8 does not use.

## 0.2.2 - 2026-12-28

### 📦 Dependencies
- Update base64 to 0.23.1.
- Update nix to 0.32.0.
- Update serde_json to 1.0.157.
- Update wasmi to 2.0.6.
- Replace yanked versions of owned_ttf_parser and pin-project-lite, and update ab_glyph to match.

### 📝 Documentation
- Document that cart authors own their carts and choose the license.
- Document the web editor.

### 🐛 Fixed
- Refuse PNG carts that claim impossible sizes.

## 0.2.1 - 2026-12-21

Only the lockfile changed since 0.2.0: `cargo install --locked` builds the `pixel8-player` binary
with the versions below.

### 📦 Dependencies
- Update anyhow to 1.0.105.
- Update bytemuck to 1.25.2.
- Update cpal to 0.18.2.
- Update crc32fast to 1.5.6.
- Update serde to 1.0.230.

## 0.2.0 - 2026-09-27

### ✨ Added
- Let the World draw its cast.
- Give a Kinetic one rectangle, and judge everything against it.
- Add an explosion to the plume effects.
- Add a physics module: gravity, wind, air and mass for cart entities.
- Add fire and smoke plume effects to the SDK.

### 💥 Breaking
- Ship a cart's opening state as data, and boot into it.

### ♻️ Changed
- Add icon to the README.
- Remove a redundant empty line.

### 📦 Dependencies
- Port the runtime to wasmi 2.0.

### 📝 Documentation
- Call the built-in font 4x7, the cell it is drawn in.
- Tell xterm users to start it as a VT340 for sixels.
- Count the ABI's fifty imports in the README.
- Keep the window in a silent console build.
- Point the README, agents guide and SDK docs at the tutorial book.

## 0.1.0 - 2026-07-13

### Added
- ✨ Give carts a persistent key-value save store.
- ✨ Make ABI positions and sizes f32 for sub-pixel drawing.

### Changed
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
