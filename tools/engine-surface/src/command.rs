//! The compiler arguments the engine module is parsed with: those of a kept engine build,
//! taken from its compile commands and from what em++ hands to clang.

use serde::Deserialize;
use std::path::Path;
use std::process::Command;

/// The folders our engine module adds to the include path (engine/RecoilModule.cmake).
pub const MODULE_FOLDERS: [&str; 7] = [
    "spring",
    "render-interface",
    "recorder",
    "recoil/spring",
    "recoil/render-interface",
    "recoil/recorder",
    "recoil/wasm",
];

#[derive(Debug, Deserialize)]
pub struct Entry {
    pub directory: String,
    pub file: String,
    pub command: String,
}

/// The build's compile commands (ninja's compilation database).
pub fn compile_commands(build: &Path) -> Result<Vec<Entry>, String> {
    let out = Command::new("ninja")
        .arg("-C")
        .arg(build)
        .args(["-t", "compdb"])
        .output()
        .map_err(|e| format!("ninja: {e}"))?;
    if !out.status.success() {
        return Err(format!("ninja -t compdb failed in {}", build.display()));
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("compile commands: {e}"))
}

/// A compile command of the engine module, whose arguments every module file shares.
pub fn module_entry(entries: &[Entry]) -> Option<&Entry> {
    entries.iter().find(|e| {
        let folder = Path::new(&e.file).parent().unwrap_or(Path::new(""));
        is_module_folder(&folder.to_string_lossy())
    })
}

/// The words of a compile command, run on `stand_in` instead of its source (the build's
/// checkout may have moved on), to check the syntax only and say what it runs.
pub fn syntax_only(command: &str, source: &str, stand_in: &str) -> Result<Vec<String>, String> {
    let words = shlex::split(command).ok_or("a compile command that does not split")?;
    let mut out = Vec::new();
    let mut words = words.into_iter().skip_while(|w| w == "ccache");
    while let Some(word) = words.next() {
        match word.as_str() {
            "-o" | "-MF" | "-MT" | "-MQ" => {
                words.next();
            }
            "-c" | "-MD" | "-MMD" => {}
            w if w == source => out.push(stand_in.into()),
            _ => out.push(word),
        }
    }
    out.extend(["-fsyntax-only".into(), "-v".into()]);
    Ok(out)
}

/// The clang driver's words in em++'s verbose output: the first line that runs clang, not cc1.
pub fn driver_words(verbose: &str) -> Option<Vec<String>> {
    verbose
        .lines()
        .filter(|line| !line.contains(" -cc1 "))
        .filter_map(|line| shlex::split(line.trim()))
        .find(|words| words.first().is_some_and(|w| is_clang(w)))
}

fn is_clang(program: &str) -> bool {
    let name = Path::new(program).file_name().unwrap_or_default();
    let name = name.to_string_lossy();
    name == "clang" || name == "clang++"
}

/// The driver's arguments for libclang, for any module file: without the program, `source`
/// (the stand-in it ran on), what made it verbose and syntax-only, LLVM's own options and the
/// build's module folders; with `module`'s folders instead.
pub fn parse_args(driver: &[String], source: &str, module: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let mut words = driver.iter().skip(1);
    while let Some(word) = words.next() {
        match word.as_str() {
            "-mllvm" => {
                words.next();
            }
            "-I" => {
                let dir = words.next().cloned().unwrap_or_default();
                if !is_module_folder(&dir) {
                    out.extend(["-I".into(), dir]);
                }
            }
            "-v" | "-fsyntax-only" => {}
            w if w == source => {}
            w if w.strip_prefix("-I").is_some_and(is_module_folder) => {}
            _ => out.push(word.clone()),
        }
    }
    for folder in MODULE_FOLDERS {
        out.push(format!("-I{}", module.join(folder).display()));
    }
    out
}

/// Where a build finds the module: a checkout's engine/, or the copy of it named module/ that
/// scripts/build-site-engine.sh builds from.
const MODULE_ROOTS: [&str; 2] = ["engine", "module"];

