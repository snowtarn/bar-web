//! Where a file is: in the engine's source, in our engine module (and whether in its recoil/
//! folder, the one part that may read the engine), or elsewhere (the system's headers).

use std::path::{Path, PathBuf};

#[derive(Debug, PartialEq, Eq)]
pub enum Place {
    /// An engine file, by its path in the engine's source.
    Engine(String),
    /// A file of our engine module, by its path in the module; `recoil` when under recoil/.
    Module {
        path: String,
        recoil: bool,
    },
    Other,
}

pub struct Places {
    engine: PathBuf,
    module: PathBuf,
}

impl Places {
    /// `engine`: the engine's source tree; `module`: our engine module (the repository's engine/).
    pub fn new(engine: &Path, module: &Path) -> Self {
        Self {
            engine: engine.to_path_buf(),
            module: module.to_path_buf(),
        }
    }

    pub fn of(&self, file: &Path) -> Place {
        if let Ok(path) = file.strip_prefix(&self.module) {
            let recoil = path.starts_with("recoil");
            return Place::Module {
                path: slashed(path),
                recoil,
            };
        }
        match file.strip_prefix(&self.engine) {
            Ok(path) => Place::Engine(slashed(path)),
            Err(_) => Place::Other,
        }
    }
}

fn slashed(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn places() -> Places {
        Places::new(Path::new("/src/recoil"), Path::new("/repo/engine"))
    }

    fn at(file: &str) -> Place {
        places().of(Path::new(file))
    }

    #[test]
    fn an_engine_header_is_named_by_its_path_in_the_engine() {
        assert_eq!(
            at("/src/recoil/rts/Sim/Units/Unit.h"),
            Place::Engine("rts/Sim/Units/Unit.h".into())
        );
    }

    #[test]
    fn module_files_say_whether_they_are_under_recoil() {
        assert_eq!(
            at("/repo/engine/recoil/render-interface/RenderInterfaceView.cpp"),
            Place::Module {
                path: "recoil/render-interface/RenderInterfaceView.cpp".into(),
                recoil: true
            }
        );
        assert_eq!(
            at("/repo/engine/render-interface/RenderInterfaceUi.cpp"),
            Place::Module {
                path: "render-interface/RenderInterfaceUi.cpp".into(),
                recoil: false
            }
        );
    }

    #[test]
    fn system_headers_are_neither() {
        assert_eq!(at("/sysroot/include/c++/v1/vector"), Place::Other);
    }
}
