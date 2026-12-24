//! The functions the page calls. Each one only converts its arguments and hands over to the
//! [`Editor`].

use crate::{
    clip::Tab, draw::Tool, editor::Editor, music::Flow, sfx::Graph, sound::Play, state::Change,
};
use std::{cell::RefCell, ptr};

#[no_mangle]
pub extern "C" fn pixel8_edit_input(len: u32) -> *mut u8 {
    with(|core| {
        core.input = Vec::new();
        let len = len as usize;
        if len > MAX_INPUT || core.input.try_reserve_exact(len).is_err() {
            return ptr::null_mut();
        }
        core.input.resize(len, 0);
        core.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn pixel8_edit_output_ptr() -> *const u8 {
    with(|core| core.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn pixel8_edit_output_len() -> u32 {
    with(|core| core.output.len() as u32)
}

#[no_mangle]
pub extern "C" fn pixel8_edit_new_document() {
    editor(Editor::new_document);
}

#[no_mangle]
pub extern "C" fn pixel8_edit_load() -> i32 {
    with(|core| match core.editor.load(&core.input) {
        Ok(format) => format as i32,
        Err(message) => {
            core.output = message.into_bytes();
            0
        }
    })
}

#[no_mangle]
pub extern "C" fn pixel8_edit_save() {
    with(|core| core.output = core.editor.save());
}

#[no_mangle]
pub extern "C" fn pixel8_edit_begin() {
    editor(Editor::begin);
}

#[no_mangle]
pub extern "C" fn pixel8_edit_commit() {
    editor(Editor::commit);
}

#[no_mangle]
pub extern "C" fn pixel8_edit_cancel() {
    editor(Editor::cancel);
}

#[no_mangle]
pub extern "C" fn pixel8_edit_undo() -> i32 {
    report(Editor::undo)
}

#[no_mangle]
pub extern "C" fn pixel8_edit_redo() -> i32 {
    report(Editor::redo)
}

#[no_mangle]
pub extern "C" fn pixel8_edit_state() {
    with(|core| core.output = core.editor.state());
}

#[no_mangle]
pub extern "C" fn pixel8_edit_select(col: i32, row: i32, size: i32) {
    editor(|e| e.select(col, row, size));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_flag(bit: i32, on: i32) {
    editor(|e| e.flag(bit, on != 0));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sprite_tool(tool: i32) {
    if let Some(tool) = choice(Tool::ALL, tool) {
        editor(|e| e.sprite_tool(tool));
    }
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sprite_color(color: i32) {
    editor(|e| e.sprite_color(color));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sprite_down(x: i32, y: i32) {
    editor(|e| e.sprite_down(x, y));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sprite_move(x: i32, y: i32) {
    editor(|e| e.sprite_move(x, y));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sprite_up() {
    editor(Editor::sprite_up);
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sheet_picture() -> *const u8 {
    editor(|e| e.sheet_picture().as_ptr())
}

#[no_mangle]
pub extern "C" fn pixel8_edit_map_tool(tool: i32) {
    if let Some(tool) = choice(Tool::ALL, tool) {
        editor(|e| e.map_tool(tool));
    }
}

#[no_mangle]
pub extern "C" fn pixel8_edit_map_down(x: i32, y: i32) {
    editor(|e| e.map_down(x, y));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_map_move(x: i32, y: i32) {
    editor(|e| e.map_move(x, y));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_map_up() {
    editor(Editor::map_up);
}

#[no_mangle]
pub extern "C" fn pixel8_edit_map_picture() -> *const u8 {
    editor(|e| e.map_picture().as_ptr())
}

#[no_mangle]
pub extern "C" fn pixel8_edit_copy(what: i32) -> i32 {
    answer(what, |core, tab| Ok(core.editor.copy(tab)))
}

#[no_mangle]
pub extern "C" fn pixel8_edit_paste(what: i32) -> i32 {
    answer(what, |core, tab| core.editor.paste(tab, &core.input))
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sfx_select(slot: i32) {
    editor(|e| e.sfx_select(slot));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sfx_instrument(n: i32) {
    editor(|e| e.sfx_instrument(n));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sfx_draw(what: i32, step: i32, value: i32) {
    if let Some(graph) = choice(Graph::ALL, what) {
        editor(|e| e.sfx_draw(graph, step, value));
    }
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sfx_note(step: i32, pitch: i32) {
    editor(|e| e.sfx_note(step, pitch));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sfx_speed(speed: i32) {
    editor(|e| e.sfx_speed(speed));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_sfx_picture() -> *const u8 {
    editor(|e| e.sfx_picture().as_ptr())
}

#[no_mangle]
pub extern "C" fn pixel8_edit_music_select(pattern: i32) {
    editor(|e| e.music_select(pattern));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_music_channel(channel: i32, sfx: i32) {
    editor(|e| e.music_channel(channel, sfx));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_music_flow(flag: i32, on: i32) {
    if let Some(flow) = choice(Flow::ALL, flag) {
        editor(|e| e.music_flow(flow, on != 0));
    }
}

#[no_mangle]
pub extern "C" fn pixel8_edit_play(what: i32) {
    if let Some(what) = choice(Play::ALL, what) {
        editor(|e| e.play(what));
    }
}

#[no_mangle]
pub extern "C" fn pixel8_edit_preview(pitch: i32) {
    editor(|e| e.preview(pitch));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_preview_step(step: i32) {
    editor(|e| e.preview_step(step));
}

#[no_mangle]
pub extern "C" fn pixel8_edit_stop() {
    editor(|e| e.sound.stop());
}

#[no_mangle]
pub extern "C" fn pixel8_edit_audio_render(n: u32) -> u32 {
    editor(|e| e.sound.render(n as usize).len() as u32)
}

#[no_mangle]
pub extern "C" fn pixel8_edit_audio_ptr() -> *const f32 {
    editor(|e| e.sound.samples().as_ptr())
}

#[no_mangle]
pub extern "C" fn pixel8_edit_playing_pattern() -> i32 {
    editor(|e| e.sound.playing_pattern().map_or(-1, |p| p as i32))
}

#[no_mangle]
pub extern "C" fn pixel8_edit_playing_step(channel: i32) -> i32 {
    editor(|e| e.sound.playing_step(channel).map_or(-1, |step| step as i32))
}

/// What lives between two calls of the page.
#[derive(Default)]
struct Core {
    editor: Editor,
    input: Vec<u8>,
    output: Vec<u8>,
}

/// Puts what an undo or redo changed in the output.
fn report(step: impl FnOnce(&mut Editor) -> Option<Change>) -> i32 {
    with(|core| {
        let Some(change) = step(&mut core.editor) else {
            return 0;
        };
        core.output = serde_json::to_vec(&change).expect("a change always serializes");
        1
    })
}

/// Puts the text or the refusal of a clipboard call in the output.
fn answer(what: i32, call: impl FnOnce(&mut Core, Tab) -> Result<String, String>) -> i32 {
    with(|core| {
        let Some(tab) = choice(Tab::ALL, what) else {
            core.output.clear();
            return 0;
        };
        let (ok, text) = match call(core, tab) {
            Ok(text) => (1, text),
            Err(message) => (0, message),
        };
        core.output = text.into_bytes();
        ok
    })
}

/// The choice with the page's number, if there is one.
fn choice<T: Copy, const N: usize>(all: [T; N], code: i32) -> Option<T> {
    all.get(usize::try_from(code).ok()?).copied()
}

fn editor<R>(f: impl FnOnce(&mut Editor) -> R) -> R {
    with(|core| f(&mut core.editor))
}

fn with<R>(f: impl FnOnce(&mut Core) -> R) -> R {
    thread_local! {
        static CORE: RefCell<Core> = RefCell::default();
    }
    CORE.with_borrow_mut(f)
}

/// The largest file or clipboard text that is taken.
const MAX_INPUT: usize = 32 * 1024 * 1024;
