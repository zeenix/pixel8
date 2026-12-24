//! Playing what the page edits on the console's synthesizer.

use crate::editor::Editor;
use pixel8_runtime::{
    assets::{Assets, Note, Sfx, SFX_COUNT, SFX_LEN},
    audio::Synth,
};

impl Editor {
    /// Stops everything and plays the selected SFX, or the music from the selected pattern.
    pub(crate) fn play(&mut self, what: Play) {
        match what {
            Play::Sfx => self.sound.play_sfx(&self.assets, self.sfx.slot),
            Play::Music => self.sound.play_music(&self.assets, self.pattern),
        }
    }

    /// Plays one short note with the selected instrument, over whatever plays.
    pub(crate) fn preview(&mut self, pitch: i32) {
        let pitch = pitch.clamp(0, 63) as u8;
        self.sound.preview(&self.assets, self.sfx.instrument, pitch);
    }

    /// Does the same with the pitch and the instrument of a note of the selected SFX, unless that
    /// is silent.
    pub(crate) fn preview_step(&mut self, step: i32) {
        let notes = &self.assets.sfx[self.sfx.slot].notes;
        let note = usize::try_from(step).ok().and_then(|step| notes.get(step));
        if let Some(note) = note.filter(|note| note.volume > 0) {
            self.sound.preview(&self.assets, note.wave, note.pitch);
        }
    }
}

/// What the play button plays.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Play {
    Sfx,
    Music,
}

impl Play {
    /// The choices in the order of the page's numbers.
    pub(crate) const ALL: [Self; 2] = [Self::Sfx, Self::Music];
}

/// The synthesizer and the samples it rendered last.
pub(crate) struct Sound {
    synth: Synth,
    samples: Vec<f32>,
}

impl Sound {
    pub(crate) fn stop(&mut self) {
        self.synth.stop_all();
        // Its filters still hold the end of the sound, which the next one would begin with.
        for _ in 0..FILTER_TAIL {
            self.synth.next_sample();
        }
    }

    /// Renders up to 4096 samples.
    pub(crate) fn render(&mut self, count: usize) -> &[f32] {
        self.samples.clear();
        self.samples
            .extend((0..count.min(CHUNK)).map(|_| self.synth.next_sample()));
        &self.samples
    }

    pub(crate) fn samples(&self) -> &[f32] {
        &self.samples
    }

    pub(crate) fn playing_pattern(&self) -> Option<usize> {
        self.synth.playing_pattern()
    }

    /// The step that a channel is at in its SFX. A preview is not reported.
    pub(crate) fn playing_step(&self, channel: i32) -> Option<usize> {
        let channel = usize::try_from(channel).ok()?;
        let sfx = *self.synth.channel_sfx().get(channel)?;
        sfx.filter(|&n| n < SFX_COUNT)?;
        // For a moment at the end of an SFX, the step is the one after the last.
        self.synth.channel_step()[channel].filter(|&n| n < SFX_LEN)
    }

    fn play_sfx(&mut self, assets: &Assets, slot: usize) {
        self.stop();
        self.load(assets);
        self.synth.play_sfx(slot as i32, 0);
    }

    fn play_music(&mut self, assets: &Assets, pattern: usize) {
        self.stop();
        self.load(assets);
        self.synth.play_music(pattern as i32, 0, 0, 0);
    }

    fn preview(&mut self, assets: &Assets, instrument: u8, pitch: u8) {
        let mut notes = [Note {
            pitch,
            wave: instrument,
            volume: crate::sfx::NEW_VOLUME,
            effect: 0,
        }; SFX_LEN];
        // The synth fades from one volume to the next, but cuts off the last step, which clicks.
        notes[1].volume = 0;
        // They go in a slot past the real ones, which only the synth's bank has. The voice keeps
        // its own copy, so the real bank can come back at once.
        let mut bank = assets.sfx.clone();
        bank.push(Sfx {
            notes,
            loop_start: 2,
            ..Sfx::default()
        });
        let channel = self.preview_channel();
        self.synth.load(bank, assets.music.clone());
        self.synth.play_sfx(SFX_COUNT as i32, channel);
        self.load(assets);
    }

