//! The music editor: which SFX each channel of a pattern plays, and how patterns follow each
//! other.

use crate::editor::Editor;
use pixel8_runtime::assets::{CHANNELS, MUSIC_COUNT, SFX_COUNT};

impl Editor {
    pub(crate) fn music_select(&mut self, pattern: i32) {
        self.settle();
        self.pattern = pattern.clamp(0, MUSIC_COUNT as i32 - 1) as usize;
    }

    /// Plays an SFX on a channel of the pattern, or turns the channel off for -1.
    pub(crate) fn music_channel(&mut self, channel: i32, sfx: i32) {
        let Some(channel) = usize::try_from(channel).ok().filter(|&c| c < CHANNELS) else {
            return;
        };
        let sfx = match sfx {
            -1 => None,
            0.. => Some(sfx.min(SFX_COUNT as i32 - 1) as u8),
            _ => return,
        };
        let pattern = self.pattern;
        self.edit(|assets| assets.music[pattern].channels[channel] = sfx);
    }

    pub(crate) fn music_flow(&mut self, flow: Flow, on: bool) {
        let pattern = self.pattern;
        self.edit(|assets| {
            let pattern = &mut assets.music[pattern];
            let flag = match flow {
                Flow::LoopStart => &mut pattern.loop_start,
                Flow::LoopBack => &mut pattern.loop_back,
                Flow::Stop => &mut pattern.stop_at_end,
            };
            *flag = on;
        });
    }
}

/// A switch that says which pattern plays next.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Flow {
    LoopStart,
    LoopBack,
    Stop,
}

impl Flow {
    /// The switches in the order of the page's numbers.
    pub(crate) const ALL: [Self; 3] = [Self::LoopStart, Self::LoopBack, Self::Stop];
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channels_are_set_and_turned_off() {
        let mut editor = Editor::default();
        editor.music_select(i32::MAX);
        editor.music_channel(0, 99);
        editor.music_channel(3, 5);
        editor.music_channel(4, 5);
        editor.music_channel(1, -2);
        assert_eq!(
            editor.assets.music[63].channels,
            [Some(63), None, None, Some(5)]
        );
        editor.music_channel(0, -1);
        assert_eq!(editor.assets.music[63].channels[0], None);
    }

    #[test]
    fn flow_switches_are_independent() {
        let mut editor = Editor::default();
        editor.music_flow(Flow::LoopStart, true);
        editor.music_flow(Flow::Stop, true);
        let pattern = editor.assets.music[0];
        assert!(pattern.loop_start && pattern.stop_at_end && !pattern.loop_back);
        editor.music_flow(Flow::LoopStart, false);
        editor.music_flow(Flow::LoopBack, true);
        let pattern = editor.assets.music[0];
        assert!(!pattern.loop_start && pattern.loop_back);
    }
}
