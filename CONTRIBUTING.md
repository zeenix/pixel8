# Contributing to Pixel8

We welcome contribution from everyone in the form of suggestions, bug reports, pull requests, and
feedback. This document gives some guidance if you are thinking of helping us.

## Submitting bug reports and feature requests

You can create issues [here](https://github.com/zeenix/pixel8/issues/new). When reporting a bug or
asking for help, please include enough details so that the people helping you can reproduce the
behavior you are seeing.

When making a feature request, please make it clear what problem you intend to solve with the
feature, any ideas for how Pixel8 could support solving that problem, any possible alternatives, and
any disadvantages.

## Submitting Pull Requests

Same rules apply here as for bug reports and feature requests. Plus:

* We prefer atomic commits. Please read
  [this excellent blog post](https://www.aleksandrhovhannisyan.com/blog/atomic-git-commits/) for
  more information, including the rationale.
* Please try your best to follow [these guidelines](https://wiki.gnome.org/Git/CommitMessages) for
  commit messages.
* Add details to each commit about the changes it contains. PR description is for summarizing the
  overall changes in the PR, while commit logs are for describing the specific changes of the
  commit in question.
* When addressing review comments, fix the existing commits in the PR (rather than adding additional
  commits) and force push (as in `git push -f`) to your branch. You may find
  [`git-absorb`](https://github.com/tummychow/git-absorb) and
  [`git-revise`](https://github.com/mystor/git-revise) extremely useful, especially if you're not
  very familiar with interactive rebasing and modifying commits in git.

### Code layout

Within a module, order items top-down, [as rustls does](https://github.com/rustls/rustls/blob/main/CONTRIBUTING.md#top-down-ordering-within-modules):
items depend on items defined *below* them, not above. In practice: the
public API sits near the top of the file, private helpers below the code
that calls them, simple `const`s below their users, and `#[cfg(test)] mod
tests` at the very bottom.

### Commit message emoji prefix

Commit subjects are prefixed with a single [gitmoji](https://gitmoji.dev/) emoji that categorizes
the change (`🐛` for a bug fix, `✨` for a new feature, `📝` for docs, `♻️` for a refactor, and so
on). The subject then reads as a normal sentence after the emoji:

```text
🐛 Stop the synth clipping when two channels peak together
✨ Add a map editor flood-fill tool
📝 Document the cart PNG chunk layout
```

A few rules to keep the prefixes consistent:

* The emoji **must** come from the curated [gitmoji](https://gitmoji.dev/) set, copied verbatim —
  including any [U+FE0F variation selector](https://emojipedia.org/variation-selector-16) (e.g.
  `♻️`, `⚡️`). Do not type the emoji from memory or strip the variation selector.
* Use exactly **one space** between the emoji and the rest of the subject.

The easiest way to get this right is to let a tool insert the emoji for you. We use
[gimoji](https://github.com/zeenix/gimoji): run `gimoji --init` once to install its
`prepare-commit-msg` hook, and it will prompt you to pick an emoji from the set on every commit. You
can also browse the set in the web picker at <https://zeenix.github.io/gimoji/>.

CI lints the commit messages of every pull request with [commitlint](https://commitlint.js.org/)
and gimoji's shared configuration. The picker and CI both use
[gimoji's list](https://github.com/zeenix/gimoji/blob/main/emojis.json), which includes a few extra
emoji. Stick to the gitmoji set above even if CI accepts another emoji. CI also rejects a subject
longer than 72 characters, the emoji included (commitlint counts most of them as two characters),
and a body line longer than 74 characters, unless the line contains a URL.

### Legal Notice

When contributing to this project, you **implicitly** declare that you:

* have authored 100% of the content.
* have the necessary rights to the content.
* agree to providing the content under the terms in the [License section](README.md#license) of the
  README: [MIT](pixel8/LICENSE) for the SDK in `pixel8/`, the example carts in `examples/` and the
  code samples in `book/`, and [GPL-3.0-or-later](LICENSE) with the
  [exception for generated files](GPL-EXCEPTION.md) for everything else.

## Running the test suite

We encourage you to check that the test suite passes locally before submitting a pull request with
your changes. If anything does not pass, typically it will be easier to iterate and fix it locally
than waiting for the CI servers to run tests for you.

Building and testing needs the `wasm32-unknown-unknown` target (the cart-build tests compile carts
for it) and, on Linux, the ALSA headers (for the cpal audio used by the console and the windowed
player):

```sh
rustup target add wasm32-unknown-unknown
sudo apt install libasound2-dev   # debian/ubuntu
sudo dnf install alsa-lib-devel   # fedora
```

The tests run headlessly with no display or audio device, so `cargo test --workspace` just works.

Also please ensure that code is formatted correctly. `.rustfmt.toml` uses nightly-only options, so
formatting runs on nightly:

```sh
cargo +nightly fmt --all
```

and clippy doesn't see anything wrong with the code:

```sh
cargo clippy --workspace --all-targets -- -D warnings
```

Please note that there are times when clippy is wrong and you know what you are doing. In such
cases, it's acceptable to tell clippy to
[ignore the specific error or warning in the code](https://github.com/rust-lang/rust-clippy#allowingdenying-lints).

If you intend to contribute often or think that's very likely, we recommend you setup the following
git hooks:

* Pre-commit hook that goes in the `.git/hooks/pre-commit` file:

  ```sh
  if ! which rustup &> /dev/null; then
      curl https://sh.rustup.rs -sSf  | sh -s -- -y
      export PATH=$PATH:$HOME/.cargo/bin
      if ! which rustup &> /dev/null; then
          echo "Failed to install rustup"
      fi
  fi

  if ! rustup component list --toolchain nightly|grep 'rustfmt-preview.*(installed)' &> /dev/null; then
      echo "Installing nightly rustfmt.."
      rustup component add rustfmt-preview --toolchain nightly
      echo "rustfmt installed."
  fi

  echo "--Checking style--"
  cargo +nightly fmt --all -- --check
  if test $? != 0; then
      echo "--Checking style fail--"
      echo "Please fix the above issues, either manually or by running: cargo +nightly fmt --all"

      exit -1
  else
      echo "--All very stylish 😎--"
  fi
  ```

* Pre-push hook that goes in the `.git/hooks/pre-push` file:

  ```sh
  if ! which rustup &> /dev/null; then
      curl https://sh.rustup.rs -sSf  | sh -s -- -y
      export PATH=$PATH:$HOME/.cargo/bin
      if ! which rustup &> /dev/null; then
          echo "Failed to install rustup"
      fi
  fi

  if ! rustup component list --toolchain stable|grep 'clippy.*(installed)' &> /dev/null; then
      echo "Installing clippy.."
      rustup component add clippy
      echo "clippy installed."
  fi

  echo "--Analysing code 🔍--"
  cargo clippy --workspace --all-targets -- -D warnings
  if test $? != 0; then
      echo "--Issues with code. See warnings/errors above--"

      exit -1
  else
      echo "--Code looks good 👍--"
  fi
  ```

## Conduct

We follow the [Rust Code of Conduct](https://www.rust-lang.org/conduct.html). For escalation or
moderation issues please contact Zeeshan (zeeshanak@gnome.org) instead of the Rust moderation team.
