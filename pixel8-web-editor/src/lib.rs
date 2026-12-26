//! The Pixel8 web editor's core.
//!
//! The web page edits the sprites, map, SFX and music of a Pixel8 project. All of the editing,
//! undo, file handling, pictures and sound happen here, on top of `pixel8-runtime`, compiled to
//! WebAssembly behind a small C-like export surface. The page only does layout, pointer events,
//! blitting and browser APIs.
//!
//! ## Export surface (all `extern "C"`, single-threaded, prefixed `pixel8_edit_`)
//!
//! Arguments are `i32` unless shown otherwise. Ones out of range are clamped or ignored. Bytes go
//! in through a buffer that `input` stages, and come out through one that stays valid until the
//! next call that fills it.
//!
//! ```text
//! input(len: u32) -> ptr           stage input bytes; null above 32 MiB
//! output_ptr(), output_len()       the output bytes
//! new_document()                   start over with an empty document
//! load() -> 0|1|2|3                refused | assets file | Pixel8 cart | PICO-8 cart
//! save()                           output: assets.pixel8.json
//! begin(), commit(), cancel()      one undo step around several calls
//! undo() -> 0|1, redo() -> 0|1     output: what changed
//! state()                          output: the editor's state as JSON
//!
//! select(col, row, size)           the block of sprites to draw in and stamp
//! flag(bit, on)                    a flag of every sprite in the block
//! sprite_tool(tool)                draw, erase or fill
//! sprite_color(color)
//! sprite_down(x, y), sprite_move(x, y), sprite_up()
//! sheet_picture() -> ptr           128*128*4 RGBA
//!
//! map_tool(tool)                   draw, erase or fill
//! map_down(x, y), map_move(x, y), map_up()
//! map_picture() -> ptr             1024*512*4 RGBA
//!
//! copy(what) -> 0|1                the sprites or the SFX; output: clipboard text
//! paste(what) -> 0|1               input: clipboard text; output: a message
//!
//! sfx_select(slot), sfx_instrument(n)
//! sfx_draw(what, step, value)      draw in the pitch or volume graph
//! sfx_note(step, pitch)            enter a note, or empty the step with -1
//! sfx_speed(speed)
//! sfx_picture() -> ptr             256*128*4 RGBA thumbnails
//!
//! music_select(pattern)
//! music_channel(channel, sfx)      -1 turns the channel off
//! music_flow(flag, on)
//!
//! play(what), stop()
//! preview(pitch)                   a short note with the selected instrument
//! preview_step(step)               a short note like the one at a step of the SFX
//! audio_render(n: u32) -> u32      render mono f32 samples at 44100 Hz
//! audio_ptr() -> ptr               the rendered samples
//! playing_pattern() -> pattern|-1
//! playing_step(channel) -> step|-1
//! ```

mod clip;
mod draw;
mod editor;
mod exports;
mod files;
mod map;
mod music;
mod picture;
mod sfx;
mod sound;
mod sprite;
mod state;
#[cfg(test)]
mod tests;
