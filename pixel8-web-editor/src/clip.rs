//! Copy and paste of sprites and SFX, in the clipboard formats of the console and PICO-8.

use crate::{
    editor::Editor,
    sprite::{self, Block},
};
use pixel8_runtime::{
    assets::SFX_COUNT,
    clipboard::{self, ClipboardPayload, Pasted, PixelRect, SfxClip},
};

impl Editor {
    /// The clipboard text for what the tab has selected.
    pub(crate) fn copy(&mut self, tab: Tab) -> String {
        self.settle();
        let payload = match tab {
            Tab::Sprites => self.copy_block(self.sprites.block),
            Tab::Sfx => ClipboardPayload::Sfx {
                slot: self.sfx.slot as u8,
                sfx: self.assets.sfx[self.sfx.slot].clone(),
            },
        };
        clipboard::encode(&payload)
    }

    /// Pastes clipboard text into the tab and says what happened.
    pub(crate) fn paste(&mut self, tab: Tab, text: &[u8]) -> Result<String, String> {
        let pasted = std::str::from_utf8(text)
            .ok()
            .and_then(|text| clipboard::parse(text).ok())
            .ok_or_else(|| "The clipboard holds nothing that can be pasted.".to_string())?;
        match (tab, pasted) {
            (Tab::Sprites, Pasted::Sprites { rect, flags }) => {
                Ok(self.paste_pixels(&rect, flags.as_deref()))
            }
            (Tab::Sfx, Pasted::Sfx(clip)) if !clip.records.is_empty() => Ok(self.paste_sfx(&clip)),
            (_, pasted) => Err(misplaced(&pasted)),
        }
    }

    fn copy_block(&self, block: Block) -> ClipboardPayload {
        let side = block.pixels() as u8;
        ClipboardPayload::Sprite {
            w: side,
            h: side,
            pixels: sprite::block_pixels(&self.assets.sprites, block),
            flags: block
                .sprites()
                .map(|n| self.assets.sprites.flags(n as u32))
                .collect(),
        }
    }

    fn paste_pixels(&mut self, rect: &PixelRect, flags: Option<&[u8]>) -> String {
        let (x, y) = self.sprites.block.origin();
        let report =
            self.edit(|assets| clipboard::paste_sprites(&mut assets.sprites, rect, x, y, flags));
        self.sprites.block.grow(rect.w.max(rect.h));
        let limit = if report.clipped > 0 {
            ", as far as they fit on the sheet"
        } else {
            ""
        };
        format!("Pasted {}x{} pixels{limit}.", rect.w, rect.h)
    }

    fn paste_sfx(&mut self, clip: &SfxClip) -> String {
        let slot = self.sfx.slot;
        let report = self.edit(|assets| clipboard::paste_sfx(&mut assets.sfx, &clip.records, slot));
        let last = (slot + clip.records.len()).min(SFX_COUNT) - 1;
        let slots = if last == slot {
            format!("{slot:02}")
        } else {
            format!("{slot:02} to {last:02}")
        };
        let shortfall = if report.clipped > 0 {
            " There was no room for the rest."
        } else if !report.warnings.is_empty() {
            " Some notes use SFX of this project as their instruments."
        } else {
            ""
        };
        format!("Pasted into SFX {slots}.{shortfall}")
    }
}

/// What the page copies and pastes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tab {
    Sprites,
    Sfx,
}

impl Tab {
    /// The tabs in the order of the page's numbers.
    pub(crate) const ALL: [Self; 2] = [Self::Sprites, Self::Sfx];
}

