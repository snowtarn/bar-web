//! The engine surface of bar-web's engine module (engine/): the engine headers it includes and
//! the engine declarations it uses, read with libclang with the arguments of a kept engine
//! build. Prints the surface; fails when a file outside engine/recoil/ reaches the engine.
//!
//! Usage: engine-surface <engine build> <repository> [<engine source>]

mod command;
mod places;
mod surface;
mod walk;

use clang::{Clang, Index};
use places::Places;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use surface::Surface;

/// The module's folders read: all of its C++ (engine/RecoilModule.cmake).
const READ_FOLDERS: [&str; 3] = ["render-interface", "recorder", "recoil"];

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (build, repo, source) = match args.as_slice() {
        [build, repo] => (build, repo, None),
        [build, repo, source] => (build, repo, Some(source.clone())),
        _ => {
            eprintln!("usage: engine-surface <engine build> <repository> [<engine source>]");
            return ExitCode::from(2);
        }
    };
    match surface_of(Path::new(build), Path::new(repo), source) {
        Ok(surface) if surface.outside.is_empty() => {
            print!("{}", surface.render());
            ExitCode::SUCCESS
        }
        Ok(surface) => {
            eprintln!("outside engine/recoil/, these reach the engine:");
            for line in &surface.outside {
                eprintln!("  {line}");
            }
            ExitCode::FAILURE
        }
        Err(e) => {
            eprintln!("engine-surface: {e}");
            ExitCode::FAILURE
        }
    }
}

fn surface_of(build: &Path, repo: &Path, source: Option<String>) -> Result<Surface, String> {
    let engine = match source {
        Some(source) => source,
        None => command::engine_source(build)?,
    };
    if !Path::new(&engine).join("rts").is_dir() {
        return Err(format!(
            "no engine source at {engine}: pass one that matches the build"
        ));
    }
    let module = std::fs::canonicalize(repo.join("engine")).map_err(|e| e.to_string())?;
    let mut args = parse_args(build, &module)?;
    args.extend(["-resource-dir".into(), resource_dir()?]);
    let places = Places::new(Path::new(&engine), &module);
    let clang = Clang::new()?;
    let index = Index::new(&clang, false, false);
    let mut surface = Surface::default();
    for file in sources(&module)? {
        walk::read(&index, &file, &args, &places, &mut surface)?;
    }
    Ok(surface)
}

/// libclang's arguments: the build's, through em++ run on an empty stand-in source.
fn parse_args(build: &Path, module: &Path) -> Result<Vec<String>, String> {
    let entries = command::compile_commands(build)?;
    let entry = command::module_entry(&entries)
        .ok_or_else(|| format!("{} does not build the engine module", build.display()))?;
    let stand_in = std::env::temp_dir().join(format!("engine-surface-{}.cpp", std::process::id()));
    std::fs::write(&stand_in, "").map_err(|e| e.to_string())?;
    let verbose = command::verbose_run(entry, &stand_in);
    let _ = std::fs::remove_file(&stand_in);
    let driver = command::driver_words(&verbose?).ok_or("em++ did not say how it runs clang")?;
    Ok(command::parse_args(
        &driver,
        &stand_in.to_string_lossy(),
        module,
    ))
}

/// libclang's own headers (stddef.h, wasm_simd128.h, ...), beside the library LIBCLANG_PATH
/// names: libclang does not find them itself when loaded at run time.
fn resource_dir() -> Result<String, String> {
    let lib = std::env::var("LIBCLANG_PATH").map_err(|_| "LIBCLANG_PATH is not set")?;
    let versions = Path::new(&lib).join("clang");
    let mut found: Vec<PathBuf> = std::fs::read_dir(&versions)
        .map_err(|e| format!("{}: {e}", versions.display()))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .collect();
    match (found.pop(), found.is_empty()) {
        (Some(dir), true) => Ok(dir.to_string_lossy().into_owned()),
        _ => Err(format!(
            "{} holds no single clang version",
            versions.display()
        )),
    }
}

/// Every C++ source of the module's folders, in order.
fn sources(module: &Path) -> Result<Vec<PathBuf>, String> {
    let mut found = Vec::new();
    for folder in READ_FOLDERS {
        collect(&module.join(folder), &mut found).map_err(|e| e.to_string())?;
    }
    found.sort();
    Ok(found)
}

fn collect(dir: &Path, found: &mut Vec<PathBuf>) -> std::io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            collect(&path, found)?;
        } else if path.extension().is_some_and(|e| e == "cpp") {
            found.push(path);
        }
    }
    Ok(())
}
