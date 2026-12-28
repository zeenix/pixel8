// License: GPL-3.0-or-later, with an exception for what Pixel8 copies into the files that it
// generates. See https://github.com/zeenix/pixel8/blob/main/GPL-EXCEPTION.md.

//! The license texts in web exports.
//!
//! The browser player in a web export contains the SDK, the Rust standard library and other
//! libraries. Most of their licenses ask everyone who passes these on to pass on the license text,
//! too. This module collects the texts from the packages that cargo built the player from.

use super::files;
use anyhow::{bail, Context, Result};
use serde_json::Value;
use std::{collections::BTreeMap, fs, path::Path};

/// Makes sure that the player in `web_crate_dir` has the GPL exception that [`html_comment`] names.
///
/// The exception applies to the versions of Pixel8 that have it in their source tree. Pixel8 0.2.1
/// and older versions do not.
pub fn check_exception(web_crate_dir: &Path) -> Result<()> {
    if !web_crate_dir.join("../GPL-EXCEPTION.md").is_file() {
        bail!(
            "the web player in {} is too old: its version of Pixel8 has no GPL exception for web \
             exports. Update that source tree, or set PIXEL8_WEB to the pixel8-web directory of a \
             newer one",
            web_crate_dir.display()
        );
    }
    Ok(())
}

/// The licenses of everything in the browser player, as an HTML comment.
///
/// `artifacts` are cargo's messages about the crates that it compiled when it built the player.
/// Fails if none of these crates is in the player, or if their packages cannot be read.
pub fn html_comment(artifacts: &[Value]) -> Result<String> {
    let mut libraries = libraries(artifacts)?;
    if libraries.is_empty() {
        bail!("cargo did not say which libraries are in the web player");
    }
    libraries.push(standard_library());

    let mut comment = INTRO.to_string();
    for library in &libraries {
        comment += &format!("\n- {}", library.summary());
    }
    for (titles, text) in distinct_texts(&libraries) {
        let titles = titles.join(", ");
        comment += &format!("\n\n{RULE}\n{titles}\n\n{}", text.trim_end());
    }

    // Most of this comes from other people's packages, so it must not be able to end the comment.
    let comment = comment.replace("-->", "-- >").replace("--!>", "--! >");
    Ok(format!("<!--\n{comment}\n-->\n"))
}

/// A library in the player.
struct Library {
    name: String,
    /// Its version, if its manifest has one. The manifest of the SDK leaves it to the workspace.
    version: Option<String>,
    /// Its license as an SPDX expression, if its manifest has one.
    license: Option<String>,
    repository: Option<String>,
    /// The license texts and the other notices that it comes with.
    texts: Vec<String>,
}

impl Library {
    /// The library in the package with the manifest at `path`.
    fn from_manifest(path: &Path) -> Result<Self> {
        let manifest = read(path)?;
        let name = package_field(&manifest, "name")
            .with_context(|| format!("no package name in {}", path.display()))?;
        let license = package_field(&manifest, "license");
        let dir = path.parent().unwrap_or(path);
        let mut texts = read_files(dir, &LICENSE_FILES)?;
        if texts.is_empty() {
            let offers_apache = license.as_deref().is_some_and(offers_apache);
            let text = if offers_apache {
                APACHE_LICENSE
            } else {
                NO_LICENSE
            };
            texts.push(text.to_string());
        }
        texts.extend(read_files(dir, &NOTICE_FILES)?);
        Ok(Self {
            name,
            version: package_field(&manifest, "version"),
            license,
            repository: package_field(&manifest, "repository"),
            texts,
        })
    }

    /// Its name and version.
    fn title(&self) -> String {
        match &self.version {
            Some(version) => format!("{} {version}", self.name),
            None => self.name.clone(),
        }
    }

    /// Its line in the list of libraries.
    fn summary(&self) -> String {
        let mut summary = self.title();
        if let Some(license) = &self.license {
            summary += &format!(" ({license})");
        }
        if let Some(repository) = &self.repository {
            summary += &format!(", {repository}");
        }
        summary
    }
}

