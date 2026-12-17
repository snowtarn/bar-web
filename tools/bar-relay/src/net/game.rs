// /game: one WebSocket to one UDP socket of its own, connected to one game server (an address
// endpoints.rs allows; checked before the upgrade). Each binary message is one datagram, both
// ways. Emscripten's SOCKFS sends a "port" message first (FF FF FF FF "port" and the port), which
// is not a datagram. Datagrams to the server are capped in size and rate; the socket only
// receives from the server it is connected to. A connection idle both ways is closed.

use std::net::SocketAddr;
use std::time::{Duration, Instant};

use axum::extract::ws::{Message, WebSocket};
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use tokio::net::UdpSocket;

use super::limits::TokenBucket;

#[derive(Debug, Clone, Copy)]
pub struct GameLimits {
    pub max_datagram: usize,
    pub datagrams_per_second: u32,
    pub bytes_per_second: u32,
    pub idle: Duration,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct GameCounts {
    pub up_datagrams: u64,
    pub up_bytes: u64,
    pub down_datagrams: u64,
    pub down_bytes: u64,
    pub dropped: u64,
}

const PORT_MAGIC: [u8; 8] = [0xff, 0xff, 0xff, 0xff, b'p', b'o', b'r', b't'];

fn is_port_message(data: &[u8]) -> bool {
    data.len() == 10 && data.starts_with(&PORT_MAGIC)
}

/// The datagram a client message carries: none for the first message's port message or an
/// empty one.
pub fn datagram_from_client(data: &[u8], first: bool) -> Option<&[u8]> {
    if data.is_empty() || (first && is_port_message(data)) {
        return None;
    }
    Some(data)
}

/// Datagrams per second and bytes per second, both with a second's burst.
pub struct DatagramLimiter {
    max: usize,
    datagrams: TokenBucket,
    bytes: TokenBucket,
}

impl DatagramLimiter {
    pub fn new(limits: &GameLimits, now: Instant) -> Self {
        let d = f64::from(limits.datagrams_per_second);
        let b = f64::from(limits.bytes_per_second);
        Self {
            max: limits.max_datagram,
            datagrams: TokenBucket::new(d, d, now),
            bytes: TokenBucket::new(b, b, now),
        }
    }

    pub fn allow(&mut self, size: usize, now: Instant) -> bool {
        let size = size as f64;
        if size > self.max as f64 || !self.datagrams.has(1.0, now) || !self.bytes.has(size, now) {
            return false;
        }
        self.datagrams.take(1.0, now) && self.bytes.take(size, now)
    }
}

pub async fn bind_to(server: SocketAddr) -> std::io::Result<UdpSocket> {
    let local: SocketAddr = if server.is_ipv4() {
        "0.0.0.0:0".parse().unwrap()
    } else {
        "[::]:0".parse().unwrap()
    };
    let socket = UdpSocket::bind(local).await?;
    socket.connect(server).await?;
    Ok(socket)
}

/// Relays between `ws` and `udp` until the WebSocket closes or the game goes idle.
pub async fn relay(ws: WebSocket, udp: UdpSocket, limits: GameLimits) -> GameCounts {
    let (mut ws_tx, mut ws_rx) = ws.split();
    let mut limiter = DatagramLimiter::new(&limits, Instant::now());
    let mut counts = GameCounts::default();
    let mut first = true;
    let mut buf = vec![0u8; 65536];
    let idle = tokio::time::sleep(limits.idle);
    tokio::pin!(idle);
    loop {
        tokio::select! {
            message = ws_rx.next() => {
                let Some(Ok(message)) = message else { break };
                match message {
                    Message::Binary(data) => {
                        let sent = upward(&udp, &data, first, &mut limiter, &mut counts).await;
                        first = false;
                        if !sent { continue; }
                    }
                    Message::Close(_) => break,
                    _ => continue,
                }
            }
            received = udp.recv(&mut buf) => {
                let Ok(n) = received else { break };
                if n == 0 { continue; }
                counts.down_datagrams += 1;
                counts.down_bytes += n as u64;
                if ws_tx.send(Message::Binary(Bytes::copy_from_slice(&buf[..n]))).await.is_err() {
                    break;
                }
            }
            () = &mut idle => break,
        }
        idle.as_mut()
            .reset(tokio::time::Instant::now() + limits.idle);
    }
    let _ = ws_tx.send(Message::Close(None)).await;
    counts
}

// Sends one client message as a datagram if it is one and the limits allow it.
async fn upward(
    udp: &UdpSocket,
    data: &[u8],
    first: bool,
    limiter: &mut DatagramLimiter,
    counts: &mut GameCounts,
) -> bool {
    let Some(datagram) = datagram_from_client(data, first) else {
        return false;
    };
    if !limiter.allow(datagram.len(), Instant::now()) {
        counts.dropped += 1;
        return false;
    }
    if udp.send(datagram).await.is_err() {
        counts.dropped += 1;
        return false;
    }
    counts.up_datagrams += 1;
    counts.up_bytes += datagram.len() as u64;
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    const PORT: [u8; 10] = [0xff, 0xff, 0xff, 0xff, b'p', b'o', b'r', b't', 0xd2, 0x04];

    fn limits() -> GameLimits {
        GameLimits {
            max_datagram: 100,
            datagrams_per_second: 2,
            bytes_per_second: 150,
            idle: Duration::from_secs(1),
        }
    }

    #[test]
    fn first_port_message_is_not_a_datagram() {
        assert_eq!(datagram_from_client(&PORT, true), None);
        assert_eq!(datagram_from_client(&PORT, false), Some(&PORT[..]));
        assert_eq!(datagram_from_client(b"", false), None);
        assert_eq!(datagram_from_client(b"abc", true), Some(&b"abc"[..]));
    }

    #[test]
    fn limiter_caps_size_count_and_bytes() {
        let t0 = Instant::now();
        let mut l = DatagramLimiter::new(&limits(), t0);
        assert!(!l.allow(101, t0));
        assert!(l.allow(100, t0));
        assert!(!l.allow(60, t0)); // 150 bytes a second
        assert!(l.allow(50, t0));
        assert!(!l.allow(1, t0)); // 2 datagrams a second
        assert!(l.allow(10, t0 + Duration::from_secs(1)));
    }
}
