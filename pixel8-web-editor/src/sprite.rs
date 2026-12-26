//! The sprite editor: the selected block, its flags and the tools that draw in it.

use crate::{
    draw::{self, Point, Tool},
    editor::Editor,
};
use pixel8_runtime::assets::{SpriteSheet, SPRITES_PER_ROW, SPRITE_SIZE};

impl Editor {
    /// Selects the block of `size` sprites a side at a sheet cell.
    pub(crate) fn select(&mut self, col: i32, row: i32, size: i32) {
        let size = match size {
            1 | 2 | 4 => size as usize,
            _ => return,
        };
        self.settle();
        let cell = |v: i32| v.clamp(0, SPRITES_PER_ROW as i32) as usize;
        self.sprites.block = Block::at(cell(col), cell(row), size);
    }

    /// Sets or clears a flag of every sprite in the block.
    pub(crate) fn flag(&mut self, bit: i32, on: bool) {
        let Ok(bit @ 0..8) = u8::try_from(bit) else {
            return;
        };
        let block = self.sprites.block;
        self.edit(|assets| {
            for n in block.sprites() {
                assets.sprites.set_flag(n as u32, bit, on);
            }
        });
    }

    pub(crate) fn sprite_tool(&mut self, tool: Tool) {
        self.settle();
        self.sprites.tool = tool;
    }

    pub(crate) fn sprite_color(&mut self, color: i32) {
        self.settle();
        self.sprites.color = color.clamp(0, 15) as u8;
    }

    /// Starts a stroke at a pixel of the block.
    pub(crate) fn sprite_down(&mut self, x: i32, y: i32) {
        // Each stroke is a step of its own.
        self.commit();
        self.open_step();
        let at = draw::point(x, y);
        self.sprites.stroke = Some(at);
        match self.sprites.tool {
            Tool::Fill => self.fill_sprite(at),
            Tool::Draw | Tool::Erase => self.draw_line(at, at),
        }
    }

    pub(crate) fn sprite_move(&mut self, x: i32, y: i32) {
        let Some(from) = self.sprites.stroke else {
            return;
        };
        let to = draw::point(x, y);
        if self.sprites.tool != Tool::Fill {
            self.draw_line(from, to);
        }
        self.sprites.stroke = Some(to);
    }

    pub(crate) fn sprite_up(&mut self) {
        if self.sprites.stroke.take().is_some() {
            self.commit_step();
        }
    }

    /// Draws or erases the pixels of the block that are on the line between two points.
    fn draw_line(&mut self, from: Point, to: Point) {
        let block = self.sprites.block;
        let side = block.pixels() as i32;
        let inside = |(x, y): &Point| (0..side).contains(x) && (0..side).contains(y);
        let color = if self.sprites.tool == Tool::Erase {
            0
        } else {
            self.sprites.color
        };
        let (ox, oy) = block.origin();
        for (x, y) in draw::stroke(from, to).filter(inside) {
            self.assets.sprites.set(ox + x, oy + y, color);
        }
    }

    fn fill_sprite(&mut self, at: Point) {
        let block = self.sprites.block;
        let side = block.pixels() as i32;
        let (ox, oy) = block.origin();
        let color = self.sprites.color;
        let sheet = &mut self.assets.sprites;
        for (x, y) in draw::flood((side, side), at, |(x, y)| sheet.get(ox + x, oy + y)) {
            sheet.set(ox + x, oy + y, color);
        }
    }
}

/// The block's pixels, row by row.
pub(crate) fn block_pixels(sheet: &SpriteSheet, block: Block) -> Vec<u8> {
    let n = block.pixels();
    let (ox, oy) = block.origin();
    (0..n * n)
        .map(|i| sheet.get(ox + (i % n) as i32, oy + (i / n) as i32))
        .collect()
}

/// What the sprite editor has selected, and the stroke in progress.
pub(crate) struct SpriteEditor {
    pub(crate) block: Block,
    pub(crate) tool: Tool,
    pub(crate) color: u8,
    /// Where the finger was last, while it draws.
    pub(crate) stroke: Option<Point>,
}

impl Default for SpriteEditor {
    fn default() -> Self {
        Self {
            block: Block {
                col: 1,
                row: 0,
                size: 1,
            },
            tool: Tool::Draw,
            color: 7,
            stroke: None,
        }
    }
}

/// A square of sprites on the sheet: the sprite canvas and the map brush.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Block {
    pub(crate) col: usize,
    pub(crate) row: usize,
    /// The sprites along each side: 1, 2 or 4.
    pub(crate) size: usize,
}

impl Block {
    /// The number of the top left sprite.
    pub(crate) fn sprite(&self) -> usize {
        self.row * SPRITES_PER_ROW + self.col
    }

    /// The numbers of the sprites in the block, row by row.
    pub(crate) fn sprites(&self) -> impl Iterator<Item = usize> {
        let (first, size) = (self.sprite(), self.size);
        (0..size * size).map(move |i| first + i / size * SPRITES_PER_ROW + i % size)
    }

