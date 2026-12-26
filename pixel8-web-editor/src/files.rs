//! Reading the files the editor opens.

use pixel8_runtime::{assets::Assets, cart, pico8, project};

/// The assets in a file, told apart by its content, or why they cannot be read.
pub(crate) fn parse(bytes: &[u8]) -> Result<(Assets, Format), String> {
    if cart::is_cart(bytes) {
        let cart = cart::decode(bytes).map_err(|e| format!("This cart cannot be read: {e:#}."))?;
        return Ok((cart.assets, Format::Cart));
    }
    if bytes.trim_ascii_start().starts_with(b"{") {
        let assets = project::decode_assets(bytes)
            .map_err(|e| format!("This asset file cannot be read: {e:#}."))?;
        return Ok((assets, Format::Json));
    }
    let assets = pico8::parse_bytes(bytes).map_err(|_| {
        if bytes.starts_with(b"\x89PNG") {
            "This picture has no cart in it. Apps that send pictures can remove the cart, so have \
             it sent as a file."
        } else {
            "This is not an asset file or a cart."
        }
    })?;
    Ok((assets, Format::Pico8))
}

/// The kind of file a document came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Format {
    /// An `assets.pixel8.json` file.
    Json = 1,
    /// A Pixel8 cart PNG.
    Cart = 2,
    /// A PICO-8 cart, as `.p8` text or `.p8.png`.
    Pico8 = 3,
}
