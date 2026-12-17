// BAR's games as rapid packages (pages/player/data/rapid.mjs is the page's side): a
// repository's versions.gz has one line per game version, "<tag>,<package md5>,<depends>,<name>";
// the package (packages/<md5>.sdp, gzipped) lists the game's files, and each file is stored once
// in the pool under its content's md5 (pool/<2 hex>/<30 hex>.gz).

use std::collections::BTreeSet;
use std::io::Read;

use flate2::read::GzDecoder;

pub const VERSIONS_PATH: &str = "rapid/repos-cdn.beyondallreason.dev/byar/versions.gz";
/// The largest index (versions.gz, a package), packed or unpacked.
pub const MAX_INDEX: u64 = 64 << 20;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VersionLine {
    pub tag: String,
    pub package: String,
    pub depends: String,
    pub name: String,
    pub line: String,
}

/// The lines of a versions file's text that have the four fields and a package md5.
pub fn parse_versions(text: &str) -> Vec<VersionLine> {
    text.lines().filter_map(parse_line).collect()
}

fn parse_line(line: &str) -> Option<VersionLine> {
    let mut fields = line.splitn(4, ',');
    let (tag, package, depends, name) = (
        fields.next()?,
        fields.next()?,
        fields.next()?,
        fields.next()?,
    );
    is_md5(package).then(|| VersionLine {
        tag: tag.to_string(),
        package: package.to_string(),
        depends: depends.to_string(),
        name: name.trim().to_string(),
        line: line.to_string(),
    })
}

/// The line naming game version `name`, or the line tagged `tag` ("byar:test").
pub fn find<'a>(lines: &'a [VersionLine], name: &str) -> Option<&'a VersionLine> {
    lines.iter().rev().find(|l| l.name == name || l.tag == name)
}

/// The build number of a test version's name ("Beyond All Reason test-32189-2da8472": 32189).
pub fn test_build(name: &str) -> Option<u32> {
    let rest = name.strip_prefix("Beyond All Reason test-")?;
    rest.split('-').next()?.parse().ok()
}

/// Whether `name` is a test version at most `window` builds older than BAR's current one (the
/// version `byar:test` names): what live battles can run.
pub fn is_recent_test(lines: &[VersionLine], name: &str, window: u32) -> bool {
    let current = find(lines, "byar:test").and_then(|l| test_build(&l.name));
    match (current, test_build(name)) {
        (Some(current), Some(build)) => build <= current && current - build <= window,
        _ => false,
    }
}

pub fn is_md5(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn package_path(md5: &str) -> String {
    format!("packages/{md5}.sdp")
}

pub fn pool_path(md5: &str) -> String {
    format!("pool/{}/{}.gz", &md5[..2], &md5[2..])
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PoolFile {
    pub md5: String,
    pub size: u64,
}

/// The pool files of a gzipped package, each once.
pub fn package_files(gzipped: &[u8]) -> Result<Vec<PoolFile>, String> {
    let bytes = gunzip(gzipped, MAX_INDEX)?;
    let mut files = Vec::new();
    let mut seen = BTreeSet::new();
    let mut at = 0;
    while at < bytes.len() {
        let name_length = usize::from(bytes[at]);
        let end = at + 1 + name_length + 24;
        if end > bytes.len() {
            return Err("truncated .sdp package".into());
        }
        let entry = &bytes[at + 1 + name_length..end];
        let md5 = hex::encode(&entry[..16]);
        let size = u64::from(u32::from_be_bytes(entry[20..24].try_into().unwrap()));
        if seen.insert(md5.clone()) {
            files.push(PoolFile { md5, size });
        }
        at = end;
    }
    Ok(files)
}

/// The unpacked bytes, refused when more than `max`.
pub fn gunzip(bytes: &[u8], max: u64) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    GzDecoder::new(bytes)
        .take(max.saturating_add(1))
        .read_to_end(&mut out)
        .map_err(|e| format!("gunzip: {e}"))?;
    if out.len() as u64 > max {
        return Err(format!("gunzip: more than {max} bytes"));
    }
    Ok(out)
}

/// The most bytes gzip may take for `size` bytes of content (stored blocks and a header).
pub fn packed_bound(size: u64) -> u64 {
    size + size / 8192 + 4096
}

pub fn gzip(bytes: &[u8]) -> Vec<u8> {
    use flate2::{Compression, write::GzEncoder};
    use std::io::Write;
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(bytes).expect("writing to memory");
    encoder.finish().expect("writing to memory")
}

/// Whether a pool file's bytes unpack to `size` bytes with the md5 it is named by. The content
/// is hashed as it unpacks, never held, and never beyond `size`.
pub fn pool_file_matches(gzipped: &[u8], md5: &str, size: u64) -> bool {
    use md5::{Digest, Md5};
    let mut content = GzDecoder::new(gzipped).take(size.saturating_add(1));
    let mut hasher = Md5::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut unpacked = 0u64;
    loop {
        match content.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                hasher.update(&buf[..n]);
                unpacked += n as u64;
            }
            Err(_) => return false,
        }
    }
    unpacked == size && hex::encode(hasher.finalize()) == md5
}

