//! The RGBA pictures that the page shows: the sprite sheet, the map and the SFX thumbnails.

use crate::editor::Editor;
use pixel8_runtime::{
    assets::{Sfx, MAP_H, MAP_W, SFX_LEN, SHEET_H, SHEET_W, SPRITES_PER_ROW, SPRITE_SIZE},
    palette::{self, col},
};

impl Editor {
    /// The sprite sheet, 128 by 128.
    pub(crate) fn sheet_picture(&mut self) -> &[u8] {
        let out = &mut self.pictures.sheet;
        out.resize(SHEET_W * SHEET_H * 4, 0);
        for (pixel, &color) in out
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(&self.assets.sprites.pixels)
        {
            *pixel = palette::rgba(color);
        }
        out
    }

    /// The map, 1024 by 512. Tile 0 is black, whatever sprite 0 looks like.
    pub(crate) fn map_picture(&mut self) -> &[u8] {
        self.sheet_picture();
        let Pictures { sheet, map, .. } = &mut self.pictures;
        map.resize(MAP_W * MAP_H * TILE_BYTES * SPRITE_SIZE, 0);

        let black: [u8; TILE_BYTES] = std::array::from_fn(|i| palette::rgba(col::BLACK)[i % 4]);
        let line = MAP_W * TILE_BYTES;
        for (i, out) in map.chunks_exact_mut(line).enumerate() {
            let (tile_row, pixel_row) = (i / SPRITE_SIZE, i % SPRITE_SIZE);
            let tiles = &self.assets.map.tiles[tile_row * MAP_W..][..MAP_W];
            for (out, &tile) in out.as_chunks_mut::<TILE_BYTES>().0.iter_mut().zip(tiles) {
                let tile = usize::from(tile);
                if tile == 0 {
                    *out = black;
                    continue;
                }
                let y = tile / SPRITES_PER_ROW * SPRITE_SIZE + pixel_row;
                let x = tile % SPRITES_PER_ROW * SPRITE_SIZE;
                out.copy_from_slice(&sheet[(y * SHEET_W + x) * 4..][..TILE_BYTES]);
            }
        }
        map
    }

    /// A thumbnail of each SFX, 8 in a row, 256 by 128.
    pub(crate) fn sfx_picture(&mut self) -> &[u8] {
        let out = &mut self.pictures.sfx;
        out.resize(THUMBS_W * THUMBS_H * 4, 0);
        out.as_chunks_mut::<4>()
            .0
            .fill(palette::rgba(col::DARK_BLUE));
        for (slot, sfx) in self.assets.sfx.iter().enumerate() {
            let left = slot % THUMBS_PER_ROW * SFX_LEN;
            let top = slot / THUMBS_PER_ROW * THUMB_H;
            draw_thumbnail(sfx, |x, y| {
                let at = ((top + y) * THUMBS_W + left + x) * 4;
                if let Some(pixel) = out.get_mut(at..at + 4) {
                    pixel.copy_from_slice(&palette::rgba(col::PINK));
                }
            });
        }
        out
    }
}

/// The buffers of the pictures, kept so that redrawing does not allocate.
#[derive(Default)]
pub(crate) struct Pictures {
    sheet: Vec<u8>,
    map: Vec<u8>,
    sfx: Vec<u8>,
}

/// A line through the pitches of the notes that sound, one column per step.
fn draw_thumbnail(sfx: &Sfx, mut plot: impl FnMut(usize, usize)) {
    let bottom = THUMB_H - 1;
    let mut previous = None;
    for (x, note) in sfx.notes.iter().enumerate() {
        if note.volume == 0 {
            previous = None;
            continue;
        }
        let y = bottom - usize::from(note.pitch.min(63)) * bottom / 63;
        let from = previous.unwrap_or(y);
        for row in from.min(y)..=from.max(y) {
            plot(x, row);
        }
        previous = Some(y);
    }
}

/// The bytes of one row of one tile.
const TILE_BYTES: usize = SPRITE_SIZE * 4;
/// The thumbnails in a row of their picture.
const THUMBS_PER_ROW: usize = 8;
/// The height of a thumbnail; its width is a pixel per step.
const THUMB_H: usize = 16;
const THUMBS_W: usize = THUMBS_PER_ROW * SFX_LEN;
const THUMBS_H: usize = THUMBS_PER_ROW * THUMB_H;

#[cfg(test)]
mod tests {
    use super::*;

    fn at(picture: &[u8], width: usize, x: usize, y: usize) -> [u8; 4] {
        picture[(y * width + x) * 4..][..4].try_into().unwrap()
    }

    #[test]
    fn the_map_shows_sprites_and_leaves_tile_zero_black() {
        let mut editor = Editor::default();
        editor.assets.sprites.set(0, 0, 8);
        editor.assets.sprites.set(9, 10, 12);
        editor.assets.map.set(2, 1, 17);
        let map = editor.map_picture();
        assert_eq!(map.len(), 1024 * 512 * 4);
        assert_eq!(at(map, 1024, 0, 0), palette::rgba(col::BLACK));
        assert_eq!(at(map, 1024, 17, 10), palette::rgba(12));
        let sheet = editor.sheet_picture();
        assert_eq!(at(sheet, 128, 0, 0), palette::rgba(8));
        assert_eq!(at(sheet, 128, 9, 10), palette::rgba(12));
    }

    #[test]
    fn a_thumbnail_is_drawn_in_its_slot_cell() {
        let mut editor = Editor::default();
        editor.sfx_select(9);
        editor.sfx_note(3, 63);
        editor.sfx_note(4, 0);
        editor.assets.sfx[9].notes[5].volume = 1;
        editor.assets.sfx[9].notes[5].pitch = 200;
        let picture = editor.sfx_picture();
        assert_eq!(picture.len(), 256 * 128 * 4);
        let pink = palette::rgba(col::PINK);
        assert_eq!(at(picture, 256, 35, 16), pink);
        assert_eq!(at(picture, 256, 36, 31), pink);
        assert_eq!(at(picture, 256, 37, 16), pink);
        assert_ne!(at(picture, 256, 3, 0), pink);
    }
}
