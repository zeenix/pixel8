//! The SFX editor: the selected slot, its notes and its speed.

use crate::editor::Editor;
use pixel8_runtime::assets::{Note, Sfx, SFX_COUNT, SFX_LEN};
use std::mem;

impl Editor {
    pub(crate) fn sfx_select(&mut self, slot: i32) {
        self.settle();
        self.sfx.slot = slot.clamp(0, SFX_COUNT as i32 - 1) as usize;
        self.sfx.last_drawn = None;
    }

    pub(crate) fn sfx_instrument(&mut self, instrument: i32) {
        self.settle();
        self.sfx.instrument = instrument.clamp(0, 15) as u8;
    }

    /// Draws in a graph. Within an open step, the steps since the previous call are filled in on
    /// a straight line.
    pub(crate) fn sfx_draw(&mut self, graph: Graph, step: i32, value: i32) {
        self.settle();
        let in_step = self.history.snapshot().is_some();
        let to = Drawn {
            graph,
            step: step.clamp(0, SFX_LEN as i32 - 1) as usize,
            value: graph.clamp(value),
        };
        let from = self
            .sfx
            .last_drawn
            .filter(|last| last.graph == graph)
            .unwrap_or(to);
        let (slot, instrument) = (self.sfx.slot, self.sfx.instrument);
        let start = self.history.snapshot().unwrap_or(&self.assets);
        let was_used = start.sfx[slot].notes.map(|note| note != Note::default());

        self.edit(|assets| {
            let sfx = &mut assets.sfx[slot];
            let span = to.step as i32 - from.step as i32;
            let (low, high) = (i32::from(from.value), i32::from(to.value));
            for step in from.step.min(to.step)..=from.step.max(to.step) {
                let value = match span {
                    0 => to.value,
                    _ => {
                        let gone = step as i32 - from.step as i32;
                        (low + (high - low) * gone / span) as u8
                    }
                };
                match graph {
                    Graph::Pitch => draw_pitch(sfx, step, value, instrument),
                    // A step that was never used stays so, or drawing volumes would make notes. A
                    // note can look unused while the stroke has it silent.
                    Graph::Volume if was_used[step] || sfx.notes[step] != Note::default() => {
                        sfx.notes[step].volume = value;
                    }
                    Graph::Volume => {}
                }
            }
        });
        self.sfx.last_drawn = in_step.then_some(to);
    }

    /// Gives a step a pitch and the selected instrument, or empties it for pitch -1. An SFX that
    /// loses its last audible note this way, or its last note of any kind, starts over: only its
    /// speed stays. One with a drawn waveform keeps everything else, because other SFX can use it
    /// as their instrument.
    pub(crate) fn sfx_note(&mut self, step: i32, pitch: i32) {
        let Some(step) = usize::try_from(step).ok().filter(|&s| s < SFX_LEN) else {
            return;
        };
        if pitch < -1 {
            return;
        }
        let (slot, instrument) = (self.sfx.slot, self.sfx.instrument);
        self.edit(|assets| {
            let sfx = &mut assets.sfx[slot];
            if pitch >= 0 {
                play_note(sfx, step, Graph::Pitch.clamp(pitch), instrument);
                return;
            }
            let erased = mem::take(&mut sfx.notes[step]);
            let is_blank = sfx.notes == [Note::default(); SFX_LEN];
            let was_last = erased.volume > 0 || is_blank && erased != Note::default();
            // The page has no way to change the rest, which would shape the next sound in the slot.
            if was_last && !is_used(sfx) {
                *sfx = Sfx {
                    speed: sfx.speed,
                    ..Sfx::default()
                };
            }
        });
    }

    pub(crate) fn sfx_speed(&mut self, speed: i32) {
        let slot = self.sfx.slot;
        self.edit(|assets| assets.sfx[slot].speed = speed.clamp(1, 255) as u8);
    }
}

/// What the SFX editor has selected.
#[derive(Default)]
pub(crate) struct SfxEditor {
    pub(crate) slot: usize,
    /// What drawn and entered notes play: a waveform (0..8) or a custom instrument (8..16), stored
    /// in a note just like this.
    pub(crate) instrument: u8,
    /// The previous point drawn in the open step, which the next one joins up with.
    pub(crate) last_drawn: Option<Drawn>,
}

/// A point of a graph.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Drawn {
    graph: Graph,
    step: usize,
    value: u8,
}

/// A graph that a finger draws in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Graph {
    Pitch,
    Volume,
}

impl Graph {
    /// The graphs in the order of the page's numbers.
    pub(crate) const ALL: [Self; 2] = [Self::Pitch, Self::Volume];

    fn clamp(self, value: i32) -> u8 {
        let high = match self {
            Self::Pitch => 63,
            Self::Volume => 7,
        };
        value.clamp(0, high) as u8
    }
}

