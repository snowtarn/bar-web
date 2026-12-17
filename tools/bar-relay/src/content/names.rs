// What a content request may name, before any lookup: a BAR game version ("Beyond All Reason
// test-32189-2da8472") and a map name as BAR's lobby gives it, as bar-main's `ops content`
// accepts them. Whether the name exists is BAR's indexes' answer (rapid.rs, bar.rs).

const GAME_PREFIX: &str = "Beyond All Reason ";

pub fn is_game_name(name: &str) -> bool {
    name.strip_prefix(GAME_PREFIX).is_some_and(|version| {
        (1..=64).contains(&version.len())
            && version
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c))
    })
}

pub fn is_map_name(name: &str) -> bool {
    (1..=100).contains(&name.chars().count())
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || " ._'()+&,!-".contains(c))
}

/// A map archive's name as the page reads it (pages/player/data/replay-info.mjs): lower case,
/// every character but a letter, a digit, ".", "-" or "_" an underscore, then ".sd7".
pub fn map_file_name(name: &str) -> String {
    let stem: String = name
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_lowercase() || c.is_ascii_digit() || "._-".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("{stem}.sd7")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn game_names() {
        assert!(is_game_name("Beyond All Reason test-32189-2da8472"));
        assert!(!is_game_name("Beyond All Reason "));
        assert!(!is_game_name("Beyond All Reason test 1"));
        assert!(!is_game_name("Zero-K v1.0"));
        assert!(!is_game_name("Beyond All Reason ../../x"));
    }

    #[test]
    fn map_names() {
        assert!(is_map_name("Devil's Postpiles 1.1.1"));
        assert!(is_map_name("Comet Catcher Remake 1.8"));
        assert!(!is_map_name(""));
        assert!(!is_map_name("a/b"));
        assert!(!is_map_name("line\nbreak"));
        assert!(!is_map_name(&"x".repeat(101)));
    }

    #[test]
    fn map_files_as_the_page_names_them() {
        assert_eq!(
            map_file_name("Devil's Postpiles 1.1.1"),
            "devil_s_postpiles_1.1.1.sd7"
        );
        assert_eq!(map_file_name("Isidis crack 1.1"), "isidis_crack_1.1.sd7");
    }
}
