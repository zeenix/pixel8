#!/usr/bin/env bash
# Print the license texts of everything in a program: its packages, the Rust standard library and,
# for musl targets, the C library. Reads what cargo says about the build from the standard input:
#
#   cargo build --target <target> --message-format=json | ./scripts/license-texts.sh <target>...
#
# Fails if a package has no license text.
set -euo pipefail
# License files can have names in upper or lower case, and not all packages have one.
shopt -s nocaseglob nullglob

fail() {
  echo "license-texts.sh: $*" >&2
  exit 1
}

[ $# -gt 0 ] || fail "usage: license-texts.sh <target>..."

# Cargo's messages have real paths, so this is one, too.
root="$(cd "$(dirname "$0")/.." && pwd -P)"
# The license texts that web exports also need, and those that only this script needs.
shared="$root/pixel8-console/src/webexport/licenses"
own="$root/scripts/licenses"

# Where the packages are. Cargo also compiles macros, build scripts and what these need, but for the
# host, so their files are not in the directory of a target.
targets="$(IFS='|' && echo "$*")"
packages="$(
  sed -nE "s#.*\"manifest_path\":\"([^\"]*)/Cargo\.toml\".*/($targets)/.*#\1#p" | sort -u
)"
[ -n "$packages" ] || fail "cargo did not name any packages for $*"

# Matches the license in a manifest if everyone can choose the Apache License. Its standard text is
# then all that has to be passed on.
offers_apache='^license = "([^"()]*( OR |/))?Apache-2\.0(( OR |/)[^"()]*)?"$'

# Print the name of a part of the program next to each file with a license or a notice for it.
part() {
  local name="$1" file
  shift
  for file in "$@"; do
    [[ -f "$file" && -s "$file" ]] || fail "there is no text in $file"
    printf '%s\t%s\n' "$name" "$file"
  done
}

{
  while IFS= read -r dir; do
    name="${dir##*/}"
    copy="$own/${name%-[0-9]*}.txt"
    licenses=("$dir"/{licen[cs]e,unlicense,copying}*)
    # Pixel8's own packages are directly in the root directory or in `examples`. Cargo can keep
    # those of other projects further down, for example in `vendor`.
    if [[ "$dir" =~ ^"$root"/pixel8-[^/]+$ ]]; then
      # Do not use the link to this file in the package: in a checkout without symbolic links, that
      # is a text file with only the path in it.
      licenses=("$root/LICENSE")
    elif [ ${#licenses[@]} -eq 0 ]; then
      if [[ "$dir" =~ ^"$root"/examples/[^/]+$ ]]; then
        licenses=("$root/examples/LICENSE")
      elif [ -f "$copy" ]; then
        licenses=("$copy")
      elif grep -qE "$offers_apache" "$dir/Cargo.toml"; then
        licenses=("$shared/Apache-2.0.txt")
      else
        fail "$name comes without its license text. Put a copy into ${copy#"$root/"}"
      fi
    fi
    part "$name" "${licenses[@]}" "$dir"/{copyright,notice}*
  done <<<"$packages"

  # Cargo does not mention what comes compiled with the toolchain. The crates from other projects in
  # the standard library offer the Apache License, too, or do not ask for a notice.
  part "The Rust standard library" \
    "$shared"/{Apache-2.0,Unicode-3.0,compiler-builtins,libm,libm-notices}.txt
  if [[ "$*" == *-musl* ]]; then
    # These texts are from musl 1.2.5, the version in Rust 1.101.
    part "The C library musl" "$own"/{musl,musl-notices}.txt
    part "The library libunwind of LLVM" "$own/libunwind.txt"
  fi
} | LC_ALL=C awk -F '\t' '
  # Print each text once, with the names of all parts that have it. Texts that differ only in
  # whitespace are the same.
  {
    text = ""
    while ((getline line < $2) > 0) text = text line "\n"
    close($2)
    key = text
    gsub(/[ \t\r\n]+/, "", key)
    if (!(key in names)) {
      keys[++count] = key
      texts[key] = text
      names[key] = $1
    } else if (last[key] != $1) {
      names[key] = names[key] ", " $1
    }
    last[key] = $1
  }
  END {
    for (i = 1; i <= count; i++) {
      print "\n================================================================================"
      print names[keys[i]] "\n\n" texts[keys[i]]
    }
  }
'
