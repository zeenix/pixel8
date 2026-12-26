//! The map editor: drawing, erasing and filling tiles with the selected block of sprites.

use crate::{
    draw::{self, Point, Tool},
    editor::Editor,
    sprite::Block,
};
use pixel8_runtime::assets::{MAP_H, MAP_W, SPRITES_PER_ROW};

impl Editor {
    pub(crate) fn map_tool(&mut self, tool: Tool) {
        self.settle();
        self.map.tool = tool;
    }

    /// Starts a gesture at a tile.
    pub(crate) fn map_down(&mut self, x: i32, y: i32) {
        // Each gesture is a step of its own.
        self.commit();
        self.open_step();
        let at = draw::point(x, y);
        self.map.stroke = Some(MapStroke {
            start: at,
            last: at,
        });
        match self.map.tool {
            Tool::Fill => self.fill_map(at),
            Tool::Draw | Tool::Erase => self.stamp(at, at, at),
        }
    }

    pub(crate) fn map_move(&mut self, x: i32, y: i32) {
        let Some(stroke) = self.map.stroke else {
            return;
        };
        let to = draw::point(x, y);
        if self.map.tool != Tool::Fill {
            self.stamp(stroke.start, stroke.last, to);
        }
        self.map.stroke = Some(MapStroke { last: to, ..stroke });
    }

    pub(crate) fn map_up(&mut self) {
        if self.map.stroke.take().is_some() {
            self.commit_step();
        }
    }

    /// Stamps the brush, or empties its area, along the line from `from` to `to`. Only tiles a
    /// whole number of blocks away from `start` take a stamp, so that blocks tile cleanly.
    fn stamp(&mut self, start: Point, from: Point, to: Point) {
        let block = self.sprites.block;
        let size = block.size as i32;
        let snap = |v: i32, origin: i32| origin + (v - origin).div_euclid(size) * size;
        for (x, y) in draw::stroke(from, to) {
            let (x, y) = (snap(x, start.0), snap(y, start.1));
            for (dx, dy) in (0..size).flat_map(|dy| (0..size).map(move |dx| (dx, dy))) {
                let tile = if self.map.tool == Tool::Erase {
                    0
                } else {
                    brush_tile(block, (dx, dy))
                };
                self.assets.map.set(x + dx, y + dy, tile);
            }
        }
    }

    /// Fills the area of equal tiles around `start` with the brush.
    fn fill_map(&mut self, start: Point) {
        let block = self.sprites.block;
        let map = &self.assets.map;
        let size = (MAP_W as i32, MAP_H as i32);
        for (x, y) in draw::flood(size, start, |(x, y)| map.get(x, y)) {
            let tile = brush_tile(block, (x - start.0, y - start.1));
            self.assets.map.set(x, y, tile);
        }
    }
}

/// The tool of the map, and the gesture in progress.
pub(crate) struct MapEditor {
    pub(crate) tool: Tool,
    pub(crate) stroke: Option<MapStroke>,
}

impl Default for MapEditor {
    fn default() -> Self {
        Self {
            tool: Tool::Draw,
            stroke: None,
        }
    }
}

/// A gesture from the down tile to the up tile.
#[derive(Debug, Clone, Copy)]
pub(crate) struct MapStroke {
    start: Point,
    last: Point,
}

/// The sprite that the brush, repeated over an area, puts `offset` tiles from its origin.
fn brush_tile(block: Block, (dx, dy): Point) -> u8 {
    let size = block.size as i32;
    let (col, row) = (dx.rem_euclid(size), dy.rem_euclid(size));
    (block.sprite() + row as usize * SPRITES_PER_ROW + col as usize) as u8
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drag(editor: &mut Editor, from: Point, to: Point) {
        editor.map_down(from.0, from.1);
        editor.map_move(to.0, to.1);
        editor.map_up();
    }

    fn tile(editor: &Editor, x: i32, y: i32) -> u8 {
        editor.assets.map.get(x, y)
    }

    fn used(editor: &Editor) -> usize {
        editor.assets.map.tiles.iter().filter(|&&t| t != 0).count()
    }

    #[test]
    fn a_dragged_block_tiles_cleanly() {
        let mut editor = Editor::default();
        editor.select(2, 0, 2);
        drag(&mut editor, (1, 1), (4, 1));
        assert_eq!(used(&editor), 8);
        for (x, sprite) in [(1, 2), (2, 3), (3, 2), (4, 3)] {
            assert_eq!(tile(&editor, x, 1), sprite);
            assert_eq!(tile(&editor, x, 2), sprite + 16);
        }
        editor.map_tool(Tool::Erase);
        drag(&mut editor, (1, 1), (4, 1));
        assert_eq!(used(&editor), 0);
    }

    #[test]
    fn a_fill_floods_its_area_with_the_pattern_of_its_tile() {
        let mut editor = Editor::default();
        // A wall across the map.
        drag(&mut editor, (0, 2), (127, 2));
        editor.select(2, 0, 2);
        editor.map_tool(Tool::Fill);
        editor.map_down(1, 1);
        assert_eq!(used(&editor), MAP_W * 3, "at once");
        assert_eq!(
            [(1, 1), (2, 1), (1, 0), (2, 0)].map(|(x, y)| tile(&editor, x, y)),
            [2, 3, 18, 19]
        );
        assert_eq!(tile(&editor, 0, 2), 1);

        let filled = editor.assets.clone();
        editor.map_move(1, 40);
        editor.map_up();
        assert!(editor.assets == filled);
    }

    #[test]
    fn a_cancelled_fill_is_taken_back() {
        let mut editor = Editor::default();
        editor.map_tool(Tool::Fill);
        editor.map_down(5, 5);
        assert_eq!(used(&editor), MAP_W * MAP_H);
        editor.cancel();
        editor.map_up();
        assert_eq!(used(&editor), 0);
        assert!(editor.undo().is_none());
    }

    #[test]
    fn gestures_stop_at_the_edges_of_the_map() {
        let mut editor = Editor::default();
        editor.select(0, 1, 4);
        drag(&mut editor, (-3, -3), (-3, -3));
        assert_eq!(used(&editor), 1);
        editor.map_tool(Tool::Fill);
        drag(&mut editor, (-1, 0), (-1, 0));
        assert_eq!(used(&editor), 1);
        editor.map_tool(Tool::Draw);
        drag(&mut editor, (i32::MIN, i32::MAX), (i32::MAX, i32::MIN));
        assert!(used(&editor) > 1);
    }
}
