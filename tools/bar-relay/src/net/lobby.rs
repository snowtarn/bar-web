// /lobby: one WebSocket to one TCP connection to BAR's lobby server (the configured one, never
// an address the client names). No TLS of its own: BAR's lobby offers none for this protocol,
// and when it does, the page speaks it end to end. Bytes pass unchanged both ways: each
// WebSocket message upward, each read from the lobby as one binary message downward. What the
// client sends is paced, in bytes and in lines (a lobby command is a line), by token buckets; the lobby's side is read for the game servers it
// announces (announce.rs). Nothing of the stream is logged or kept. Either side closing closes
// the other at once (a closed tab is a lobby logout), and so does a client that sends no message
// for `idle` (a page sends PING at least every half minute).

use std::time::{Duration, Instant};

use axum::extract::ws::{Message, WebSocket};
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;

use super::announce::{LineScanner, battle_host};
use super::endpoints::Endpoints;
use super::limits::TokenBucket;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Clone)]
pub struct Lobby {
    pub host: String,
    pub port: u16,
    pub up_bytes_per_second: u32,
    pub up_burst_bytes: u32,
    pub up_lines_per_minute: u32,
    pub up_burst_lines: u32,
    pub idle: Duration,
}

/// What passed through one lobby connection.
#[derive(Debug, Default, Clone, Copy)]
pub struct LobbyCounts {
    pub up_bytes: u64,
    pub down_bytes: u64,
    pub announced: u64,
}

impl Lobby {
    pub async fn connect(&self) -> std::io::Result<TcpStream> {
        let tcp = tokio::time::timeout(
            CONNECT_TIMEOUT,
            TcpStream::connect((self.host.as_str(), self.port)),
        )
        .await
        .map_err(|_| std::io::Error::other("lobby connect timed out"))??;
        tcp.set_nodelay(true)?;
        Ok(tcp)
    }

    /// Relays between `ws` and `upstream` until either side closes.
    pub async fn relay(
        &self,
        ws: WebSocket,
        upstream: TcpStream,
        endpoints: &Endpoints,
    ) -> LobbyCounts {
        let (ws_tx, ws_rx) = ws.split();
        let (up_read, up_write) = upstream.into_split();
        let mut counts = LobbyCounts::default();
        let mut up_bytes = 0;
        tokio::select! {
            _ = downward(up_read, ws_tx, endpoints, &mut counts) => {}
            _ = upward(ws_rx, up_write, self, &mut up_bytes) => {}
        }
        LobbyCounts { up_bytes, ..counts }
    }
}

async fn downward<R, S>(mut from: R, mut to: S, endpoints: &Endpoints, counts: &mut LobbyCounts)
where
    R: AsyncRead + Unpin,
    S: futures_util::Sink<Message> + Unpin,
{
    let mut buf = vec![0u8; 16 * 1024];
    let mut lines = LineScanner::default();
    while let Ok(n) = from.read(&mut buf).await {
        if n == 0 {
            break;
        }
        for host in lines.push(&buf[..n]).iter().filter_map(|l| battle_host(l)) {
            endpoints.announce(host, Instant::now());
            counts.announced += 1;
        }
        counts.down_bytes += n as u64;
        if to
            .send(Message::Binary(Bytes::copy_from_slice(&buf[..n])))
            .await
            .is_err()
        {
            return;
        }
    }
    let _ = to.send(Message::Close(None)).await;
}

async fn upward<S, W>(mut from: S, mut to: W, lobby: &Lobby, up_bytes: &mut u64)
where
    S: futures_util::Stream<Item = Result<Message, axum::Error>> + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut pace = UpPace::new(lobby, Instant::now());
    while let Ok(Some(Ok(message))) = tokio::time::timeout(lobby.idle, from.next()).await {
        let bytes = match message {
            Message::Text(text) => Bytes::from(text),
            Message::Binary(bytes) => bytes,
            Message::Close(_) => break,
            _ => continue,
        };
        let wait = pace.wait(&bytes, Instant::now());
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
        }
        if to.write_all(&bytes).await.is_err() {
            return;
        }
        *up_bytes += bytes.len() as u64;
    }
    let _ = to.shutdown().await;
}

/// Paces what a client sends: bytes, and lines (each line end).
struct UpPace {
    bytes: TokenBucket,
    lines: TokenBucket,
}

impl UpPace {
    fn new(lobby: &Lobby, now: Instant) -> Self {
        let bytes = f64::from(lobby.up_bytes_per_second);
        let lines = f64::from(lobby.up_lines_per_minute) / 60.0;
        Self {
            bytes: TokenBucket::new(bytes, f64::from(lobby.up_burst_bytes), now),
            lines: TokenBucket::new(lines, f64::from(lobby.up_burst_lines), now),
        }
    }

    /// How long `data` waits before it may pass.
    fn wait(&mut self, data: &[u8], now: Instant) -> Duration {
        let lines = data.iter().filter(|&&b| b == b'\n').count();
        let bytes = self.bytes.take_or_wait(data.len() as f64, now);
        bytes.max(self.lines.take_or_wait(lines as f64, now))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lobby() -> Lobby {
        Lobby {
            host: "lobby.example".into(),
            port: 8200,
            up_bytes_per_second: 100,
            up_burst_bytes: 100,
            up_lines_per_minute: 30,
            up_burst_lines: 2,
            idle: Duration::from_secs(1),
        }
    }

    #[test]
    fn lines_beyond_the_burst_wait() {
        let t0 = Instant::now();
        let mut pace = UpPace::new(&lobby(), t0);
        assert_eq!(pace.wait(b"PING\nPING\n", t0), Duration::ZERO);
        assert_eq!(pace.wait(b"PING\n", t0), Duration::from_secs(2));
    }

    #[test]
    fn bytes_beyond_the_burst_wait() {
        let t0 = Instant::now();
        let mut pace = UpPace::new(&lobby(), t0);
        assert_eq!(pace.wait(&[b'x'; 150], t0), Duration::from_millis(500));
    }
}
