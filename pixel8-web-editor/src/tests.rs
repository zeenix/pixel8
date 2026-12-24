//! Tests of whole files and of the export surface.

use crate::{
    clip::Tab,
    draw::{self, Tool},
    editor::Editor,
    exports::*,
    files::Format,
    music::Flow,
    sfx::Graph,
};
use pixel8_runtime::{
    assets::{
        Assets, CustomWave, MapData, Metadata, MusicPattern, Note, Sfx, SpriteSheet, CHANNELS,
        MAP_H, MAP_W, MUSIC_COUNT, SFX_COUNT, SFX_LEN, SHEET_H, SHEET_W, SPRITE_COUNT,
    },
    cart::{self, Cart},
    clipboard::{self, ClipboardPayload},
    project,
};
use std::{collections::BTreeSet, fs, path::Path, slice};

#[test]
fn example_assets_are_saved_byte_for_byte() {
    for (name, bytes, _) in examples() {
        let mut editor = Editor::default();
        assert_eq!(editor.load(&bytes), Ok(Format::Json), "{name}");
        assert!(editor.save() == bytes, "{name}");
    }
}

/// The page shows only a part of what a file holds, so the rest has to survive every edit.
#[test]
fn an_edit_changes_only_what_it_is_meant_to() {
    let mut documents = examples();
    let full_bytes = project::encode_assets(&full()).unwrap();
    documents.push((FULL.to_string(), full_bytes, full()));
    for (document, bytes, before) in &documents {
        for (name, edit) in EDITS {
            let mut editor = Editor::default();
            assert_eq!(editor.load(bytes), Ok(Format::Json));
            assert!(editor.assets == *before, "{document}");

            let mut expected = before.clone();
            edit(&mut editor, &mut expected);
            editor.commit();
            assert!(editor.assets == expected, "{document}: {name}");
            // An example may have nothing there to change, but the full document always has.
            if document == FULL {
                assert!(expected != *before, "{name} changes nothing");
            }
        }
    }
}

#[test]
fn a_cart_and_a_pico8_file_are_loaded() {
    let mut editor = Editor::default();
    assert_eq!(editor.load(&cart_png()), Ok(Format::Cart));
    assert!(editor.assets == sample());
    assert_eq!(editor.load(P8.as_bytes()), Ok(Format::Pico8));
    assert_eq!(editor.assets.sprites.get(1, 0), 10);
}

#[test]
fn a_refused_file_leaves_the_document_alone() {
    let mut editor = Editor::default();
    editor.sfx_note(0, 10);
    let before = editor.assets.clone();

    let mut cut = cart_png();
    cut.truncate(cut.len() / 2);
    let refused: [&[u8]; 8] = [
        b"",
        b"garbage",
        b"{\"version\": 9}",
        &[0xff; 100],
        &cut,
        // Chunks that claim more bytes than the file has.
        &png(&[(*b"pxRt", 0xffff_ffff)]),
        &png(&[(*b"tEXt", 0xffff_fff4)]),
        // A header that promises far more pixels than the file has.
        &png_with_header(u32::MAX, u32::MAX),
    ];
    for bytes in refused {
        let message = editor.load(bytes).unwrap_err();
        assert!(!message.is_empty());
    }
    assert!(editor.assets == before);
    assert!(editor.undo().is_some(), "the history is still there");
}

#[test]
fn the_exports_hand_bytes_in_and_out() {
    give(P8.as_bytes());
    assert_eq!(pixel8_edit_load(), 3);
    give(b"nothing");
    assert_eq!(pixel8_edit_load(), 0);
    assert!(!output().is_empty());
    pixel8_edit_sfx_speed(3);
    pixel8_edit_save();
    let saved = project::decode_assets(&output()).unwrap();
    assert_eq!(saved.sfx[0].speed, 3);

    assert_eq!(pixel8_edit_undo(), 1);
    assert!(output().starts_with(b"{\"sprites\":null"));
    assert_eq!(pixel8_edit_redo(), 1);
    assert_eq!(pixel8_edit_redo(), 0);

    assert_eq!(pixel8_edit_copy(0), 1);
    let text = output();
    give(&text);
    assert_eq!(pixel8_edit_paste(0), 1);
    assert_eq!(pixel8_edit_paste(1), 0);
    assert_eq!(pixel8_edit_copy(9), 0);
    assert_eq!(pixel8_edit_output_len(), 0);
    assert!(pixel8_edit_input(u32::MAX).is_null());
}