/// A versions file holding `lines`, sorted by name, as bar-main's mirror writes one.
pub fn versions_file(lines: &[&str]) -> Vec<u8> {
    gzip(format!("{}\n", lines.join("\n")).as_bytes())
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub const MD5_A: &str = "8671481d5ff91f016a20feb1edb87c94";

    /// A package of (name, content) files, as rapid stores one.
    pub fn package(files: &[(&str, &[u8])]) -> Vec<u8> {
        use md5::{Digest, Md5};
        let mut raw = Vec::new();
        for (name, content) in files {
            raw.push(name.len() as u8);
            raw.extend_from_slice(name.as_bytes());
            raw.extend_from_slice(&Md5::digest(content));
            raw.extend_from_slice(&[0, 0, 0, 0]);
            raw.extend_from_slice(&(content.len() as u32).to_be_bytes());
        }
        gzip(&raw)
    }

    #[test]
    fn versions_by_name_or_tag() {
        let text = format!("byar:test,{MD5_A},,Beyond All Reason test-1\nbroken line\n");
        let lines = parse_versions(&text);
        assert_eq!(lines.len(), 1);
        assert_eq!(
            find(&lines, "byar:test").unwrap().name,
            "Beyond All Reason test-1"
        );
        assert_eq!(
            find(&lines, "Beyond All Reason test-1").unwrap().package,
            MD5_A
        );
        assert!(find(&lines, "Beyond All Reason test-2").is_none());
    }

    #[test]
    fn recent_test_versions_only() {
        let text = format!(
            "byar:test,{MD5_A},,Beyond All Reason test-32189-2da8472\n\
             byar:stable,{MD5_A},,Beyond All Reason 0.01\n"
        );
        let lines = parse_versions(&text);
        assert!(is_recent_test(
            &lines,
            "Beyond All Reason test-32189-2da8472",
            300
        ));
        assert!(is_recent_test(
            &lines,
            "Beyond All Reason test-31900-aaaaaaa",
            300
        ));
        assert!(!is_recent_test(
            &lines,
            "Beyond All Reason test-31800-aaaaaaa",
            300
        ));
        assert!(!is_recent_test(
            &lines,
            "Beyond All Reason test-32190-aaaaaaa",
            300
        ));
        assert!(!is_recent_test(&lines, "Beyond All Reason 0.01", 300));
        assert_eq!(test_build("Beyond All Reason pr-9493-31506-5476673"), None);
    }

    #[test]
    fn paths() {
        assert_eq!(
            pool_path(MD5_A),
            "pool/86/71481d5ff91f016a20feb1edb87c94.gz"
        );
        assert_eq!(package_path(MD5_A), format!("packages/{MD5_A}.sdp"));
    }

    #[test]
    fn package_lists_each_pool_file_once() {
        let files = package_files(&package(&[("a", b"x"), ("b", b"x"), ("c", b"yy")])).unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!(files[1].size, 2);
    }

    #[test]
    fn truncated_package_is_an_error() {
        assert!(package_files(&gzip(&[5, b'a'])).is_err());
    }

    #[test]
    fn pool_files_are_checked_by_their_md5() {
        use md5::{Digest, Md5};
        let md5 = hex::encode(Md5::digest(b"content"));
        assert!(pool_file_matches(&gzip(b"content"), &md5, 7));
        assert!(!pool_file_matches(&gzip(b"other"), &md5, 7));
        assert!(!pool_file_matches(b"not gzip", &md5, 7));
    }

    #[test]
    fn pool_files_unpack_to_their_size_only() {
        use md5::{Digest, Md5};
        let content = vec![0u8; 1 << 20];
        let md5 = hex::encode(Md5::digest(&content));
        assert!(pool_file_matches(&gzip(&content), &md5, 1 << 20));
        assert!(!pool_file_matches(&gzip(&content), &md5, 1000));
    }

    #[test]
    fn gunzip_stops_at_its_limit() {
        let packed = gzip(&vec![0u8; 1 << 20]);
        assert!(
            gunzip(&packed, 1000)
                .unwrap_err()
                .contains("more than 1000")
        );
        assert_eq!(gunzip(&packed, 1 << 20).unwrap().len(), 1 << 20);
    }

    #[test]
    fn packed_content_fits_its_bound() {
        let noise: Vec<u8> = (0..100_000u32)
            .map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8)
            .collect();
        assert!(gzip(&noise).len() as u64 <= packed_bound(noise.len() as u64));
    }

    #[test]
    fn versions_file_round_trip() {
        let line = format!("byar:test,{MD5_A},,Beyond All Reason test-1");
        let text = String::from_utf8(gunzip(&versions_file(&[&line]), MAX_INDEX).unwrap()).unwrap();
        assert_eq!(text, format!("{line}\n"));
    }
}
