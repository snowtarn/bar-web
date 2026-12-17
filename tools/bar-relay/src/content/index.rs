// What the relay's bucket holds, kept in the bucket (relay/index.json) so that a restarted relay
// knows it: each game version with its line of BAR's versions.gz, each map with its archive's
// path, and when each was last asked for (the retention drops the least recently asked first).
// The page reads none of it: it reads the package index made from it (content/rapid/...).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::rapid;

pub const INDEX_KEY: &str = "relay/index.json";
pub const CONTENT: &str = "content/";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Index {
    pub games: BTreeMap<String, GameEntry>,
    pub maps: BTreeMap<String, MapEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameEntry {
    /// The game version's line of BAR's versions.gz.
    pub line: String,
    pub package: String,
    /// Unix seconds.
    pub asked: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MapEntry {
    /// Under content/: maps/<file>.sd7.
    pub path: String,
    pub md5: String,
    pub asked: u64,
}

impl Index {
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        serde_json::from_slice(bytes).map_err(|e| format!("{INDEX_KEY}: {e}"))
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        serde_json::to_vec_pretty(self).expect("the index serialises")
    }

    /// The package index the page reads: the held game versions' lines, sorted by name.
    pub fn versions_file(&self) -> Vec<u8> {
        let lines: Vec<&str> = self.games.values().map(|g| g.line.as_str()).collect();
        rapid::versions_file(&lines)
    }

    /// The game versions beyond the `keep` most recently asked for.
    pub fn games_to_drop(&self, keep: usize) -> Vec<String> {
        beyond(self.games.iter().map(|(n, g)| (n, g.asked)), keep)
    }

    /// The maps beyond the `keep` most recently asked for.
    pub fn maps_to_drop(&self, keep: usize) -> Vec<String> {
        beyond(self.maps.iter().map(|(n, m)| (n, m.asked)), keep)
    }
}

fn beyond<'a>(entries: impl Iterator<Item = (&'a String, u64)>, keep: usize) -> Vec<String> {
    let mut by_age: Vec<(u64, &String)> = entries.map(|(n, asked)| (asked, n)).collect();
    by_age.sort_by(|a, b| b.cmp(a));
    by_age
        .into_iter()
        .skip(keep)
        .map(|(_, n)| n.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(asked: u64) -> GameEntry {
        GameEntry {
            line: format!(
                "byar:test,{},,Beyond All Reason test-{asked}",
                "a".repeat(32)
            ),
            package: "a".repeat(32),
            asked,
        }
    }

    #[test]
    fn drops_the_least_recently_asked() {
        let mut index = Index::default();
        for (name, asked) in [("old", 1), ("new", 3), ("mid", 2)] {
            index.games.insert(name.into(), game(asked));
        }
        assert_eq!(index.games_to_drop(2), ["old"]);
        assert!(index.games_to_drop(3).is_empty());
    }

    #[test]
    fn round_trips() {
        let mut index = Index::default();
        index.games.insert("g".into(), game(1));
        assert_eq!(Index::parse(&index.to_bytes()).unwrap(), index);
    }

    #[test]
    fn versions_file_lists_held_games() {
        let mut index = Index::default();
        index.games.insert("g".into(), game(7));
        let text =
            String::from_utf8(rapid::gunzip(&index.versions_file(), rapid::MAX_INDEX).unwrap())
                .unwrap();
        assert!(text.ends_with("Beyond All Reason test-7\n"));
    }
}