/// The libraries in the player, in the same order each time.
fn libraries(artifacts: &[Value]) -> Result<Vec<Library>> {
    let packages: BTreeMap<&str, &Path> = artifacts
        .iter()
        .filter(|artifact| is_in_player(artifact))
        .filter_map(|artifact| {
            let manifest_path = Path::new(artifact["manifest_path"].as_str()?);
            Some((artifact["package_id"].as_str()?, manifest_path))
        })
        .collect();
    let mut libraries = Vec::new();
    for manifest_path in packages.values() {
        let library = Library::from_manifest(manifest_path)?;
        if !PIXEL8_PACKAGES.contains(&library.name.as_str()) {
            libraries.push(library);
        }
    }
    Ok(libraries)
}

/// The packages in the player that are Pixel8 itself. [`INTRO`] has their license.
const PIXEL8_PACKAGES: [&str; 2] = ["pixel8-runtime", "pixel8-web"];

/// Whether a crate is in the player. Cargo also compiles build scripts, macros and what these need,
/// but for the host.
fn is_in_player(artifact: &Value) -> bool {
    // Everything that cargo builds for a target goes into a directory with the target's name.
    files(artifact).any(|file| {
        file.components()
            .any(|part| part.as_os_str() == "wasm32-unknown-unknown")
    })
}

/// The Rust standard library, which cargo does not mention: it comes compiled with the toolchain.
///
/// The texts are for the parts of it that the player uses. The toolchain has the notices for the
/// whole library in `share/doc/rust/COPYRIGHT-library.html`, but with more than 2 MB, that file is
/// too big for a web page.
fn standard_library() -> Library {
    let texts = [
        // Most of the library, and the crates from other projects in it, such as `dlmalloc`.
        APACHE_LICENSE,
        // The tables in `core::unicode`.
        UNICODE_LICENSE,
        // The basic operations that the compiler needs, such as 128-bit divisions.
        COMPILER_BUILTINS_LICENSE,
        // The mathematical functions in `compiler_builtins`. The license of `libm` only names the
        // authors of some parts and leaves their notices in the source files. `LIBM_NOTICES` has
        // copies of these from Rust 1.88, the oldest version that can build the player, to 1.101.
        LIBM_LICENSE,
        LIBM_NOTICES,
    ];
    Library {
        name: "The Rust standard library".to_string(),
        version: None,
        license: Some("MIT OR Apache-2.0, and other licenses for some parts".to_string()),
        repository: Some("https://www.rust-lang.org/policies/licenses".to_string()),
        texts: texts.map(String::from).into(),
    }
}

/// Each text once, with the titles of the libraries that come with it. Texts that differ only in
/// whitespace are the same.
fn distinct_texts(libraries: &[Library]) -> Vec<(Vec<String>, &str)> {
    let mut distinct: Vec<(Vec<String>, &str)> = Vec::new();
    for library in libraries {
        let title = library.title();
        for text in &library.texts {
            let same = distinct
                .iter_mut()
                .find(|(_, other)| other.split_whitespace().eq(text.split_whitespace()));
            match same {
                // Some libraries have the same text in two files.
                Some((titles, _)) if titles.contains(&title) => {}
                Some((titles, _)) => titles.push(title.clone()),
                None => distinct.push((vec![title.clone()], text)),
            }
        }
    }
    distinct
}

/// The texts of the files in `dir` whose names start with one of `names`, in any case. Skips files
/// without any text.
fn read_files(dir: &Path, names: &[&str]) -> Result<Vec<String>> {
    let reading = || format!("reading {}", dir.display());
    let mut paths = Vec::new();
    for entry in fs::read_dir(dir).with_context(reading)? {
        let entry = entry.with_context(reading)?;
        let name = entry.file_name().to_string_lossy().to_ascii_uppercase();
        let path = entry.path();
        if names.iter().any(|start| name.starts_with(start)) && path.is_file() {
            paths.push(path);
        }
    }
    paths.sort();
    let mut texts = Vec::new();
    for path in paths {
        let text = read(&path)?;
        if !text.trim().is_empty() {
            texts.push(text);
        }
    }
    Ok(texts)
}