    /// The channel for a preview. While none is idle, it is that of the earliest preview, because
    /// the synth would rather end the SFX that plays. -1 leaves the choice to the synth.
    fn preview_channel(&self) -> i32 {
        let (sfx, steps) = (self.synth.channel_sfx(), self.synth.channel_step());
        if sfx.contains(&None) {
            return -1;
        }
        let previews = (0..sfx.len()).filter(|&channel| sfx[channel] == Some(SFX_COUNT));
        previews
            .rev()
            .max_by_key(|&channel| steps[channel])
            .map_or(-1, |channel| channel as i32)
    }

    fn load(&mut self, assets: &Assets) {
        self.synth.load(assets.sfx.clone(), assets.music.clone());
    }
}

impl Default for Sound {
    fn default() -> Self {
        Self {
            synth: Synth::new(SAMPLE_RATE),
            samples: Vec::with_capacity(CHUNK),
        }
    }
}

/// The samples in a second. The page plays them at this rate.
const SAMPLE_RATE: f32 = 44_100.0;

/// The most samples rendered in one call.
const CHUNK: usize = 4096;

/// How many samples the synth's filters take to fall silent.
const FILTER_TAIL: usize = 64;

#[cfg(test)]
mod tests {
    use super::*;

    fn loud(editor: &mut Editor) -> bool {
        editor.sound.render(4096).iter().any(|s| s.abs() > 0.01)
    }

    /// The largest jump from one sample to the next, starting from silence.
    fn steepest(samples: &[f32]) -> f32 {
        let before = std::iter::once(&0.0).chain(samples);
        let jumps = samples.iter().zip(before).map(|(a, b)| (a - b).abs());
        jumps.fold(0.0, f32::max)
    }

    #[test]
    fn an_sfx_sounds_and_moves_its_playhead_until_stopped() {
        let mut editor = Editor::default();
        editor.sfx_select(3);
        editor.sfx_note(0, 33);
        editor.sfx_note(1, 33);
        editor.sfx_speed(4);
        editor.play(Play::Sfx);
        assert!(loud(&mut editor));
        assert!(editor.sound.playing_step(0).unwrap() > 0);
        assert_eq!(editor.sound.playing_step(1), None);
        assert_eq!(editor.sound.playing_step(-1), None);
        editor.sound.stop();
        editor.sound.render(4096);
        assert!(!loud(&mut editor));
        assert_eq!(editor.sound.playing_step(0), None);
    }

    #[test]
    fn the_playhead_never_passes_the_last_step() {
        let mut editor = Editor::default();
        editor.sfx_speed(1);
        editor.sfx_note(31, 33);
        editor.play(Play::Sfx);
        let mut steps = Vec::new();
        for _ in 0..20_000 {
            steps.extend(editor.sound.playing_step(0));
            editor.sound.render(1);
        }
        assert_eq!(steps.last(), Some(&31));
        assert_eq!(editor.sound.playing_step(0), None);
    }

    #[test]
    fn a_preview_leaves_the_document_and_the_music_alone() {
        let mut editor = Editor::default();
        // The last slot plays in the second pattern, after the preview.
        editor.sfx_select(63);
        editor.sfx_note(0, 12);
        editor.sfx_select(0);
        editor.sfx_note(0, 33);
        editor.sfx_speed(1);
        editor.music_channel(0, 0);
        editor.music_select(1);
        editor.music_channel(0, 63);
        editor.music_select(0);
        let before = editor.assets.clone();

        editor.play(Play::Music);
        editor.preview(40);
        assert!(editor.assets == before);
        let step = editor.sound.playing_step(1);
        assert_eq!(step, None, "a preview is not reported");
        while editor.sound.playing_pattern() == Some(0) {
            editor.sound.render(64);
        }
        assert_eq!(editor.sound.playing_pattern(), Some(1));
        assert_eq!(editor.sound.synth.channel_sfx()[0], Some(63));
        assert!(loud(&mut editor));
    }

