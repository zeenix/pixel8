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

Web exports made with `pixel8-tui` 0.2.2 lack a few license notices from the Rust standard library.
If you have published such a page, update `pixel8-tui`, export the cart again and replace the page.
The cart needs no change.

The terminal console makes web exports with the code of `pixel8-console`, so this is the same fix as
in [`pixel8-console` 0.2.3](https://github.com/zeenix/pixel8/releases/tag/pixel8-console-0.2.3).

### 📦 Dependencies
- Update rustix to 1.1.7 and libc to 0.2.192. The first one fixes unsound functions
  (RUSTSEC-2026-0486) that Pixel8 does not use.

## 0.2.2 - 2026-12-28

The terminal console has the commands and editors of `pixel8-console`, so this release also has the
new features and fixes of
[`pixel8-console` 0.2.2](https://github.com/zeenix/pixel8/releases/tag/pixel8-console-0.2.2).

### 📦 Dependencies
- Update arboard to 3.7.0.
- Update base64 to 0.23.1.
- Update serde_json to 1.0.157.
- Update viuer to 0.15.0.
- Update wasmi to 2.0.6.
- Replace yanked versions of clipboard-win and pin-project-lite.

## 0.2.1 - 2026-12-21

Only the lockfile changed since 0.2.0: `cargo install --locked` builds the `pixel8-tui` binary with
the versions below.

### 📦 Dependencies
- Update anyhow to 1.0.105.
- Update bytemuck to 1.25.2.
- Update cpal to 0.18.2.
- Update crc32fast to 1.5.6.
- Update serde to 1.0.230.

## 0.2.0 - 2026-09-27

### 🐛 Fixed
- Let input through while the console catches up on ticks.

## 0.1.0 - 2026-07-13

### Added
- ✨ Add pixel8-tui, a terminal frontend for the console.

### Fixed
- 🐛 Size the terminal screen by scale, not by the terminal.
- 🐛 Hide the software cursor in the terminal frontend.
