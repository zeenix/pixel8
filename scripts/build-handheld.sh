#!/usr/bin/env bash
# Build pixel8-player for ARM handhelds (PowKiddy / Anbernic running ArkOS / ROCKNIX / etc.).
#
# The binaries are fully-static musl builds (KMS/evdev/ALSA, no SDL, no glibc), so there is no
# toolchain to install beyond rustup + the two targets: no zig, no Docker, no cross-gcc. The
# launcher picks armhf vs aarch64 by the device's userland arch.
#
#   ./scripts/build-handheld.sh [output-dir]
set -euo pipefail

out="${1:-dist/handheld}"
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$out/pixel8/carts"
# What cargo says about the builds.
messages="$(mktemp)"
trap 'rm -f "$messages"' EXIT

build_arch() {
  local rust_target="$1" suffix="$2"
  rustup target add "$rust_target" >/dev/null 2>&1 || true
  echo "building pixel8-player for $rust_target..."
  cargo build --release -p pixel8-player --no-default-features --features kms \
    --target "$rust_target" --message-format=json-render-diagnostics >>"$messages"
  cp "$root/target/$rust_target/release/pixel8-player" "$out/pixel8/pixel8-player.$suffix"
  echo "  -> pixel8-player.$suffix ($(file -b "$out/pixel8/pixel8-player.$suffix" | cut -d, -f1,2))"
}

build_arch armv7-unknown-linux-musleabihf armhf
build_arch aarch64-unknown-linux-musl aarch64

cp "$root/scripts/Pixel8.sh" "$out/Pixel8.sh"
chmod +x "$out/Pixel8.sh" "$out/pixel8/"pixel8-player.*

texts="$(
  "$root/scripts/license-texts.sh" armv7-unknown-linux-musleabihf aarch64-unknown-linux-musl \
    <"$messages"
)"
cat >"$out/pixel8/licenses.txt" <<EOF
Licenses of the Pixel8 player for handhelds

The player is a part of Pixel8. It is free software under the GNU General Public License, version 3
or any later version. Its source code is at https://github.com/zeenix/pixel8.

The player also contains software from other projects, which has its own licenses. All license texts
follow, each below the names of the parts of the player that it applies to.
$texts
EOF

echo "built $out:"
ls -la "$out" "$out/pixel8"
