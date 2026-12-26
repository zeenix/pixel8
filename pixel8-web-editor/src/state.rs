//! What the page reads back: the editor's state and what an undo or redo changed, as JSON.

use crate::{editor::Editor, sfx};
use pixel8_runtime::assets::{
    Assets, MapData, MusicPattern, Sfx, SpriteSheet, CHANNELS, MAP_H, MAP_W, SFX_LEN, SHEET_H,
    SHEET_W, SPRITES_PER_ROW, SPRITE_SIZE,
};
use serde::Serialize;

/// What an undo or redo changed.
#[derive(Debug, Serialize)]
pub(crate) struct Change {
    /// The bounds of the changed pixels on the sheet. A sprite whose flags changed counts whole.
    pub(crate) sprites: Option<Rect>,
    /// The bounds of the changed tiles.
    pub(crate) map: Option<Rect>,
    pub(crate) sfx: Option<SfxChange>,
    pub(crate) music: bool,
}

impl Change {
    /// Compares two documents. `slot` is the selected SFX.
    pub(crate) fn between(before: &Assets, after: &Assets, slot: usize) -> Self {
        let sfx = || {
            let (before, after) = (&before.sfx[slot], &after.sfx[slot]);
            SfxChange {
                step: (0..SFX_LEN).find(|&step| before.notes[step] != after.notes[step]),
            }
        };
        Self {
            sprites: changed_pixels(&before.sprites, &after.sprites),
            map: changed_tiles(&before.map, &after.map),
            sfx: (before.sfx != after.sfx).then(sfx),
            music: before.music != after.music,
        }
    }
}

/// A rectangle of pixels or tiles.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub(crate) struct Rect {
    pub(crate) x: usize,
    pub(crate) y: usize,
    pub(crate) w: usize,
    pub(crate) h: usize,
}

/// What changed in the selected SFX, besides its speed.
#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct SfxChange {
    /// The first step with another note.
    pub(crate) step: Option<usize>,
}

impl Editor {
    /// The editor's state as JSON.
    pub(crate) fn state(&self) -> Vec<u8> {
        serde_json::to_vec(&self.describe()).expect("the state always serializes")
    }

    /// The masks of the flags set on all of the block's sprites, and on any of them.
    pub(crate) fn flag_masks(&self) -> (u8, u8) {
        self.sprites
            .block
            .sprites()
            .map(|n| self.assets.sprites.flags(n as u32))
            .fold((u8::MAX, 0), |(all, any), flags| (all & flags, any | flags))
    }

    fn describe(&self) -> State<'_> {
        let block = self.sprites.block;
        let (all, any) = self.flag_masks();
        let pending = self.has_open_change();
        State {
            revision: self.revision,
            undo: self.history.can_undo() || pending,
            redo: self.history.can_redo() && !pending,
            name: &self.assets.meta.name,
            block: BlockState {
                col: block.col,
                row: block.row,
                size: block.size,
                sprite: block.sprite(),
            },
            flags: Flags { all, any },
            sprite: SpriteState {
                tool: self.sprites.tool as u8,
                color: self.sprites.color,
            },
            map: MapState {
                tool: self.map.tool as u8,
            },
            sfx: self.describe_sfx(),
            music: MusicState {
                pattern: self.pattern,
                patterns: self.assets.music.iter().map(PatternState::from).collect(),
            },
        }
    }

    fn describe_sfx(&self) -> SfxState {
        let slot = self.sfx.slot;
        let sfx = &self.assets.sfx[slot];
        SfxState {
            slot,
            instrument: self.sfx.instrument,
            speed: sfx.speed,
            loop_start: sfx.loop_start,
            loop_end: sfx.loop_end,
            // The page draws no more steps than there are.
            length: sfx.step_count().min(SFX_LEN),
            notes: notes(sfx),
            used: (0..self.assets.sfx.len())
                .filter(|&n| sfx::is_used(&self.assets.sfx[n]))
                .collect(),
        }
    }
}

#[derive(Serialize)]
struct State<'a> {
    revision: u32,
    undo: bool,
    redo: bool,
    name: &'a str,
    block: BlockState,
    flags: Flags,
    sprite: SpriteState,
    map: MapState,
    sfx: SfxState,
    music: MusicState,
}

#[derive(Serialize)]
struct BlockState {
    col: usize,
    row: usize,
    size: usize,
    sprite: usize,
}

#[derive(Serialize)]
struct Flags {
    all: u8,
    any: u8,
}

#[derive(Serialize)]
struct SpriteState {
    tool: u8,
    color: u8,
}

#[derive(Serialize)]
struct MapState {
    tool: u8,
}

#[derive(Serialize)]
struct SfxState {
    slot: usize,
    instrument: u8,
    speed: u8,
    loop_start: u8,
    loop_end: u8,
    length: usize,
    notes: Vec<[u8; 3]>,
    used: Vec<usize>,
}

#[derive(Serialize)]
struct MusicState {
    pattern: usize,
    patterns: Vec<PatternState>,
}

#[derive(Serialize)]
struct PatternState {
    channels: [Option<u8>; CHANNELS],
    start: bool,
    back: bool,
    stop: bool,
}

impl From<&MusicPattern> for PatternState {
    fn from(pattern: &MusicPattern) -> Self {
        Self {
            channels: pattern.channels,
            start: pattern.loop_start,
            back: pattern.loop_back,
            stop: pattern.stop_at_end,
        }
    }
}

