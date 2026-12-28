// License: GPL-3.0-or-later, with an exception for what Pixel8 copies into the files that it
// generates. See https://github.com/zeenix/pixel8/blob/main/GPL-EXCEPTION.md.

//! # pixel8-runtime
//!
//! The engine room of Pixel8, the fantasy console: the 128x128 indexed
//! framebuffer and software rasterizer, the built-in pixel font and fixed
//! 16-color palette, the wasmi-based cart sandbox and host ABI, the
//! 4-channel chip-tune synthesizer, the shared asset data models, project
//! storage, and the PNG cartridge format.
//!
//! This crate is windowing- and GPU-agnostic: it renders into a byte
//! buffer and is fully testable headless. The `pixel8` console binary puts it on screen
//! with winit + wgpu; carts talk to it through the `pixel8` SDK crate.

pub mod assets;
pub mod audio;
pub mod cart;
pub mod clipboard;
pub mod fb;
pub mod font;
pub mod history;
pub mod input;
pub mod palette;
pub mod pico8;
pub mod project;
pub mod storage;
pub mod ui;
pub mod vm;
mod wire;
