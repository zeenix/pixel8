# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
