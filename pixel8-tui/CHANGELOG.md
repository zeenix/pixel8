# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