/// The page calls the exports by name, which no compiler checks.
#[test]
fn the_page_calls_exactly_the_exports() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut called = BTreeSet::new();
    for entry in fs::read_dir(root.join("web")).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|extension| extension == "js") {
            called.extend(export_names(&fs::read_to_string(path).unwrap()));
        }
    }
    let exported = export_names(&fs::read_to_string(root.join("src/exports.rs")).unwrap());
    assert_eq!(called, exported);
}

#[test]
fn random_calls_do_not_panic() {
    let mut random = Random(0x9e37_79b9_7f4a_7c15);
    let mut files = vec![
        project::encode_assets(&sample()).unwrap(),
        project::encode_assets(&hostile()).unwrap(),
        cart_png(),
        P8.as_bytes().to_vec(),
        png_with_header(160, 205),
    ];
    let mut clips = vec![
        b"[gfx]0808"
            .iter()
            .chain(&[b'7'; 64])
            .chain(b"[/gfx]")
            .copied()
            .collect(),
        b"[sfx]000140414243[/sfx]".to_vec(),
        clipboard::encode(&ClipboardPayload::Map {
            w: 2,
            h: 1,
            tiles: vec![1, 2],
        })
        .into_bytes(),
        clipboard::encode(&ClipboardPayload::Pattern {
            pattern: sample().music[0],
            sfx: vec![(0, sample().sfx[0].clone())],
        })
        .into_bytes(),
    ];
    give(&files[1]);
    assert_eq!(pixel8_edit_load(), 1);
    for what in 0..2 {
        assert_eq!(pixel8_edit_copy(what), 1);
        clips.push(output());
    }
    files.extend(clips.iter().cloned());

    for round in 0..ROUNDS {
        let [a, b, c] = [random.argument(), random.argument(), random.argument()];
        match random.below(43) {
            0 => pixel8_edit_select(a, b, 1 << random.below(5)),
            1 => pixel8_edit_flag(a, b),
            2 => pixel8_edit_sprite_tool(a),
            3 => pixel8_edit_sprite_color(a),
            4 => pixel8_edit_sprite_down(a, b),
            5 | 6 => pixel8_edit_sprite_move(a, b),
            7 => pixel8_edit_sprite_up(),
            8 => pixel8_edit_map_tool(random.below(4) as i32),
            9 | 10 => pixel8_edit_map_down(a, b),
            11..=13 => pixel8_edit_map_move(a, b),
            14 | 15 => pixel8_edit_map_up(),
            16 => {
                pixel8_edit_copy(a);
            }
            17 => {
                give(random.pick(&clips));
                pixel8_edit_paste(random.below(3) as i32);
            }
            18 => pixel8_edit_sfx_select(a),
            19 => pixel8_edit_sfx_instrument(a),
            20 => pixel8_edit_sfx_draw(random.below(3) as i32, b, c),
            21 => pixel8_edit_sfx_note(a, b),
            22 => pixel8_edit_sfx_speed(a),
            23 => pixel8_edit_music_select(a),
            24 => pixel8_edit_music_channel(a, b),
            25 => pixel8_edit_music_flow(a, b),
            26 => pixel8_edit_play(a),
            27 => pixel8_edit_preview(a),
            42 => pixel8_edit_preview_step(a),
            28 => pixel8_edit_stop(),
            29 => pixel8_edit_begin(),
            30 => pixel8_edit_commit(),
            31 => pixel8_edit_cancel(),
            32 | 33 => {
                pixel8_edit_undo();
            }
            34 => {
                pixel8_edit_redo();
            }
            35 => {
                pixel8_edit_playing_pattern();
                pixel8_edit_playing_step(a);
            }
            36 if random.below(8) == 0 => pixel8_edit_state(),
            37 if random.below(8) == 0 => {
                pixel8_edit_audio_render(a as u32 % 256);
                pixel8_edit_audio_ptr();
            }
            38 if random.below(200) == 0 => {
                pixel8_edit_sheet_picture();
                pixel8_edit_sfx_picture();
                pixel8_edit_map_picture();
            }
            39 if random.below(40) == 0 => {
                let mut bytes = random.pick(&files).clone();
                // Half of the files are damaged in a few places.
                if random.below(2) == 0 {
                    for _ in 0..random.below(4) + 1 {
                        let at = random.below(bytes.len() as u64) as usize;
                        bytes[at] = random.below(256) as u8;
                    }
                    bytes.truncate(bytes.len() - random.below(3) as usize);
                }
                give(&bytes);
                pixel8_edit_load();
            }
            40 if random.below(20) == 0 => pixel8_edit_save(),
            41 if random.below(10) == 0 => match random.below(10) {
                0 => pixel8_edit_new_document(),
                _ => {
                    let noise: Vec<u8> = (0..random.below(64))
                        .map(|_| random.below(256) as u8)
                        .collect();
                    give(&noise);
                    pixel8_edit_load();
                    pixel8_edit_paste(random.below(3) as i32);
                }
            },
            _ => {}
        }
        if round % 4096 == 0 {
            pixel8_edit_state();
            assert!(output().starts_with(b"{\"revision\":"));
        }
    }
}

