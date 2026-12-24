//! The editing session: the document, its undo history and what each editor has selected.
//!
//! Every change of the document belongs to an undo step. A step is either opened by a gesture or
//! by [`Editor::begin`] and closed later, or made around a single change by [`Editor::edit`].

use crate::{
    files::{self, Format},
    map::MapEditor,
    picture::Pictures,
    sfx::SfxEditor,
    sound::Sound,
    sprite::SpriteEditor,
    state::Change,
};
use pixel8_runtime::{
    assets::{Assets, SPRITE_COUNT},
    history::History,
    project,
};

/// Everything the editor holds between two calls of the page.
pub(crate) struct Editor {
    pub(crate) assets: Assets,
    pub(crate) history: History<Assets>,
    /// Goes up with each change of the document that is not part of an open step.
    pub(crate) revision: u32,
    pub(crate) sprites: SpriteEditor,
    pub(crate) map: MapEditor,
    pub(crate) sfx: SfxEditor,
    /// The selected music pattern.
    pub(crate) pattern: usize,
    pub(crate) sound: Sound,
    pub(crate) pictures: Pictures,
}

impl Editor {
    /// Replaces the document with an empty one.
    pub(crate) fn new_document(&mut self) {
        self.replace(Assets::default());
    }

    /// Replaces the document with the one in a file, or leaves it alone and says why not.
    pub(crate) fn load(&mut self, bytes: &[u8]) -> Result<Format, String> {
        let (assets, format) = files::parse(bytes)?;
        self.replace(assets);
        Ok(format)
    }

    /// The document as an `assets.pixel8.json` file.
    pub(crate) fn save(&mut self) -> Vec<u8> {
        self.settle();
        // An empty file here would replace the user's work, so an error must not pass for one.
        project::encode_assets(&self.assets).expect("assets always serialize")
    }

    /// Opens an undo step around the calls that follow. A step that is still open is closed first.
    pub(crate) fn begin(&mut self) {
        self.commit();
        self.open_step();
    }

    /// Closes the open step, ending a stroke.
    pub(crate) fn commit(&mut self) {
        self.end_strokes();
        self.commit_step();
    }

    /// Takes back the open step and ends a stroke.
    pub(crate) fn cancel(&mut self) {
        self.history.cancel(&mut self.assets);
        self.sfx.last_drawn = None;
        self.end_strokes();
    }

    /// Takes back the open step if it has anything to take back, else the step before it.
    pub(crate) fn undo(&mut self) -> Option<Change> {
        if self.history.snapshot().is_some() {
            let before = self.assets.clone();
            self.cancel();
            if before != self.assets {
                return Some(Change::between(&before, &self.assets, self.sfx.slot));
            }
        }

        let before = self.assets.clone();
        if !self.history.undo(&mut self.assets) {
            return None;
        }
        Some(self.revisit(&before))
    }

    pub(crate) fn redo(&mut self) -> Option<Change> {
        // `History::redo` forgets an open step, so record it first.
        self.commit();
        let before = self.assets.clone();
        if !self.history.redo(&mut self.assets) {
            return None;
        }
        Some(self.revisit(&before))
    }

    /// Whether the open step has changed the document so far.
    pub(crate) fn has_open_change(&self) -> bool {
        self.history
            .snapshot()
            .is_some_and(|start| *start != self.assets)
    }

    /// Closes the step of a stroke in progress, as anything but that stroke must first.
    pub(crate) fn settle(&mut self) {
        if self.sprites.stroke.is_some() || self.map.stroke.is_some() {
            self.commit();
        }
    }

    /// Changes the document, as a step of its own unless one is open.
    pub(crate) fn edit<T>(&mut self, change: impl FnOnce(&mut Assets) -> T) -> T {
        self.settle();
        let own_step = self.history.snapshot().is_none();
        self.open_step();
        let result = change(&mut self.assets);
        if own_step {
            self.commit_step();
        }
        result
    }

    pub(crate) fn open_step(&mut self) {
        if self.history.snapshot().is_none() {
            self.sfx.last_drawn = None;
            self.history.begin(&self.assets);
        }
    }

