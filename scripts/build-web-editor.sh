#!/usr/bin/env bash
# Build the web editor into one self-contained page: compile its core (the
# pixel8-web-editor crate) to wasm, then inline that, the styles and the
# scripts of pixel8-web-editor/web into <out-dir>/index.html. The page loads
# nothing else, so any static host serves it, and it opens as a local file:
#
#   ./scripts/build-web-editor.sh site/editor
#   python3 -m http.server -d site/editor
#
# Requires the wasm32-unknown-unknown target.
set -euo pipefail

out="${1:?usage: build-web-editor.sh <out-dir>}"
# Resolve the output dir against the caller's cwd before moving to the repo
# root, where the paths below start.
case "$out" in /*) ;; *) out="$(pwd)/$out" ;; esac
cd "$(dirname "$0")/.."

web=pixel8-web-editor/web
wasm="${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/web-release/pixel8_web_editor.wasm"

fail() {
  echo "build-web-editor.sh: $*" >&2
  exit 1
}

need() {
  [ -s "$1" ] || fail "$1 is missing or empty"
}

# Print a style sheet or script as an element of the page.
inline() {
  local tag="$1" file="$web/$2"
  need "$file"
  if grep -qi "</$tag" "$file"; then
    fail "$file contains </$tag, which would end its element early"
  fi
  echo "<$tag>"
  cat "$file"
  echo "</$tag>"
}

need "$web/index.html"
cargo build -p pixel8-web-editor --target wasm32-unknown-unknown --profile web-release
need "$wasm"

mkdir -p "$out"
page="$out/index.html"
trap 'rm -f "$page.part"' EXIT

# Copy the page line by line, and put the files in where it refers to them.
styles=0 scripts=0 cores=0
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    *'<link rel="stylesheet" href="'*)
      name="${line#*href=\"}"
      inline style "${name%%\"*}"
      styles=$((styles + 1))
      ;;
    *'<script src="'*)
      name="${line#*src=\"}"
      inline script "${name%%\"*}"
      scripts=$((scripts + 1))
      ;;
    '<script id="core" type="text/plain"></script>')
      printf '<script id="core" type="text/plain">'
      base64 <"$wasm" | tr -d '\n'
      echo '</script>'
      cores=$((cores + 1))
      ;;
    *) printf '%s\n' "$line" ;;
  esac
done <"$web/index.html" >"$page.part"

# Every script has to be in the page: one that index.html forgets would only
# show up as an error in the browser.
files=("$web"/*.js)
[ "$scripts" -eq "${#files[@]}" ] ||
  fail "$web/index.html has $scripts scripts, but there are ${#files[@]}"
[ "$styles" -eq 1 ] || fail "$web/index.html has $styles style sheets instead of 1"
[ "$cores" -eq 1 ] || fail "$web/index.html has $cores places for the wasm instead of 1"

mv "$page.part" "$page"
echo "wrote $page"