/// Makes one edit, and the change that it should make to a copy of the document from before.
type Edit = fn(&mut Editor, &mut Assets);

/// Every edit there is.
const EDITS: [(&str, Edit); 20] = [
    ("pitch stroke", |editor, expected| {
        let pitch = (expected.sfx[0].notes[3].pitch + 1) % 64;
        editor.sfx_instrument(2);
        editor.begin();
        editor.sfx_draw(Graph::Pitch, 3, pitch.into());
        editor.sfx_draw(Graph::Pitch, 5, pitch.into());
        for note in &mut expected.sfx[0].notes[3..=5] {
            let is_custom = note.volume > 0 && note.instrument().is_some();
            enter(note, pitch, if is_custom { note.wave } else { 2 });
        }
    }),
    ("piano note", |editor, expected| {
        let note = &mut expected.sfx[0].notes[3];
        let (pitch, instrument) = ((note.pitch + 1) % 64, note.wave & 0x0f);
        editor.sfx_instrument(instrument.into());
        editor.sfx_note(3, pitch.into());
        enter(note, pitch, instrument);
    }),
    ("piano note with another instrument", |editor, expected| {
        editor.sfx_instrument(2);
        editor.sfx_note(3, 40);
        enter(&mut expected.sfx[0].notes[3], 40, 2);
    }),
    ("emptied step", |editor, expected| {
        editor.sfx_note(3, -1);
        expected.sfx[0].notes[3] = Note::default();
    }),
    ("volume stroke", |editor, expected| {
        editor.begin();
        editor.sfx_draw(Graph::Volume, 2, 6);
        editor.sfx_draw(Graph::Volume, 7, 6);
        for note in &mut expected.sfx[0].notes[2..=7] {
            if *note != Note::default() {
                note.volume = 6;
            }
        }
    }),
    ("speed", |editor, expected| {
        let speed = &mut expected.sfx[0].speed;
        *speed = *speed % 255 + 1;
        editor.sfx_speed((*speed).into());
    }),
    ("channel", |editor, expected| {
        let channel = &mut expected.music[0].channels[2];
        let slot = if *channel == Some(40) { 41 } else { 40 };
        *channel = Some(slot);
        editor.music_channel(2, slot.into());
    }),
    ("channel turned off", |editor, expected| {
        expected.music[0].channels[2] = None;
        editor.music_channel(2, -1);
    }),
    ("loop start", |editor, expected| {
        let on = &mut expected.music[0].loop_start;
        *on = !*on;
        editor.music_flow(Flow::LoopStart, *on);
    }),
    ("loop back", |editor, expected| {
        let on = &mut expected.music[0].loop_back;
        *on = !*on;
        editor.music_flow(Flow::LoopBack, *on);
    }),
    ("stop at the end", |editor, expected| {
        let on = &mut expected.music[0].stop_at_end;
        *on = !*on;
        editor.music_flow(Flow::Stop, *on);
    }),
    // Sprite 1 is the selected one, so its pixels start at (8, 0) of the sheet.
    ("sprite stroke that draws", |editor, expected| {
        let color = (expected.sprites.get(8, 2) + 1) % 16;
        editor.sprite_color(color.into());
        editor.sprite_down(0, 2);
        editor.sprite_move(3, 2);
        editor.sprite_up();
        for x in 8..12 {
            expected.sprites.set(x, 2, color);
        }
    }),
    ("sprite stroke that erases", |editor, expected| {
        editor.sprite_tool(Tool::Erase);
        editor.sprite_down(0, 2);
        editor.sprite_move(3, 2);
        editor.sprite_up();
        for x in 8..12 {
            expected.sprites.set(x, 2, 0);
        }
    }),
    ("sprite fill", |editor, expected| {
        let color = (expected.sprites.get(8, 0) + 1) % 16;
        editor.sprite_color(color.into());
        editor.sprite_tool(Tool::Fill);
        editor.sprite_down(0, 0);
        editor.sprite_up();
        let sheet = &expected.sprites;
        for (x, y) in draw::flood((8, 8), (0, 0), |(x, y)| sheet.get(8 + x, y)) {
            expected.sprites.set(8 + x, y, color);
        }
    }),
    ("sprite paste", |editor, expected| {
        let text = clipboard::encode(&ClipboardPayload::Sprite {
            w: 8,
            h: 8,
            pixels: vec![12; 64],
            flags: vec![0b10],
        });
        editor.paste(Tab::Sprites, text.as_bytes()).unwrap();
        for i in 0..64 {
            expected.sprites.set(8 + i % 8, i / 8, 12);
        }
        expected.sprites.flags[1] = 0b10;
    }),
    ("SFX paste", |editor, expected| {
        let mut sfx = Sfx::default();
        sfx.notes[0] = [30, 1, 5, 0].into();
        let text = clipboard::encode(&ClipboardPayload::Sfx {
            slot: 0,
            sfx: sfx.clone(),
        });
        editor.paste(Tab::Sfx, text.as_bytes()).unwrap();
        expected.sfx[0] = sfx;
    }),
    ("flag", |editor, expected| {
        let on = expected.sprites.flags(1) & 0b1000 == 0;
        editor.flag(3, on);
        expected.sprites.set_flag(1, 3, on);
    }),
    // The brushes are sprites far from the ones that the full document has on its map.
    ("map stroke that draws", |editor, expected| {
        editor.select(8, 12, 1);
        editor.map_down(5, 6);
        editor.map_move(7, 6);
        editor.map_up();
        for x in 5..=7 {
            expected.map.set(x, 6, 200);
        }
    }),
    ("map stroke that erases", |editor, expected| {
        editor.map_tool(Tool::Erase);
        editor.map_down(5, 6);
        editor.map_move(7, 6);
        editor.map_up();
        for x in 5..=7 {
            expected.map.set(x, 6, 0);
        }
    }),
    ("map fill", |editor, expected| {
        editor.select(8, 12, 2);
        editor.map_tool(Tool::Fill);
        editor.map_down(1, 1);
        editor.map_up();
        let map = &expected.map;
        let size = (MAP_W as i32, MAP_H as i32);
        for (x, y) in draw::flood(size, (1, 1), |(x, y)| map.get(x, y)) {
            let brush = [[200, 201], [216, 217]];
            let tile = brush[(y - 1).rem_euclid(2) as usize][(x - 1).rem_euclid(2) as usize];
            expected.map.set(x, y, tile);
        }
    }),
];

