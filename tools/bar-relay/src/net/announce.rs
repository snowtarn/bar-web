// The game servers BAR's lobby announces: every BATTLEOPENED line the lobby sends names a
// battle's host address and port, the address a client's engine connects to. The relay reads
// the lobby's side of each relayed connection for these lines only.
//
//   [#id ]BATTLEOPENED battleId type natType founder ip port maxPlayers passworded rank mapHash ...

use std::net::{IpAddr, SocketAddr};

/// The longest line kept; a longer one is skipped (no lobby line is near it).
const MAX_LINE: usize = 64 * 1024;

/// Splits a byte stream into lines across chunks.
#[derive(Debug, Default)]
pub struct LineScanner {
    partial: Vec<u8>,
    skipping: bool,
}

impl LineScanner {
    /// The lines `chunk` completes, without their line ends.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        let mut lines = Vec::new();
        for piece in chunk.split_inclusive(|&b| b == b'\n') {
            let complete = piece.last() == Some(&b'\n');
            self.add(piece);
            if complete {
                if !self.skipping {
                    let line = String::from_utf8_lossy(&self.partial);
                    lines.push(line.trim_end_matches(['\r', '\n']).to_string());
                }
                self.partial.clear();
                self.skipping = false;
            }
        }
        lines
    }

    fn add(&mut self, piece: &[u8]) {
        if self.skipping {
            return;
        }
        if self.partial.len() + piece.len() > MAX_LINE {
            self.partial.clear();
            self.skipping = true;
            return;
        }
        self.partial.extend_from_slice(piece);
    }
}

/// The game server a BATTLEOPENED line announces.
pub fn battle_host(line: &str) -> Option<SocketAddr> {
    let line = strip_message_id(line);
    let mut words = line.split(' ');
    if words.next()? != "BATTLEOPENED" {
        return None;
    }
    let mut fields = words.skip(4); // battleId type natType founder
    let ip: IpAddr = fields.next()?.parse().ok()?;
    let port: u16 = fields.next()?.parse().ok()?;
    Some(SocketAddr::new(ip, port))
}

fn strip_message_id(line: &str) -> &str {
    match line.strip_prefix('#').and_then(|rest| rest.split_once(' ')) {
        Some((id, rest)) if id.bytes().all(|b| b.is_ascii_digit()) => rest,
        _ => line,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OPENED: &str = "BATTLEOPENED 2262 0 0 Host[EU1][006] 185.175.59.176 53206 16 1 0 \
                          -1 Spring\t2026.09.03\tComet Catcher Remake 1.8\tPrivate\tBeyond All Reason test-1";

    #[test]
    fn lines_across_chunks() {
        let mut s = LineScanner::default();
        assert!(s.push(b"PING").is_empty());
        assert_eq!(s.push(b"\r\nPONG\nTAS"), ["PING", "PONG"]);
        assert_eq!(s.push(b"SERVER\n"), ["TASSERVER"]);
    }

    #[test]
    fn overlong_lines_are_skipped() {
        let mut s = LineScanner::default();
        s.push(&vec![b'x'; MAX_LINE + 1]);
        assert_eq!(s.push(b"tail\nnext\n"), ["next"]);
    }

    #[test]
    fn battle_opened_names_its_host() {
        assert_eq!(
            battle_host(OPENED),
            Some("185.175.59.176:53206".parse().unwrap())
        );
        assert_eq!(
            battle_host(&format!("#12 {OPENED}")),
            Some("185.175.59.176:53206".parse().unwrap())
        );
    }

    #[test]
    fn other_lines_name_nothing() {
        assert_eq!(battle_host("JOINEDBATTLE 1 someone"), None);
        assert_eq!(battle_host("BATTLEOPENED 1 0 0 f notanip 53200"), None);
        assert_eq!(battle_host("BATTLEOPENED 1 0 0 f 1.2.3.4 99999"), None);
        assert_eq!(
            battle_host("SAIDPRIVATE x BATTLEOPENED 1 0 0 f 1.2.3.4 1"),
            None
        );
    }
}