/// What the names of files with license texts start with.
const LICENSE_FILES: [&str; 4] = ["LICENSE", "LICENCE", "UNLICENSE", "COPYING"];

/// What the names of files with other notices start with. Such a file can have only the names of
/// the authors, for example, so it does not replace a license text.
const NOTICE_FILES: [&str; 2] = ["COPYRIGHT", "NOTICE"];

/// The text of a file. Not all license files are in UTF-8.
fn read(path: &Path) -> Result<String> {
    let text = fs::read(path).with_context(|| format!("reading {}", path.display()))?;
    Ok(String::from_utf8_lossy(&text).into_owned())
}

/// A field of the `[package]` table in a manifest. Cargo puts each of these on a line of its own
/// when it publishes a package.
fn package_field(manifest: &str, field: &str) -> Option<String> {
    manifest
        .lines()
        .skip_while(|line| *line != "[package]")
        .skip(1)
        .take_while(|line| !line.starts_with('['))
        .find_map(|line| {
            let value = line.strip_prefix(field)?.trim_start().strip_prefix('=')?;
            Some(value.trim().trim_matches('"').to_string())
        })
}

/// Whether the Apache License 2.0 is one of the licenses that `license` lets everyone choose from.
/// Its standard text is then all that has to be passed on.
fn offers_apache(license: &str) -> bool {
    !license.contains(" AND ")
        && license
            .split(" OR ")
            .flat_map(|choice| choice.split('/'))
            .any(|choice| choice == "Apache-2.0")
}

const APACHE_LICENSE: &str = include_str!("licenses/Apache-2.0.txt");

const UNICODE_LICENSE: &str = include_str!("licenses/Unicode-3.0.txt");

const COMPILER_BUILTINS_LICENSE: &str = include_str!("licenses/compiler-builtins.txt");

const LIBM_LICENSE: &str = include_str!("licenses/libm.txt");

const LIBM_NOTICES: &str = include_str!("licenses/libm-notices.txt");

const NO_LICENSE: &str = "No license text in the package.";

const INTRO: &str = "\
This page contains a Pixel8 cart and the web player that runs it. The author of the
cart chooses the license of the page as a whole.

The player itself is a part of Pixel8, https://github.com/zeenix/pixel8. It is under
the GNU General Public License, version 3 or any later version, with an exception for
web exports: https://github.com/zeenix/pixel8/blob/main/GPL-EXCEPTION.md

The player also contains the libraries in this list. Their license texts follow. One
of them is pixel8, the SDK that carts are made with. The cart has its own copy of the
SDK, from the time when it was built. The same license text applies to this copy if
it is newer than the 0.2.1 release. The cart can contain other libraries, too, which
this list does not cover.
";

const RULE: &str =
    "================================================================================";

#[cfg(test)]
mod tests {
    use super::*;
    use crate::webexport::compiler_artifacts;
    use std::{path::PathBuf, process::Command};

    /// Every library in the real player has a license text. If this fails after an update of the
    /// dependencies, a library without one has to be dealt with here, before it gets into pages.
    #[test]
    fn player_libraries_have_license_texts() {
        let web_crate = Path::new(env!("CARGO_MANIFEST_DIR")).join("../pixel8-web");
        check_exception(&web_crate).unwrap();
        let check = Command::new(std::env::var("CARGO").unwrap_or_else(|_| "cargo".into()))
            .args([
                "check",
                "--target",
                "wasm32-unknown-unknown",
                "--message-format=json-render-diagnostics",
            ])
            .current_dir(&web_crate)
            // Cargo, which runs this test, can still hold the lock of the workspace's directory.
            .env("CARGO_TARGET_DIR", web_crate.join("../target/tests/player"))
            .env("CARGO_TERM_COLOR", "never")
            .output()
            .expect("cargo runs");
        assert!(
            check.status.success(),
            "checking the web player failed:\n{}",
            String::from_utf8_lossy(&check.stderr)
        );

        let libraries = libraries(&compiler_artifacts(&check.stdout)).unwrap();
        let names: Vec<&str> = libraries.iter().map(|l| l.name.as_str()).collect();
        for name in ["pixel8", "wasmi"] {
            assert!(names.contains(&name), "no {name} in {names:?}");
        }
        // Only macros need this one, and they run on the host.
        assert!(!names.contains(&"syn"), "{names:?}");
        for library in &libraries {
            let has_text = !library.texts.iter().any(|text| text == NO_LICENSE);
            assert!(has_text, "no license text for {}", library.summary());
        }
    }