    pub(crate) fn commit_step(&mut self) {
        self.sfx.last_drawn = None;
        if self.history.commit(&self.assets) {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Shows what an undo or redo changed and selects it.
    fn revisit(&mut self, before: &Assets) -> Change {
        self.revision = self.revision.wrapping_add(1);

        let sprites: Vec<usize> = (0..SPRITE_COUNT)
            .filter(|&n| sprite_differs(before, &self.assets, n))
            .collect();
        if let Some(&first) = sprites.first() {
            if !sprites.iter().any(|&n| self.sprites.block.contains(n)) {
                self.sprites.block.show(first);
            }
        }
        select_changed(&mut self.sfx.slot, &before.sfx, &self.assets.sfx);
        select_changed(&mut self.pattern, &before.music, &self.assets.music);

        Change::between(before, &self.assets, self.sfx.slot)
    }

    fn end_strokes(&mut self) {
        self.sprites.stroke = None;
        self.map.stroke = None;
    }

    fn replace(&mut self, assets: Assets) {
        let revision = self.revision.wrapping_add(1);
        self.sound.stop();
        *self = Self {
            assets,
            revision,
            ..Self::default()
        };
    }
}

impl Default for Editor {
    fn default() -> Self {
        Self {
            assets: Assets::default(),
            history: History::with_depth(UNDO_STEPS),
            revision: 0,
            sprites: SpriteEditor::default(),
            map: MapEditor::default(),
            sfx: SfxEditor::default(),
            pattern: 0,
            sound: Sound::default(),
            pictures: Pictures::default(),
        }
    }
}

/// Moves `selected` to the first item that changed, unless it is on a changed one already.
fn select_changed<T: PartialEq>(selected: &mut usize, before: &[T], after: &[T]) {
    let changed = |i: usize| before.get(i) != after.get(i);
    if changed(*selected) {
        return;
    }
    if let Some(first) = (0..after.len()).find(|&i| changed(i)) {
        *selected = first;
    }
}

fn sprite_differs(a: &Assets, b: &Assets, n: usize) -> bool {
    let n = n as u32;
    a.sprites.flags(n) != b.sprites.flags(n)
        || (0..8).any(|y| {
            (0..8).any(|x| a.sprites.sprite_pixel(n, x, y) != b.sprites.sprite_pixel(n, x, y))
        })
}

/// How many steps can be undone.
const UNDO_STEPS: usize = 100;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        draw::Tool,
        sfx::Graph,
        state::{Rect, SfxChange},
    };

    #[test]
    fn undo_and_redo_select_what_changed() {
        let mut editor = Editor::default();
        editor.select(5, 5, 1);
        editor.sprite_down(0, 0);
        editor.sprite_up();
        editor.sfx_select(9);
        editor.sfx_note(0, 20);
        editor.music_select(7);
        editor.music_channel(0, 3);
        editor.map_down(2, 3);
        editor.map_up();

        editor.select(0, 0, 1);
        editor.sfx_select(0);
        editor.music_select(0);

        let change = editor.undo().unwrap();
        let tile = Rect {
            x: 2,
            y: 3,
            w: 1,
            h: 1,
        };
        assert_eq!(change.map, Some(tile));
        assert!(change.sprites.is_none() && change.sfx.is_none() && !change.music);
        assert!(editor.undo().unwrap().music);
        assert_eq!(editor.pattern, 7);
        assert!(editor.undo().unwrap().sfx.is_some());
        assert_eq!(editor.sfx.slot, 9);
        assert!(editor.undo().unwrap().sprites.is_some());
        assert_eq!((editor.sprites.block.col, editor.sprites.block.row), (5, 5));
        assert!(editor.undo().is_none());
        assert!(editor.assets == Assets::default());
        for _ in 0..4 {
            assert!(editor.redo().is_some());
        }
        assert!(editor.redo().is_none());
    }