fn is_module_folder(dir: &str) -> bool {
    let dir = dir.trim_end_matches('/');
    MODULE_FOLDERS.iter().chain(["wasm"].iter()).any(|folder| {
        MODULE_ROOTS
            .iter()
            .any(|root| dir.ends_with(&format!("/{root}/{folder}")))
    })
}

/// The engine's source tree the build was configured from.
pub fn engine_source(build: &Path) -> Result<String, String> {
    let cache = std::fs::read_to_string(build.join("CMakeCache.txt"))
        .map_err(|e| format!("{}/CMakeCache.txt: {e}", build.display()))?;
    cache
        .lines()
        .find_map(|line| line.strip_prefix("CMAKE_HOME_DIRECTORY:INTERNAL="))
        .map(String::from)
        .ok_or_else(|| format!("{} names no source tree", build.display()))
}

/// em++'s verbose output (its standard error) for a compile command, run on `stand_in`.
pub fn verbose_run(entry: &Entry, stand_in: &Path) -> Result<String, String> {
    let words = syntax_only(&entry.command, &entry.file, &stand_in.to_string_lossy())?;
    let (program, args) = words.split_first().ok_or("an empty compile command")?;
    let out = Command::new(program)
        .args(args)
        .current_dir(&entry.directory)
        .output()
        .map_err(|e| format!("{program}: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("{}'s compile command fails:\n{err}", entry.file));
    }
    Ok(String::from_utf8_lossy(&out.stderr).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(text: &str) -> Vec<String> {
        text.split(' ').map(String::from).collect()
    }

    #[test]
    fn a_compile_command_checks_the_syntax_only_and_says_what_it_runs() {
        let command =
            "ccache /e/em++ -DX=1 -I/r/engine/recorder -MD -MT a.o -MF a.d -o a.o -c /r/a.cpp";
        assert_eq!(
            syntax_only(command, "/r/a.cpp", "/t/empty.cpp").unwrap(),
            words("/e/em++ -DX=1 -I/r/engine/recorder /t/empty.cpp -fsyntax-only -v")
        );
    }

    fn entry(file: &str) -> Entry {
        Entry {
            directory: "/b".into(),
            file: file.into(),
            command: String::new(),
        }
    }

    #[test]
    fn the_module_entry_is_one_of_our_module_folders_not_a_name_alike() {
        let entries = [
            entry("/src/rts/lib/RmlUi/Source/Core/RenderInterface.cpp"),
            entry("/r/engine/render-interface/RenderInterfaceUi.cpp"),
        ];
        assert_eq!(module_entry(&entries).unwrap().file, entries[1].file);
    }

    #[test]
    fn the_module_entry_may_be_the_build_scripts_copy_of_the_module() {
        let entries = [
            entry("/src/rts/lib/RmlUi/Source/Core/RenderInterface.cpp"),
            entry("/work/2026.09.03/module/render-interface/RenderInterfaceUi.cpp"),
        ];
        assert_eq!(module_entry(&entries).unwrap().file, entries[1].file);
    }

    #[test]
    fn the_driver_line_is_the_one_that_runs_clang_not_cc1() {
        let verbose = "emcc: note\n \"/e/bin/clang++\" -target wasm64 /r/a.cpp\n \"/e/bin/clang-24\" -cc1 -triple wasm64\n";
        assert_eq!(
            driver_words(verbose).unwrap(),
            words("/e/bin/clang++ -target wasm64 /r/a.cpp")
        );
    }

    #[test]
    fn the_module_folders_are_the_given_checkouts() {
        let driver = words(
            "/e/clang++ -target wasm64 -mllvm -disable-lsr -I/main/engine/render-interface -I /main/engine/wasm -I/src/rts -v -fsyntax-only /main/engine/x.cpp",
        );
        let args = parse_args(&driver, "/main/engine/x.cpp", Path::new("/wt/engine"));
        assert_eq!(&args[..3], &words("-target wasm64 -I/src/rts")[..]);
        assert_eq!(args[3], "-I/wt/engine/spring");
        assert_eq!(args[4], "-I/wt/engine/render-interface");
        assert_eq!(args.len(), 3 + MODULE_FOLDERS.len());
    }
}
