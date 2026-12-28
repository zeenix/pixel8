#!/usr/bin/env bash
# Export every example cart to a shareable PNG, ready to drop onto a handheld's SD card.
#
# Each cart PNG is what the pixel8 player loads directly, so the output directory mirrors the
# handheld bundle's pixel8/carts folder and can be copied straight onto the device:
#
#   ./scripts/build-example-carts.sh [output-dir]   # defaults to dist/handheld/pixel8/carts
set -euo pipefail

out="${1:-dist/handheld/pixel8/carts}"
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$out"
# What cargo says about the builds.
messages="$(mktemp)"
trap 'rm -f "$messages"' EXIT

# pixel8 export needs no audio, so build the smaller no-default-features exporter.
# A debug build suffices: the exporter only drives the carts' own --release wasm
# builds, so its opt level doesn't change the exported PNGs — and it compiles faster.
echo "building the pixel8 exporter..."
cargo build -p pixel8-console --no-default-features
pixel8="$root/target/debug/pixel8"

for manifest in "$root"/examples/*/Cargo.toml; do
  ex=$(basename "$(dirname "$manifest")")
  echo "exporting $ex..."
  "$pixel8" export "$root/examples/$ex" "$out/$ex.png"
  # The export has built the cart, so cargo only lists what is in it.
  (
    cd "$root/examples/$ex"
    cargo build --quiet --release --target wasm32-unknown-unknown \
      --message-format=json-render-diagnostics
  ) >>"$messages"
done

texts="$("$root/scripts/license-texts.sh" wasm32-unknown-unknown <"$messages")"
cat >"$out/licenses.txt" <<EOF
Licenses of the example carts

The carts are examples from Pixel8, https://github.com/zeenix/pixel8, and are under the MIT license.

They also contain the SDK of Pixel8, which has the same license, and software from other projects,
which has its own licenses. All license texts follow, each below the names of the carts and
libraries that it applies to.
$texts
EOF

echo "exported example carts to $out:"
ls -la "$out"