    #[test]
    fn players_without_the_exception_are_refused() {
        let mut packages = Packages::new("old");
        packages.add("pixel8-web", "GPL-3.0-or-later", &[]);
        let web_crate = packages.dir.join("pixel8-web");
        let error = check_exception(&web_crate).unwrap_err().to_string();
        assert!(error.contains("PIXEL8_WEB"), "{error}");

        fs::write(packages.dir.join("GPL-EXCEPTION.md"), "").unwrap();
        check_exception(&web_crate).unwrap();
    }

    #[test]
    fn libraries_come_from_the_wasm_build() {
        let mut packages = Packages::new("wasm");
        packages.add("in_player", "MIT", &[("LICENSE", "text of in_player")]);
        packages.add("pixel8-runtime", "GPL-3.0-or-later", &[]);
        packages.add_for_host(
            "macro_helper",
            "MIT",
            &[("LICENSE", "text of macro_helper")],
        );

        let comment = packages.html_comment();
        assert!(comment.contains("- in_player 1.2.3 (MIT), https://example.com/in_player\n"));
        assert!(comment.contains("text of in_player"));
        assert!(!comment.contains("macro_helper"));
        assert!(!comment.contains("pixel8-runtime"));
        // Where the packages are on the author's computer is nobody else's business.
        assert!(!comment.contains(packages.dir.to_str().unwrap()));
    }

    #[test]
    fn standard_library_has_its_licenses() {
        let mut packages = Packages::new("std");
        packages.add("libm", "MIT", &[("LICENSE.txt", LIBM_LICENSE)]);

        let comment = packages.html_comment();
        assert!(comment.contains("\n- The Rust standard library (MIT OR Apache-2.0, and "));
        for (titles, text) in [
            ("The Rust standard library", APACHE_LICENSE),
            ("The Rust standard library", UNICODE_LICENSE),
            ("The Rust standard library", COMPILER_BUILTINS_LICENSE),
            ("libm 1.2.3, The Rust standard library", LIBM_LICENSE),
            ("The Rust standard library", LIBM_NOTICES),
        ] {
            let text = format!("\n{titles}\n\n{}\n", text.trim_end());
            assert!(comment.contains(&text), "{text}");
        }
    }

    #[test]
    fn all_license_files_count() {
        let mut packages = Packages::new("files");
        let files = [
            ("LICENSE-MIT", "the first"),
            ("license-apache.md", "the second"),
            ("NOTICE", "the third"),
            ("README.md", "not a license"),
        ];
        packages.add("many", "MIT OR Apache-2.0", &files);

        let comment = packages.html_comment();
        for (name, text) in files {
            assert_eq!(comment.contains(text), name != "README.md", "{name}");
        }
    }

    #[test]
    fn same_text_appears_once() {
        let mut packages = Packages::new("same");
        packages.add("a", "MIT", &[("LICENSE", "shared  text\n")]);
        let twice = [("LICENSE", "shared\ntext"), ("COPYING", "shared text")];
        packages.add("b", "MIT", &twice);

        let comment = packages.html_comment();
        assert!(comment.contains("\na 1.2.3, b 1.2.3\n\nshared  text\n"));
        assert!(!comment.contains("shared text"));
        assert!(!comment.contains("shared\ntext"));
    }