    #[test]
    fn any_number_of_previews_leaves_an_sfx_alone() {
        let mut editor = Editor::default();
        editor.sfx_note(0, 33);
        editor.play(Play::Sfx);
        for pitch in 0..9 {
            editor.preview(pitch);
            editor.sound.render(100);
            assert!(editor.sound.playing_step(0).is_some(), "{pitch} previews");
        }
        let channels = editor.sound.synth.channel_sfx();
        assert_eq!(channels[1..], [Some(SFX_COUNT); 3]);
    }

    #[test]
    fn a_step_is_previewed_with_the_instrument_it_has() {
        let new = || {
            let mut editor = Editor::default();
            // The instrument of the note, which is not the selected one.
            editor.assets.sfx[0].notes[0] = [24, 6, 5, 0].into();
            editor.sfx_select(18);
            editor.assets.sfx[18].notes[3] = [40, 8, 1, 0].into();
            editor
        };
        let heard = |mut editor: Editor| editor.sound.render(4096).to_vec();

        let mut editor = new();
        editor.preview_step(3);
        let own = heard(editor);
        assert!(own.iter().any(|s| s.abs() > 0.1));

        let mut editor = new();
        editor.preview(40);
        assert_ne!(own, heard(editor));

        let mut editor = new();
        editor.sfx_instrument(8);
        editor.preview(40);
        assert_eq!(own, heard(editor));
    }

    #[test]
    fn a_silent_step_has_no_preview() {
        let mut editor = Editor::default();
        editor.assets.sfx[0].notes[4] = [40, 3, 0, 0].into();
        for step in [4, 5, -1, 32] {
            editor.preview_step(step);
            assert!(!loud(&mut editor), "step {step}");
        }
    }

    #[test]
    fn a_preview_sounds_on_its_own_and_ends_without_a_click() {
        for pitch in 24..36 {
            let mut editor = Editor::default();
            editor.preview(pitch);
            let samples: Vec<f32> = (0..4)
                .flat_map(|_| editor.sound.render(4096).to_vec())
                .collect();
            assert!(samples.iter().any(|s| s.abs() > 0.1));
            assert!(samples.last().unwrap().abs() < 0.0001);
            let steepest = steepest(&samples);
            assert!(steepest < 0.02, "{steepest} at pitch {pitch}");
        }
    }

    #[test]
    fn a_sound_starts_without_the_end_of_a_stopped_one() {
        let mut editor = Editor::default();
        editor.sfx_note(0, 33);
        for played in 1000..1100 {
            editor.play(Play::Sfx);
            editor.sound.render(played);
            editor.play(Play::Sfx);
            let steepest = steepest(editor.sound.render(20));
            assert!(steepest < 0.02, "{steepest} after {played} samples");
        }
    }

    #[test]
    fn values_out_of_range_play_without_panicking() {
        let mut editor = Editor::default();
        let sfx = &mut editor.assets.sfx[0];
        sfx.speed = 0;
        sfx.loop_start = 100;
        sfx.loop_end = 200;
        sfx.reverb = 9;
        sfx.notes = [[90, 255, 255, 255].into(); SFX_LEN];
        editor.assets.music[0].channels = [Some(200), Some(0), None, None];
        editor.assets.music[0].loop_back = true;
        editor.play(Play::Music);
        for _ in 0..20 {
            editor.sound.render(u32::MAX as usize);
        }
        editor.preview(i32::MAX);
        editor.play(Play::Sfx);
        assert_eq!(editor.sound.render(10).len(), 10);
    }
}