/// Whether a slot holds anything worth showing.
pub(crate) fn is_used(sfx: &Sfx) -> bool {
    !sfx.is_empty() || sfx.custom_wave.is_some()
}

/// Gives a step a pitch, and an instrument unless it has a custom one. The page cannot select
/// those, so a stroke that took one away would do so for good.
fn draw_pitch(sfx: &mut Sfx, step: usize, pitch: u8, instrument: u8) {
    let note = sfx.notes[step];
    let keeps_its_own = note.volume > 0 && note.instrument().is_some();
    let instrument = if keeps_its_own { note.wave } else { instrument };
    play_note(sfx, step, pitch, instrument);
}

/// Gives a step a pitch and an instrument, and a volume if it was silent. An SFX that ended before
/// that step now ends after it.
fn play_note(sfx: &mut Sfx, step: usize, pitch: u8, instrument: u8) {
    let note = &mut sfx.notes[step];
    note.pitch = pitch;
    note.wave = instrument;
    if note.volume == 0 {
        note.volume = NEW_VOLUME;
    }
    if !sfx.loops() && step >= sfx.step_count() {
        // An SFX that has all of its steps has no length marker.
        sfx.loop_start = ((step + 1) % SFX_LEN) as u8;
        sfx.loop_end = 0;
    }
}

/// The volume of a new note.
pub(crate) const NEW_VOLUME: u8 = 5;

#[cfg(test)]
mod tests {
    use super::*;
    use pixel8_runtime::assets::CustomWave;

    fn note(editor: &Editor, step: usize) -> [u8; 4] {
        editor.assets.sfx[editor.sfx.slot].notes[step].into()
    }

    #[test]
    fn drawing_fills_in_the_steps_between_two_points() {
        let mut editor = Editor::default();
        editor.sfx_instrument(9);
        editor.begin();
        editor.sfx_draw(Graph::Pitch, 6, 30);
        editor.sfx_draw(Graph::Pitch, 2, 10);
        editor.commit();
        let pitches: Vec<u8> = (2..=6).map(|s| note(&editor, s)[0]).collect();
        assert_eq!(pitches, [10, 15, 20, 25, 30]);
        assert_eq!(note(&editor, 4), [20, 9, 5, 0]);

        editor.sfx_draw(Graph::Volume, 6, i32::MAX);
        editor.sfx_draw(Graph::Volume, i32::MIN, i32::MIN);
        assert_eq!(note(&editor, 6)[2], 7);
        assert_eq!(note(&editor, 2)[2], 5, "outside a step nothing is joined");
        editor.sfx_draw(Graph::Pitch, i32::MAX, i32::MAX);
        assert_eq!(note(&editor, 31)[0], 63);
    }

    #[test]
    fn a_drawn_volume_leaves_unused_steps_alone() {
        let mut editor = Editor::default();
        editor.sfx_note(1, 20);
        // Silent steps that were used: one has a pitch, one only an effect.
        editor.assets.sfx[0].notes[3] = [9, 0, 0, 0].into();
        editor.assets.sfx[0].notes[5] = [0, 0, 0, 2].into();
        editor.begin();
        editor.sfx_draw(Graph::Volume, 0, 3);
        editor.sfx_draw(Graph::Volume, 6, 3);
        editor.commit();
        let notes: Vec<[u8; 4]> = (0..7).map(|step| note(&editor, step)).collect();
        assert_eq!(
            notes,
            [
                [0; 4],
                [20, 0, 3, 0],
                [0; 4],
                [9, 0, 3, 0],
                [0; 4],
                [0, 0, 3, 2],
                [0; 4],
            ]
        );
    }

    #[test]
    fn a_volume_that_goes_through_zero_keeps_the_note() {
        let mut editor = Editor::default();
        // Without its volume, this note is the same as none.
        editor.sfx_note(1, 0);
        editor.begin();
        editor.sfx_draw(Graph::Volume, 1, 0);
        assert_eq!(note(&editor, 1), [0; 4]);
        editor.sfx_draw(Graph::Volume, 1, 3);
        editor.commit();
        assert_eq!(note(&editor, 1), [0, 0, 3, 0]);
    }

    #[test]
    fn a_drawn_pitch_keeps_a_custom_instrument() {
        let mut editor = Editor::default();
        editor.assets.sfx[0].notes[1] = [10, 12, 2, 4].into();
        editor.assets.sfx[0].notes[2] = [10, 6, 2, 0].into();
        // This one is silent.
        editor.assets.sfx[0].notes[3] = [10, 12, 0, 0].into();
        editor.sfx_instrument(3);
        editor.begin();
        editor.sfx_draw(Graph::Pitch, 1, 20);
        editor.sfx_draw(Graph::Pitch, 3, 20);
        editor.commit();
        let notes = [1, 2, 3].map(|step| note(&editor, step));
        assert_eq!(notes, [[20, 12, 2, 4], [20, 3, 2, 0], [20, 3, 5, 0]]);
    }