    #[test]
    fn a_selection_that_shows_the_change_stays() {
        let mut editor = Editor::default();
        editor.select(4, 4, 2);
        editor.sprite_down(9, 9);
        editor.sprite_up();
        editor.undo();
        assert_eq!((editor.sprites.block.col, editor.sprites.block.row), (4, 4));
    }

    #[test]
    fn a_gesture_and_a_begun_step_are_one_step_each() {
        let mut editor = Editor::default();
        editor.sprite_down(0, 0);
        editor.sprite_move(3, 0);
        editor.sprite_move(3, 3);
        assert_eq!(editor.revision, 0, "not during a step");
        editor.sprite_up();
        assert_eq!(editor.revision, 1);

        editor.begin();
        editor.sfx_speed(20);
        editor.sfx_speed(30);
        editor.commit();
        assert_eq!(editor.revision, 2);

        editor.undo();
        assert_eq!(editor.assets.sfx[0].speed, 16);
        editor.undo();
        assert!(editor.assets == Assets::default());
    }

    #[test]
    fn a_step_that_begins_closes_the_one_before() {
        let mut editor = Editor::default();
        editor.begin();
        editor.sfx_note(0, 10);
        editor.begin();
        assert_eq!(editor.revision, 1);
        editor.sfx_note(1, 20);
        editor.cancel();
        let pitches = [0, 1].map(|step| editor.assets.sfx[0].notes[step].pitch);
        assert_eq!(pitches, [10, 0]);
    }

    #[test]
    fn empty_and_abandoned_steps_leave_the_revision_alone() {
        let mut editor = Editor::default();
        editor.begin();
        editor.commit();
        editor.sprite_color(0);
        editor.sprite_down(0, 0);
        editor.sprite_up();
        editor.begin();
        editor.sfx_note(0, 10);
        editor.cancel();
        assert_eq!(editor.revision, 0);
        assert!(editor.undo().is_none());
    }

    #[test]
    fn undo_in_an_open_step_takes_back_that_step_only() {
        let mut editor = Editor::default();
        editor.sfx_note(0, 10);
        editor.sprite_down(0, 0);
        assert!(editor.undo().unwrap().sprites.is_some());
        assert_eq!(editor.assets.sfx[0].notes[0].pitch, 10);
        assert_eq!(editor.assets.sprites.get(8, 0), 0);

        // A step with nothing in it does not hide the one before.
        editor.map_tool(Tool::Erase);
        editor.map_down(1, 1);
        assert!(editor.undo().unwrap().sfx.is_some());
    }

    #[test]
    fn undo_tells_which_step_of_an_sfx_changed() {
        let mut editor = Editor::default();
        editor.sfx_select(4);
        editor.sfx_note(6, 10);
        editor.sfx_speed(3);
        editor.sfx_select(9);
        let part = |step| Some(SfxChange { step });
        assert_eq!(editor.undo().unwrap().sfx, part(None));
        assert_eq!(editor.sfx.slot, 4);
        editor.sfx_select(9);
        assert_eq!(editor.undo().unwrap().sfx, part(Some(6)));
        assert_eq!(editor.redo().unwrap().sfx, part(Some(6)));
    }

    #[test]
    fn drawing_does_not_interpolate_across_steps() {
        let mut editor = Editor::default();
        editor.begin();
        editor.sfx_draw(Graph::Pitch, 0, 10);
        editor.sfx_draw(Graph::Pitch, 4, 30);
        editor.commit();
        editor.begin();
        editor.sfx_draw(Graph::Pitch, 8, 40);
        editor.commit();
        let pitches: Vec<u8> = editor.assets.sfx[0].notes[..9]
            .iter()
            .map(|n| n.pitch)
            .collect();
        assert_eq!(pitches, [10, 15, 20, 25, 30, 0, 0, 0, 40]);
    }

    #[test]
    fn a_new_document_forgets_the_history_and_counts_as_a_change() {
        let mut editor = Editor::default();
        editor.sfx_note(0, 10);
        editor.new_document();
        assert_eq!(editor.revision, 2);
        assert!(editor.assets == Assets::default());
        assert!(editor.undo().is_none());
    }
}