/// What entering a pitch with an instrument should make of a note.
fn enter(note: &mut Note, pitch: u8, instrument: u8) {
    note.pitch = pitch;
    note.wave = instrument;
    if note.volume == 0 {
        note.volume = 5;
    }
}

/// The name, file and assets of each example.
fn examples() -> Vec<(String, Vec<u8>, Assets)> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples");
    let examples: Vec<_> = fs::read_dir(root)
        .unwrap()
        .filter_map(|entry| {
            let path = entry.unwrap().path().join("assets.pixel8.json");
            let bytes = fs::read(&path).ok()?;
            let assets = project::decode_assets(&bytes).unwrap();
            Some((path.display().to_string(), bytes, assets))
        })
        .collect();
    assert!(examples.len() >= 6, "found {} examples", examples.len());
    examples
}

/// A document in which every field of every asset has a value other than its default. The sheet
/// and the map are in small areas of one value, for the fills to stay inside.
fn full() -> Assets {
    let areas = |width: usize, height: usize| {
        (0..width * height)
            .map(|i| ((i % width / 4 + i / width / 4) % 7 + 1) as u8)
            .collect()
    };
    let sfx = Sfx {
        notes: std::array::from_fn(|step| Note {
            pitch: step as u8 + 1,
            wave: 8 + step as u8 % 8,
            volume: 3,
            effect: step as u8 % 7 + 1,
        }),
        speed: 7,
        loop_start: 4,
        loop_end: 20,
        noiz: true,
        buzz: true,
        detune: 1,
        reverb: 2,
        dampen: 1,
        custom_wave: Some(CustomWave {
            samples: std::array::from_fn(|i| i as i8 - 16),
            bass: true,
        }),
    };
    let pattern = MusicPattern {
        channels: [Some(1); CHANNELS],
        loop_back: true,
        loop_start: true,
        stop_at_end: true,
    };
    Assets {
        meta: Metadata {
            name: "Full".to_string(),
            author: "Somebody".to_string(),
            version: "2.3.4".to_string(),
        },
        sprites: SpriteSheet {
            pixels: areas(SHEET_W, SHEET_H),
            flags: vec![0b0101_0101; SPRITE_COUNT],
        },
        map: MapData {
            tiles: areas(MAP_W, MAP_H),
        },
        sfx: vec![sfx; SFX_COUNT],
        music: vec![pattern; MUSIC_COUNT],
        label: Some(vec![9; SHEET_W * SHEET_H]),
    }
}