/// Each note as pitch, instrument and volume.
fn notes(sfx: &Sfx) -> Vec<[u8; 3]> {
    sfx.notes
        .iter()
        .map(|n| [n.pitch, n.wave & 0x0f, n.volume])
        .collect()
}

fn changed_pixels(before: &SpriteSheet, after: &SpriteSheet) -> Option<Rect> {
    bounds(SHEET_W, SHEET_H, |x, y| {
        let pixel = y * SHEET_W + x;
        let sprite = (y / SPRITE_SIZE * SPRITES_PER_ROW + x / SPRITE_SIZE) as u32;
        before.pixels[pixel] != after.pixels[pixel] || before.flags(sprite) != after.flags(sprite)
    })
}

fn changed_tiles(before: &MapData, after: &MapData) -> Option<Rect> {
    bounds(MAP_W, MAP_H, |x, y| {
        let tile = y * MAP_W + x;
        before.tiles[tile] != after.tiles[tile]
    })
}

/// The smallest rectangle around the places of a grid that `changed` picks.
fn bounds(columns: usize, rows: usize, changed: impl Fn(usize, usize) -> bool) -> Option<Rect> {
    (0..rows)
        .flat_map(|y| (0..columns).map(move |x| (x, y)))
        .filter(|&(x, y)| changed(x, y))
        .map(|at| (at, at))
        .reduce(|(low, high), (at, _)| {
            (
                (low.0.min(at.0), low.1.min(at.1)),
                (high.0.max(at.0), high.1.max(at.1)),
            )
        })
        .map(|((x, y), (right, bottom))| Rect {
            x,
            y,
            w: right - x + 1,
            h: bottom - y + 1,
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::draw::Tool;
    use serde_json::{json, Value};

    fn read(editor: &Editor) -> Value {
        serde_json::from_slice(&editor.state()).unwrap()
    }

    fn keys(object: &Value) -> Vec<&str> {
        let mut keys: Vec<&str> = object
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        keys
    }

    #[test]
    fn the_state_has_the_shape_the_page_reads() {
        let mut editor = Editor::default();
        editor.sprite_tool(Tool::Fill);
        editor.map_tool(Tool::Erase);
        editor.sfx_note(0, 40);
        editor.music_channel(1, 0);
        let state = read(&editor);

        assert_eq!(
            keys(&state),
            [
                "block", "flags", "map", "music", "name", "redo", "revision", "sfx", "sprite",
                "undo"
            ]
        );
        assert_eq!(state["revision"], 2);
        assert_eq!(state["undo"], true);
        assert_eq!(state["redo"], false);
        assert_eq!(state["name"], "untitled");
        assert_eq!(
            state["block"],
            json!({"col": 1, "row": 0, "size": 1, "sprite": 1})
        );
        assert_eq!(state["flags"], json!({"all": 0, "any": 0}));
        assert_eq!(state["sprite"], json!({"tool": 2, "color": 7}));
        assert_eq!(state["map"], json!({"tool": 1}));
        let sfx = &state["sfx"];
        assert_eq!(
            keys(sfx),
            [
                "instrument",
                "length",
                "loop_end",
                "loop_start",
                "notes",
                "slot",
                "speed",
                "used"
            ]
        );
        assert_eq!((&sfx["speed"], &sfx["length"]), (&json!(16), &json!(32)));
        assert_eq!(sfx["notes"].as_array().unwrap().len(), 32);
        assert_eq!(sfx["notes"][0], json!([40, 0, 5]));
        assert_eq!(sfx["used"], json!([0]));
        let patterns = state["music"]["patterns"].as_array().unwrap();
        assert_eq!(patterns.len(), 64);
        assert_eq!(
            patterns[0],
            json!({"channels": [null, 0, null, null], "start": false, "back": false, "stop": false})
        );
    }

    #[test]
    fn the_length_of_an_sfx_is_that_of_its_graph_at_most() {
        let mut editor = Editor::default();
        editor.assets.sfx[0].loop_end = 8;
        assert_eq!(read(&editor)["sfx"]["length"], 8);
        editor.assets.sfx[0].loop_end = 200;
        assert_eq!(read(&editor)["sfx"]["length"], 32);
    }

    #[test]
    fn a_change_has_the_shape_the_page_reads() {
        let before = Assets::default();
        let mut after = before.clone();
        after.map.set(3, 4, 1);
        after.map.set(5, 4, 1);
        after.sfx[0].speed = 1;
        let change = serde_json::to_value(Change::between(&before, &after, 0)).unwrap();
        assert_eq!(
            change,
            json!({
                "sprites": null,
                "map": {"x": 3, "y": 4, "w": 3, "h": 1},
                "sfx": {"step": null},
                "music": false,
            })
        );
    }

    #[test]
    fn a_change_of_sprites_tells_where_it_is() {
        let before = Assets::default();
        let mut after = before.clone();
        after.sprites.set(20, 30, 7);
        after.sprites.set(22, 33, 7);
        let rect = |x, y, w, h| Some(Rect { x, y, w, h });
        let change = Change::between(&before, &after, 0);
        assert_eq!(change.sprites, rect(20, 30, 3, 4));

        let mut flagged = before.clone();
        flagged.sprites.set_flag(17, 0, true);
        let change = Change::between(&before, &flagged, 0);
        assert_eq!(change.sprites, rect(8, 8, 8, 8));
    }

    #[test]
    fn a_stroke_in_progress_can_be_undone() {
        let mut editor = Editor::default();
        editor.map_down(0, 0);
        let state = read(&editor);
        assert_eq!(state["undo"], true);
        assert_eq!(state["revision"], 0);
    }
}