    #[test]
    fn a_note_past_the_end_moves_the_end() {
        let mut editor = Editor::default();
        let ends = |editor: &Editor| {
            let sfx = &editor.assets.sfx[0];
            (sfx.loop_start, sfx.loop_end, sfx.step_count())
        };
        // The second number is a loop end without a loop, which has no meaning.
        editor.assets.sfx[0].loop_start = 5;
        editor.assets.sfx[0].loop_end = 2;
        editor.sfx_note(4, 20);
        assert_eq!(ends(&editor), (5, 2, 5));
        editor.sfx_note(9, -1);
        editor.sfx_draw(Graph::Volume, 9, 3);
        assert_eq!(ends(&editor), (5, 2, 5));
        editor.sfx_note(9, 20);
        assert_eq!(ends(&editor), (10, 0, 10));
        editor.sfx_draw(Graph::Pitch, 31, 20);
        assert_eq!(ends(&editor), (0, 0, 32));

        // A loop stays as it is.
        editor.assets.sfx[0].loop_start = 4;
        editor.assets.sfx[0].loop_end = 8;
        editor.sfx_note(20, 20);
        assert_eq!(ends(&editor), (4, 8, 8));
    }

    #[test]
    fn a_muted_sfx_starts_over_only_with_its_last_note() {
        let mut editor = Editor::default();
        editor.sfx_note(2, 20);
        editor.sfx_note(4, 24);
        let sfx = &mut editor.assets.sfx[0];
        sfx.notes[4].effect = 3;
        (sfx.loop_start, sfx.loop_end, sfx.reverb) = (1, 5, 2);
        for step in [2, 4] {
            editor.sfx_draw(Graph::Volume, step, 0);
        }
        let mut muted = editor.assets.sfx[0].clone();
        editor.sfx_note(9, -1);
        assert_eq!(editor.assets.sfx[0], muted, "that step was blank");
        editor.sfx_note(2, -1);
        muted.notes[2] = Note::default();
        assert_eq!(editor.assets.sfx[0], muted, "a silent note is left");
        editor.sfx_note(4, -1);
        assert_eq!(editor.assets.sfx[0], Sfx::default());
    }

    #[test]
    fn an_sfx_without_notes_starts_over() {
        let mut editor = Editor::default();
        let mut sfx = Sfx {
            speed: 7,
            loop_start: 2,
            loop_end: 4,
            buzz: true,
            reverb: 1,
            ..Sfx::default()
        };
        sfx.notes[1] = [10, 1, 5, 0].into();
        sfx.notes[2] = [20, 1, 5, 0].into();
        editor.assets.sfx[0] = sfx.clone();
        editor.sfx_note(1, -1);
        sfx.notes[1] = Note::default();
        assert_eq!(editor.assets.sfx[0], sfx, "a note is left");
        editor.sfx_note(2, -1);
        let new = Sfx {
            speed: 7,
            ..Sfx::default()
        };
        assert_eq!(editor.assets.sfx[0], new);

        // A drawn waveform needs no notes.
        let drawn = Sfx {
            custom_wave: Some(CustomWave {
                samples: [3; SFX_LEN],
                bass: false,
            }),
            ..sfx.clone()
        };
        editor.assets.sfx[0] = drawn.clone();
        editor.sfx_note(2, -1);
        sfx.notes[2] = Note::default();
        let custom_wave = drawn.custom_wave;
        assert_eq!(editor.assets.sfx[0], Sfx { custom_wave, ..sfx });
    }

    #[test]
    fn a_note_takes_the_selected_instrument_and_keeps_its_effect() {
        let mut editor = Editor::default();
        editor.assets.sfx[0].notes[1] = [10, 12, 2, 4].into();
        editor.sfx_instrument(3);
        editor.sfx_note(1, 20);
        assert_eq!(note(&editor, 1), [20, 3, 2, 4]);
        editor.sfx_instrument(99);
        editor.sfx_note(1, 99);
        assert_eq!(note(&editor, 1), [63, 15, 2, 4]);
    }

    #[test]
    fn notes_are_entered_and_emptied() {
        let mut editor = Editor::default();
        editor.sfx_instrument(3);
        editor.sfx_note(1, 12);
        assert_eq!(note(&editor, 1), [12, 3, 5, 0]);
        editor.sfx_note(1, -2);
        editor.sfx_note(32, 1);
        editor.sfx_note(-1, 1);
        assert_eq!(note(&editor, 1), [12, 3, 5, 0]);
        editor.sfx_note(1, -1);
        assert_eq!(note(&editor, 1), [0; 4]);
    }

    #[test]
    fn the_speed_is_clamped() {
        let mut editor = Editor::default();
        editor.sfx_speed(i32::MAX);
        assert_eq!(editor.assets.sfx[0].speed, 255);
        editor.sfx_speed(i32::MIN);
        assert_eq!(editor.assets.sfx[0].speed, 1);
    }
}