    pub(crate) fn contains(&self, sprite: usize) -> bool {
        self.sprites().any(|n| n == sprite)
    }

    /// Moves the block so that it holds `sprite`.
    pub(crate) fn show(&mut self, sprite: usize) {
        *self = Self::at(
            sprite % SPRITES_PER_ROW,
            sprite / SPRITES_PER_ROW,
            self.size,
        );
    }

    /// Makes the block at least as large as a square of pixels, as far as blocks go.
    pub(crate) fn grow(&mut self, pixels: usize) {
        let size = pixels.div_ceil(SPRITE_SIZE).next_power_of_two().min(4);
        if size > self.size {
            *self = Self::at(self.col, self.row, size);
        }
    }

    /// The side of the block in pixels.
    pub(crate) fn pixels(&self) -> usize {
        self.size * SPRITE_SIZE
    }

    /// The sheet pixel of the block's top left corner.
    pub(crate) fn origin(&self) -> (i32, i32) {
        (
            (self.col * SPRITE_SIZE) as i32,
            (self.row * SPRITE_SIZE) as i32,
        )
    }

    /// A block at a sheet cell, moved back onto the sheet if it would stick out.
    fn at(col: usize, row: usize, size: usize) -> Self {
        let last = SPRITES_PER_ROW - size;
        Self {
            col: col.min(last),
            row: row.min(last),
            size,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The rows of the selected block, one hex digit for each pixel.
    fn rows(editor: &Editor) -> Vec<String> {
        let n = editor.sprites.block.pixels();
        block_pixels(&editor.assets.sprites, editor.sprites.block)
            .chunks(n)
            .map(|row| row.iter().map(|c| format!("{c:x}")).collect())
            .collect()
    }

    fn drag(editor: &mut Editor, tool: Tool, from: Point, to: Point) {
        editor.sprite_tool(tool);
        editor.sprite_down(from.0, from.1);
        editor.sprite_move(to.0, to.1);
        editor.sprite_up();
    }

    /// How many pixels of the sheet are not color 0.
    fn painted(editor: &Editor) -> usize {
        editor
            .assets
            .sprites
            .pixels
            .iter()
            .filter(|&&c| c != 0)
            .count()
    }

    #[test]
    fn strokes_that_leave_the_block_are_clipped() {
        let mut editor = Editor::default();
        drag(&mut editor, Tool::Draw, (-20, 3), (20, 3));
        assert_eq!(rows(&editor)[3], "77777777");
        assert_eq!(painted(&editor), 8);
        let mut editor = Editor::default();
        drag(&mut editor, Tool::Draw, (0, 0), (i32::MAX, i32::MIN));
        assert!(painted(&editor) <= 8);
    }

    #[test]
    fn eraser_and_fill_stay_inside_the_block() {
        let mut editor = Editor::default();
        drag(&mut editor, Tool::Fill, (3, 3), (3, 3));
        assert_eq!(painted(&editor), 64);
        drag(&mut editor, Tool::Erase, (0, 0), (7, 0));
        assert_eq!(painted(&editor), 56);
        drag(&mut editor, Tool::Fill, (-1, 0), (-1, 0));
        assert_eq!(painted(&editor), 56);
    }

    #[test]
    fn a_fill_happens_where_the_finger_comes_down() {
        let mut editor = Editor::default();
        drag(&mut editor, Tool::Draw, (0, 4), (7, 4));
        editor.sprite_color(3);
        drag(&mut editor, Tool::Fill, (0, 0), (0, 7));
        assert_eq!(rows(&editor)[0], "33333333");
        assert_eq!(rows(&editor)[7], "00000000");
    }

    #[test]
    fn a_block_is_moved_back_onto_the_sheet() {
        let mut editor = Editor::default();
        editor.select(i32::MAX, 15, 4);
        assert_eq!(
            (editor.sprites.block.col, editor.sprites.block.row),
            (12, 12)
        );
        editor.select(i32::MIN, 0, 3);
        assert_eq!(editor.sprites.block.col, 12, "there is no size 3");
        editor.select(0, 0, 8);
        assert_eq!(editor.sprites.block.size, 4, "there is no size 8");
    }

    #[test]
    fn flags_are_told_apart_as_on_all_or_on_any() {
        let mut editor = Editor::default();
        editor.select(0, 0, 1);
        editor.flag(1, true);
        editor.select(0, 0, 2);
        editor.flag(3, true);
        assert_eq!(editor.flag_masks(), (0b1000, 0b1010));
        editor.flag(8, true);
        editor.flag(3, false);
        assert_eq!(editor.flag_masks(), (0, 0b0010));
    }

    #[test]
    fn cancel_takes_back_a_stroke_in_progress() {
        let mut editor = Editor::default();
        editor.sprite_down(0, 0);
        editor.sprite_move(7, 7);
        editor.cancel();
        editor.sprite_move(0, 7);
        editor.sprite_up();
        assert_eq!(painted(&editor), 0);
        assert!(editor.undo().is_none());
    }
}