    #[test]
    fn apache_license_stands_in_for_a_missing_text() {
        for (license, stands_in) in [
            ("Apache-2.0", true),
            ("MIT/Apache-2.0", true),
            ("Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT", true),
            ("MIT", false),
            ("Apache-2.0 WITH LLVM-exception", false),
            ("(MIT OR Apache-2.0) AND Unicode-3.0", false),
        ] {
            let mut packages = Packages::new("apache");
            packages.add("bare", license, &[]);

            let comment = packages.html_comment();
            let no_text = format!("\nbare 1.2.3\n\n{NO_LICENSE}\n");
            assert_eq!(comment.contains(&no_text), !stands_in, "{license}");
            let title = "\nbare 1.2.3, The Rust standard library\n";
            assert_eq!(comment.contains(title), stands_in, "{license}");
        }
    }

    #[test]
    fn notices_do_not_replace_a_license_text() {
        let mut packages = Packages::new("notices");
        let files = [("LICENSE", " \n"), ("NOTICE", "Copyright The Authors")];
        packages.add("apache", "Apache-2.0", &files);
        packages.add("mit", "MIT", &files);

        let comment = packages.html_comment();
        assert!(comment.contains("\napache 1.2.3, The Rust standard library\n"));
        assert!(comment.contains(&format!("\nmit 1.2.3\n\n{NO_LICENSE}\n")));
        assert!(comment.contains("\napache 1.2.3, mit 1.2.3\n\nCopyright The Authors\n"));
    }

    #[test]
    fn libraries_cannot_end_the_comment() {
        let mut packages = Packages::new("hostile");
        packages.add(
            "hostile",
            "MIT --><script>",
            &[("LICENSE", "--><script>\n--!><script>\n---><script>")],
        );

        let comment = packages.html_comment();
        // One in the list, and three in the text.
        assert_eq!(comment.matches("<script>").count(), 4);
        let inside = comment
            .strip_prefix("<!--\n")
            .and_then(|comment| comment.strip_suffix("\n-->\n"))
            .unwrap();
        assert!(!inside.contains("-->"));
        assert!(!inside.contains("--!>"));
    }

    #[test]
    fn unknown_libraries_are_an_error() {
        assert!(html_comment(&[]).is_err());

        let mut packages = Packages::new("gone");
        packages.add("gone", "MIT", &[]);
        fs::remove_dir_all(&packages.dir).unwrap();
        assert!(html_comment(&packages.artifacts).is_err());
    }

    /// Packages in a temporary directory, and what cargo says when it compiles them.
    struct Packages {
        dir: PathBuf,
        artifacts: Vec<Value>,
    }

    impl Packages {
        fn new(test: &str) -> Self {
            let name = format!("pixel8_licenses_{test}_{}", std::process::id());
            let dir = std::env::temp_dir().join(name);
            let _ = fs::remove_dir_all(&dir);
            Self {
                dir,
                artifacts: Vec::new(),
            }
        }

        fn html_comment(&self) -> String {
            super::html_comment(&self.artifacts).unwrap()
        }

        fn add(&mut self, name: &str, license: &str, files: &[(&str, &str)]) {
            self.add_for(
                "target/wasm32-unknown-unknown/release",
                name,
                license,
                files,
            );
        }

        fn add_for_host(&mut self, name: &str, license: &str, files: &[(&str, &str)]) {
            self.add_for("target/release", name, license, files);
        }

        fn add_for(&mut self, out: &str, name: &str, license: &str, files: &[(&str, &str)]) {
            let package = self.dir.join(name);
            fs::create_dir_all(&package).unwrap();
            let manifest = format!(
                "[package]\nname = \"{name}\"\nversion = \"1.2.3\"\nlicense = \"{license}\"\n\
                 repository = \"https://example.com/{name}\"\n\n[dependencies]\n"
            );
            fs::write(package.join("Cargo.toml"), manifest).unwrap();
            for (file, text) in files {
                fs::write(package.join(file), text).unwrap();
            }
            self.artifacts.push(serde_json::json!({
                "package_id": format!("registry+https://example.com/index#{name}@1.2.3"),
                "manifest_path": package.join("Cargo.toml"),
                "filenames": [self.dir.join(out).join(format!("lib{name}.rlib"))],
            }));
        }
    }

    impl Drop for Packages {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }
}