/// The name of the document that `full` makes.
const FULL: &str = "the full document";

/// How many random calls are made.
const ROUNDS: u32 = 12_000;

/// A xorshift generator, so that each run makes the same calls.
struct Random(u64);

impl Random {
    fn below(&mut self, bound: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % bound.max(1)
    }

    /// Usually a value that means something, sometimes an extreme one.
    fn argument(&mut self) -> i32 {
        match self.below(10) {
            0 => i32::MIN,
            1 => i32::MAX,
            2 => self.below(u64::MAX) as i32,
            3 => self.below(300) as i32 - 100,
            4..=6 => self.below(70) as i32 - 2,
            _ => self.below(10) as i32 - 1,
        }
    }

    fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[self.below(items.len() as u64) as usize]
    }
}

/// Stages bytes as the page does.
fn give(bytes: &[u8]) {
    let input = pixel8_edit_input(bytes.len() as u32);
    // SAFETY: `input` has just made room for `bytes.len()` bytes at this address.
    unsafe { input.copy_from_nonoverlapping(bytes.as_ptr(), bytes.len()) };
}

fn output() -> Vec<u8> {
    let (ptr, len) = (pixel8_edit_output_ptr(), pixel8_edit_output_len());
    // SAFETY: the output stays in place until the next call that fills it, and it is copied
    // before any other call.
    unsafe { slice::from_raw_parts(ptr, len as usize) }.to_vec()
}

/// The names in a source text that start as the ones of the exports do.
fn export_names(text: &str) -> BTreeSet<String> {
    text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .filter(|word| word.starts_with("pixel8_edit_"))
        .map(str::to_owned)
        .collect()
}

/// A document with something on each tab.
fn sample() -> Assets {
    let mut assets = Assets::default();
    assets.sprites.set(8, 0, 3);
    assets.sprites.set_flag(1, 0, true);
    assets.map.set(0, 0, 1);
    assets.sfx[0].notes[0] = [33, 3, 5, 0].into();
    assets.music[0].channels[0] = Some(0);
    assets
}

/// A document as a hand-edited file can describe it, with values out of range.
fn hostile() -> Assets {
    let mut assets = sample();
    assets.sfx[0].speed = 0;
    assets.sfx[0].loop_end = 200;
    assets.sfx[0].notes = [[90, 200, 255, 99].into(); SFX_LEN];
    assets.sfx[1].loop_start = 255;
    assets.sfx[1].reverb = 7;
    assets.music[0].channels = [Some(200), Some(64), Some(1), None];
    assets.music[0].loop_back = true;
    assets
}

fn cart_png() -> Vec<u8> {
    cart::encode(&Cart {
        wasm: b"\0asm\x01\0\0\0".to_vec(),
        assets: sample(),
        source: None,
    })
    .unwrap()
}

/// A PNG of empty chunks that claim the given lengths.
fn png(chunks: &[([u8; 4], u32)]) -> Vec<u8> {
    let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
    for (kind, length) in chunks {
        png.extend(length.to_be_bytes());
        png.extend(kind);
        png.extend([0; 4]);
    }
    png
}

/// A PNG whose header describes an 8-bit RGBA picture of the given size, with no pixels.
fn png_with_header(width: u32, height: u32) -> Vec<u8> {
    let mut png = png(&[]);
    png.extend(13u32.to_be_bytes());
    png.extend(*b"IHDR");
    png.extend(width.to_be_bytes());
    png.extend(height.to_be_bytes());
    png.extend([8, 6, 0, 0, 0]);
    png.extend([0; 4]);
    png
}

/// A small PICO-8 cart as text.
const P8: &str = "pico-8 cartridge // http://www.pico-8.com\nversion 41\n__gfx__\n0a\n";
