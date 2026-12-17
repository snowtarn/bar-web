// A map's minimap on its own, from the map's archive: the nine BC1 levels (1024 px down to 4 px,
// 699,048 bytes) of the SMF file inside the .sd7 (a 7z), as the SMF holds them. The online page's
// room view reads it beside the archive, as maps/<file>.minimap (pages/player/spectate/
// room-minimap.mjs), and asks for one level of it by a range. The SMF is read as a stream up to
// the end of its minimap, so nothing but the minimap is held; the archive is only read, never run.

use std::io::{self, Read};

use sevenz_rust2::{ArchiveReader, EntryDecision, Password};

/// The nine BC1 levels of a 1024 px square minimap.
pub const MINIMAP_BYTES: usize = 699_048;
const MAGIC: &[u8; 16] = b"spring map file\0";
const HEADER_BYTES: usize = 80;
const MINIMAP_POINTER_AT: usize = 64;
// The decoder's dictionary and models: 7z's strongest preset uses a 64 MiB dictionary, BAR's maps
// a few MiB.
const MEMORY_LIMIT_KB: usize = 80 * 1024;

/// Where a map archive's minimap is kept: maps/<file>.sd7 -> maps/<file>.minimap.
pub fn minimap_path(archive_path: &str) -> String {
    let stem = archive_path.strip_suffix(".sd7").unwrap_or(archive_path);
    format!("{stem}.minimap")
}

/// The minimap of the SMF file in a map archive's bytes.
pub fn minimap_of(archive: &[u8]) -> Result<Vec<u8>, String> {
    let mut reader = ArchiveReader::new_with_memory_limit(
        io::Cursor::new(archive),
        Password::empty(),
        MEMORY_LIMIT_KB,
    )
    .map_err(|e| format!("the map archive: {e}"))?;
    reader.set_thread_count(1);
    let mut found = None;
    reader
        .for_each_entries_with_decision(|entry, data| {
            if !is_smf(entry.name()) {
                return Ok(EntryDecision::Continue);
            }
            found = Some(read_minimap(data));
            Ok(EntryDecision::Stop)
        })
        .map_err(|e| format!("the map archive: {e}"))?;
    found.unwrap_or_else(|| Err("the map archive holds no .smf file".into()))
}

fn is_smf(name: &str) -> bool {
    name.to_lowercase().ends_with(".smf")
}

/// The minimap of an SMF file read from its start.
pub fn read_minimap(smf: &mut dyn Read) -> Result<Vec<u8>, String> {
    let mut header = [0u8; HEADER_BYTES];
    smf.read_exact(&mut header).map_err(cut("header"))?;
    if &header[..MAGIC.len()] != MAGIC {
        return Err("not an SMF file".into());
    }
    let pointer = minimap_pointer(&header)?;
    let skip = (pointer - HEADER_BYTES) as u64;
    let skipped = io::copy(&mut smf.take(skip), &mut io::sink()).map_err(cut("data"))?;
    if skipped < skip {
        return Err("the SMF file ends before its minimap".into());
    }
    let mut minimap = vec![0u8; MINIMAP_BYTES];
    smf.read_exact(&mut minimap).map_err(cut("minimap"))?;
    Ok(minimap)
}

fn minimap_pointer(header: &[u8; HEADER_BYTES]) -> Result<usize, String> {
    let at = MINIMAP_POINTER_AT;
    let pointer = i32::from_le_bytes([header[at], header[at + 1], header[at + 2], header[at + 3]]);
    usize::try_from(pointer)
        .ok()
        .filter(|p| *p >= HEADER_BYTES)
        .ok_or_else(|| format!("the SMF file's minimap pointer is {pointer}"))
}

fn cut(what: &'static str) -> impl Fn(io::Error) -> String {
    move |e| format!("the SMF file's {what}: {e}")
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use sevenz_rust2::{ArchiveEntry, ArchiveWriter};

    /// An SMF file whose minimap (at `pointer`) is the bytes 0, 1, 2, ... (mod 251).
    pub fn smf(pointer: usize) -> Vec<u8> {
        let mut bytes = vec![0u8; pointer];
        bytes[..MAGIC.len()].copy_from_slice(MAGIC);
        bytes[MINIMAP_POINTER_AT..MINIMAP_POINTER_AT + 4]
            .copy_from_slice(&(pointer as i32).to_le_bytes());
        bytes.extend(minimap());
        bytes.extend([7u8; 100]); // the metal map and the rest
        bytes
    }

    pub fn minimap() -> Vec<u8> {
        (0..MINIMAP_BYTES).map(|i| (i % 251) as u8).collect()
    }

    /// A 7z archive of the named files.
    pub fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = ArchiveWriter::new(io::Cursor::new(Vec::new())).unwrap();
        for (name, bytes) in files {
            writer
                .push_archive_entry(ArchiveEntry::new_file(name), Some(*bytes))
                .unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn the_minimap_of_the_smf_in_the_archive() {
        let smf = smf(4096);
        let archive = archive(&[("mapinfo.lua", b"return {}"), ("maps/Some Map.SMF", &smf)]);
        assert_eq!(minimap_of(&archive).unwrap(), minimap());
    }

    #[test]
    fn an_archive_without_an_smf_has_none() {
        let archive = archive(&[("mapinfo.lua", b"return {}")]);
        assert!(minimap_of(&archive).unwrap_err().contains("no .smf"));
    }

    #[test]
    fn bytes_that_are_no_archive_are_refused() {
        assert!(minimap_of(b"not a 7z").is_err());
    }

    #[test]
    fn a_file_that_is_no_smf_is_refused() {
        let mut bytes = smf(4096);
        bytes[0] = b'x';
        assert_eq!(
            read_minimap(&mut bytes.as_slice()).unwrap_err(),
            "not an SMF file"
        );
    }

    #[test]
    fn a_pointer_into_the_header_is_refused() {
        let mut bytes = smf(4096);
        bytes[MINIMAP_POINTER_AT..MINIMAP_POINTER_AT + 4].copy_from_slice(&12i32.to_le_bytes());
        assert!(
            read_minimap(&mut bytes.as_slice())
                .unwrap_err()
                .contains("pointer is 12")
        );
    }

    #[test]
    fn a_file_cut_short_is_refused() {
        let bytes = smf(4096);
        let short = &bytes[..4096 + 1000];
        assert!(
            read_minimap(&mut &short[..])
                .unwrap_err()
                .contains("minimap")
        );
    }

    #[test]
    fn the_minimap_sits_beside_the_archive() {
        assert_eq!(
            minimap_path("maps/supreme_isthmus_v2.1.sd7"),
            "maps/supreme_isthmus_v2.1.minimap"
        );
    }
}