/// Where the clipboard's content belongs, for a paste that does not take it.
fn misplaced(pasted: &Pasted) -> String {
    let message = match pasted {
        Pasted::Sprites { .. } => "The clipboard holds pixels. Paste them on the sprites tab.",
        Pasted::Map { .. } => "The clipboard holds map tiles. Paste them in the console.",
        Pasted::Sfx(clip) if clip.patterns.is_empty() => {
            "The clipboard holds a sound effect. Paste it on the SFX tab."
        }
        Pasted::Sfx(_) => "The clipboard holds a music pattern. Paste it in the console.",
    };
    message.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use pixel8_runtime::{
        assets::{MusicPattern, Sfx, NOTE_CUSTOM_FLAG},
        clipboard::Slotted,
    };

    fn paste(editor: &mut Editor, tab: Tab, text: &str) -> Result<String, String> {
        editor.paste(tab, text.as_bytes())
    }

    #[test]
    fn a_block_of_sprites_keeps_its_pixels_and_flags() {
        let mut editor = Editor::default();
        editor.select(0, 0, 2);
        editor.sprite_down(9, 1);
        editor.sprite_up();
        editor.flag(2, true);
        let text = editor.copy(Tab::Sprites);
        editor.select(8, 8, 1);
        paste(&mut editor, Tab::Sprites, &text).unwrap();
        assert_eq!(editor.assets.sprites.get(73, 65), 7);
        assert_eq!(editor.assets.sprites.flags(8 * 16 + 8), 4);
        assert_eq!(editor.assets.sprites.flags(9 * 16 + 9), 4);
    }

    #[test]
    fn a_paste_of_sprites_selects_all_of_them() {
        let mut editor = Editor::default();
        let mut block_after = |copied, (col, row, size)| {
            editor.select(0, 0, copied);
            let text = editor.copy(Tab::Sprites);
            editor.select(col, row, size);
            paste(&mut editor, Tab::Sprites, &text).unwrap();
            editor.sprites.block
        };
        let block = |col, row, size| Block { col, row, size };
        assert_eq!(block_after(2, (5, 0, 1)), block(5, 0, 2));
        assert_eq!(block_after(4, (15, 3, 1)), block(12, 3, 4));
        assert_eq!(block_after(1, (8, 8, 4)), block(8, 8, 4));
    }

    #[test]
    fn pico8_pixels_paste_on_the_sprites_tab() {
        let mut editor = Editor::default();
        paste(&mut editor, Tab::Sprites, "[gfx]0201ab[/gfx]").unwrap();
        assert_eq!(editor.assets.sprites.get(8, 0), 10);
        assert_eq!(editor.assets.sprites.get(9, 0), 11);
    }

    #[test]
    fn a_sound_effect_copies_and_pastes() {
        let mut editor = Editor::default();
        editor.sfx_note(0, 30);
        let sfx = editor.copy(Tab::Sfx);
        editor.sfx_select(5);
        paste(&mut editor, Tab::Sfx, &sfx).unwrap();
        assert_eq!(editor.assets.sfx[5].notes[0].pitch, 30);
    }

    #[test]
    fn a_pattern_with_sfx_pastes_them_on_the_sfx_tab() {
        let mut editor = Editor::default();
        let mut sfx = Sfx::default();
        sfx.notes[0] = [30, 0, 5, 0].into();
        editor.sfx_select(5);
        let message = paste(&mut editor, Tab::Sfx, &pattern_text(vec![(9, sfx.clone())])).unwrap();
        assert_eq!(message, "Pasted into SFX 05.");
        assert!(editor.assets.sfx[5] == sfx);
        assert!(editor.assets.music == Editor::default().assets.music);
    }

    #[test]
    fn a_paste_says_where_it_went() {
        let mut editor = Editor::default();
        let blank = "0".repeat(16 * 8);
        let pixels = format!("[gfx]1008{blank}[/gfx]");
        let message = paste(&mut editor, Tab::Sprites, &pixels).unwrap();
        assert_eq!(message, "Pasted 16x8 pixels.");
        editor.select(15, 0, 1);
        let message = paste(&mut editor, Tab::Sprites, &pixels).unwrap();
        assert_eq!(
            message,
            "Pasted 16x8 pixels, as far as they fit on the sheet."
        );

        editor.sfx_note(0, 30);
        let sfx = editor.copy(Tab::Sfx);
        editor.sfx_select(5);
        let message = paste(&mut editor, Tab::Sfx, &sfx).unwrap();
        assert_eq!(message, "Pasted into SFX 05.");
    }

    #[test]
    fn a_paste_of_several_sfx_tells_the_first_and_the_last() {
        let mut editor = Editor::default();
        let clip = SfxClip {
            records: (0..4)
                .map(|src| Slotted {
                    src,
                    value: Sfx::default(),
                })
                .collect(),
            patterns: Vec::new(),
        };
        editor.sfx_select(5);
        assert_eq!(editor.paste_sfx(&clip), "Pasted into SFX 05 to 08.");
        editor.sfx_select(62);
        assert_eq!(
            editor.paste_sfx(&clip),
            "Pasted into SFX 62 to 63. There was no room for the rest."
        );
    }

    #[test]
    fn a_paste_tells_when_notes_need_other_sfx() {
        let mut editor = Editor::default();
        editor.sfx_select(9);
        editor.sfx_note(0, 30);
        editor.assets.sfx[9].notes[0].wave = NOTE_CUSTOM_FLAG | 3;
        let sfx = editor.copy(Tab::Sfx);
        let message = paste(&mut editor, Tab::Sfx, &sfx).unwrap();
        assert_eq!(
            message,
            "Pasted into SFX 09. Some notes use SFX of this project as their instruments."
        );
    }

    #[test]
    fn a_paste_of_the_wrong_kind_is_refused_with_a_message() {
        let mut editor = Editor::default();
        editor.sfx_note(0, 30);
        let pixels = editor.copy(Tab::Sprites);
        let sfx = editor.copy(Tab::Sfx);
        let tiles = clipboard::encode(&ClipboardPayload::Map {
            w: 1,
            h: 1,
            tiles: vec![1],
        });
        let pattern = pattern_text(Vec::new());
        let before = editor.assets.clone();

        let in_console = [
            (
                &tiles,
                "The clipboard holds map tiles. Paste them in the console.",
            ),
            (
                &pattern,
                "The clipboard holds a music pattern. Paste it in the console.",
            ),
        ];
        for tab in Tab::ALL {
            for (text, message) in in_console {
                assert_eq!(paste(&mut editor, tab, text), Err(message.to_string()));
            }
            assert!(paste(&mut editor, tab, "hello").is_err());
        }
        assert_eq!(
            paste(&mut editor, Tab::Sprites, &sfx),
            Err("The clipboard holds a sound effect. Paste it on the SFX tab.".to_string())
        );
        assert_eq!(
            paste(&mut editor, Tab::Sfx, &pixels),
            Err("The clipboard holds pixels. Paste them on the sprites tab.".to_string())
        );
        assert!(editor.assets == before);
    }

    /// A pattern as the console copies it.
    fn pattern_text(sfx: Vec<(u8, Sfx)>) -> String {
        clipboard::encode(&ClipboardPayload::Pattern {
            pattern: MusicPattern::default(),
            sfx,
        })
    }
}
