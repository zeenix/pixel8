# The Pixel8 Book

A hands-on tutorial for Pixel8, built with [mdBook](https://rust-lang.github.io/mdBook/)
and published to <https://zeenix.github.io/pixel8/> by
[`.github/workflows/deploy-site.yml`](../.github/workflows/deploy-site.yml)
on every push to `main`.

## Building locally

For the book alone, with live reload:

```sh
cargo install mdbook
mdbook serve book        # from the repo root
```

Chapters embed the example carts as `<iframe src="play/....html">` and the
editor screenshots as `shots/*.png`, and link to the web editor as
`editor/index.html`. The site build puts all of these next to the book, so in
a book-only preview the frames and screenshots are empty and that link is
dead. To build and preview the full site — book, web editor, playable carts,
screenshots, shelf and all — use the same script the deploy workflow runs:

```sh
./scripts/build-site.sh site
python3 -m http.server -d site
```

When adding an example cart to the book, add it to the cart list in
`scripts/build-site.sh` and to the shelf in `scripts/build-index.sh`.

## License

The code samples in the book are under the [MIT license](../pixel8/LICENSE),
because readers copy them into their carts. The rest of the book is under
[GPL-3.0-or-later](../LICENSE), like most of the repository.
