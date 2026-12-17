// The relay as a server on this machine: a fake lobby (plain TCP) and a UDP echo stand in for
// BAR's servers.

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use bar_relay::app;
use bar_relay::config::Config;
use bar_relay::http::access::Peer;
use bar_relay::http::server;
use futures_util::{SinkExt, StreamExt};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{Error as WsError, Message};

const SITE: &str = "https://bar-dev.example";
const HOST: &str = "relay.example";

struct Relay {
    addr: SocketAddr,
    lobby: TcpListener,
}

async fn relay(configure: impl FnOnce(&mut Config)) -> Relay {
    let lobby = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mut config = Config {
        origins: vec![SITE.into()],
        hosts: vec![HOST.into()],
        ..Config::default()
    };
    config.lobby.host = "127.0.0.1".into();
    config.lobby.port = lobby.local_addr().unwrap().port();
    config.game.allow_private = true;
    configure(&mut config);
    let state = Arc::new(app::state(&config, None).unwrap());
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let service = server::router(state).into_make_service_with_connect_info::<Peer>();
    tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
    Relay { addr, lobby }
}

// The relay on a Unix socket in a directory of its own; the directory is removed on drop.
struct UnixRelay {
    dir: std::path::PathBuf,
}

impl UnixRelay {
    async fn start(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("bar-relay-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let config = Config {
            origins: vec![SITE.into()],
            hosts: vec![HOST.into()],
            ..Config::default()
        };
        let state = Arc::new(app::state(&config, None).unwrap());
        let listener = app::bind_unix(&dir.join("relay.sock")).unwrap();
        let service = server::router(state).into_make_service_with_connect_info::<Peer>();
        tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
        Self { dir }
    }

    // The status code of a GET with these headers.
    async fn get(&self, path: &str, headers: &[(&str, &str)]) -> u16 {
        let mut stream = tokio::net::UnixStream::connect(self.dir.join("relay.sock"))
            .await
            .unwrap();
        let mut text = format!("GET {path} HTTP/1.1\r\nConnection: close\r\n");
        for (name, value) in headers {
            text.push_str(&format!("{name}: {value}\r\n"));
        }
        stream
            .write_all(format!("{text}\r\n").as_bytes())
            .await
            .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).await.unwrap();
        answer[9..12].parse().unwrap()
    }
}

impl Drop for UnixRelay {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

// The status code of a plain HTTP request with these headers.
async fn http(relay: &Relay, request_line: &str, headers: &[(&str, &str)]) -> u16 {
    http_with_body(relay, request_line, headers, "").await
}

async fn http_with_body(
    relay: &Relay,
    request_line: &str,
    headers: &[(&str, &str)],
    body: &str,
) -> u16 {
    let mut stream = TcpStream::connect(relay.addr).await.unwrap();
    let mut text = format!("{request_line} HTTP/1.1\r\nConnection: close\r\n");
    for (name, value) in headers {
        text.push_str(&format!("{name}: {value}\r\n"));
    }
    text.push_str(&format!("Content-Length: {}\r\n\r\n{body}", body.len()));
    stream.write_all(text.as_bytes()).await.unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).await.unwrap();
    answer[9..12].parse().unwrap()
}

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<TcpStream>>;

// A WebSocket to `path`, or the status code the upgrade was refused with.
async fn ws(relay: &Relay, path: &str, origin: Option<&str>, host: &str) -> Result<Ws, u16> {
    let mut request = format!("ws://{}{path}", relay.addr)
        .into_client_request()
        .unwrap();
    let headers = request.headers_mut();
    headers.insert("host", host.parse().unwrap());
    if let Some(origin) = origin {
        headers.insert("origin", origin.parse().unwrap());
    }
    if path.starts_with("/game") {
        headers.insert("sec-websocket-protocol", "binary".parse().unwrap());
    }
    match tokio_tungstenite::connect_async(request).await {
        Ok((ws, _)) => Ok(ws),
        Err(WsError::Http(response)) => Err(response.status().as_u16()),
        Err(e) => panic!("{e}"),
    }
}

async fn next_binary(ws: &mut Ws) -> Vec<u8> {
    loop {
        let message = tokio::time::timeout(Duration::from_secs(5), ws.next())
            .await
            .expect("a message in time")
            .unwrap()
            .unwrap();
        if let Message::Binary(bytes) = message {
            return bytes.to_vec();
        }
    }
}

#[tokio::test]
async fn upgrades_from_other_origins_or_hosts_are_refused() {
    let r = relay(|_| {}).await;
    assert_eq!(
        ws(&r, "/lobby", Some("https://evil.example"), HOST)
            .await
            .err(),
        Some(403)
    );
    assert_eq!(ws(&r, "/lobby", None, HOST).await.err(), Some(403));
    assert_eq!(
        ws(&r, "/lobby", Some(SITE), "rebound.example").await.err(),
        Some(403)
    );
}

#[tokio::test]
async fn on_a_unix_socket_the_client_is_the_forwarded_address() {
    let r = UnixRelay::start("forwarded").await;
    assert_eq!(r.get("/health", &[("Host", HOST)]).await, 200);
    let page = [("Host", HOST), ("Origin", SITE)];
    assert_eq!(r.get("/content?map=x", &page).await, 400);
    let forwarded = [
        ("Host", HOST),
        ("Origin", SITE),
        ("X-Forwarded-For", "192.0.2.7"),
    ];
    assert_eq!(r.get("/content?map=x", &forwarded).await, 404);
}

#[tokio::test]
async fn health_needs_the_host_only() {
    let r = relay(|_| {}).await;
    assert_eq!(http(&r, "GET /health", &[("Host", HOST)]).await, 200);
    assert_eq!(
        http(&r, "GET /health", &[("Host", "other.example")]).await,
        403
    );
}

#[tokio::test]
async fn preflights_from_allowed_origins_only() {
    let r = relay(|_| {}).await;
    let ok = [("Host", HOST), ("Origin", SITE)];
    assert_eq!(http(&r, "OPTIONS /content", &ok).await, 204);
    let evil = [("Host", HOST), ("Origin", "https://evil.example")];
    assert_eq!(http(&r, "OPTIONS /content", &evil).await, 403);
    assert_eq!(http(&r, "POST /content", &evil).await, 403);
}

#[tokio::test]
async fn a_large_content_request_is_refused_unread() {
    let r = relay(|_| {}).await;
    let json = [
        ("Host", HOST),
        ("Origin", SITE),
        ("Content-Type", "application/json"),
    ];
    let large = format!("{{\"map\": \"{}\"}}", "x".repeat(4096));
    assert_eq!(
        http_with_body(&r, "POST /content", &json, &large).await,
        413
    );
    let small = r#"{"map": "Comet Catcher Remake 1.8"}"#;
    assert_eq!(http_with_body(&r, "POST /content", &json, small).await, 404);
}

#[tokio::test]
async fn content_is_off_without_a_bucket() {
    let r = relay(|_| {}).await;
    let ok = [("Host", HOST), ("Origin", SITE)];
    assert_eq!(http(&r, "GET /content?game=x", &ok).await, 404);
}

#[tokio::test]
async fn lobby_bytes_pass_both_ways() {
    let r = relay(|_| {}).await;
    let mut client = ws(&r, "/lobby", Some(SITE), HOST).await.unwrap();
    let (mut lobby, _) = r.lobby.accept().await.unwrap();
    lobby.write_all(b"TASSERVER 0.38\n").await.unwrap();
    assert_eq!(next_binary(&mut client).await, b"TASSERVER 0.38\n");
    client.send(Message::text("PING\n")).await.unwrap();
    let mut got = [0u8; 5];
    lobby.read_exact(&mut got).await.unwrap();
    assert_eq!(&got, b"PING\n");
}

#[tokio::test]
async fn games_only_to_servers_the_lobby_announced() {
    let r = relay(|_| {}).await;
    let echo = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let port = echo.local_addr().unwrap().port();
    let game_path = format!("/game?host=127.0.0.1&port={port}");
    assert_eq!(ws(&r, &game_path, Some(SITE), HOST).await.err(), Some(403));

    let mut client = ws(&r, "/lobby", Some(SITE), HOST).await.unwrap();
    let (mut lobby, _) = r.lobby.accept().await.unwrap();
    let opened =
        format!("BATTLEOPENED 7 0 0 Host 127.0.0.1 {port} 16 1 0 -1 Spring\t1\tMap\tT\tG\n");
    lobby.write_all(opened.as_bytes()).await.unwrap();
    next_binary(&mut client).await;

    let mut game = ws(&r, &game_path, Some(SITE), HOST).await.unwrap();
    game.send(Message::binary(b"\xff\xff\xff\xffport\x12\x34".to_vec()))
        .await
        .unwrap();
    game.send(Message::binary(b"hello".to_vec())).await.unwrap();
    let mut buf = [0u8; 64];
    let (n, from) = echo.recv_from(&mut buf).await.unwrap();
    assert_eq!(&buf[..n], b"hello");
    echo.send_to(b"world", from).await.unwrap();
    assert_eq!(next_binary(&mut game).await, b"world");

    let other = format!("/game?host=127.0.0.1&port={}", port + 1);
    assert_eq!(ws(&r, &other, Some(SITE), HOST).await.err(), Some(403));
}

// A raw upgrade to `path` from the allowed page, its 101 answer read.
async fn raw_upgrade(relay: &Relay, path: &str) -> TcpStream {
    let mut stream = TcpStream::connect(relay.addr).await.unwrap();
    let request = format!(
        "GET {path} HTTP/1.1\r\nHost: {HOST}\r\nOrigin: {SITE}\r\nUpgrade: websocket\r\n\
         Connection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
         Sec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: binary\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut answer = [0u8; 1024];
    let n = stream.read(&mut answer).await.unwrap();
    assert!(answer[..n].starts_with(b"HTTP/1.1 101"));
    stream
}

// Whether the relay ends the connection within two seconds.
async fn closed_soon(stream: &mut TcpStream) -> bool {
    let mut buf = [0u8; 256];
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    loop {
        match tokio::time::timeout_at(deadline, stream.read(&mut buf)).await {
            Err(_) => return false,
            Ok(Ok(0) | Err(_)) => return true,
            Ok(Ok(_)) => continue, // a close frame
        }
    }
}

#[tokio::test]
async fn an_oversized_lobby_frame_is_refused_from_its_header() {
    let r = relay(|_| {}).await;
    let mut stream = raw_upgrade(&r, "/lobby").await;
    let _lobby = r.lobby.accept().await.unwrap();
    let mut frame = vec![0x82, 0xff];
    frame.extend_from_slice(&(1u64 << 20).to_be_bytes());
    frame.extend_from_slice(&[0; 4]); // the mask
    frame.extend_from_slice(&[b'A'; 1024]);
    stream.write_all(&frame).await.unwrap();
    assert!(closed_soon(&mut stream).await);
}

#[tokio::test]
async fn a_silent_lobby_client_is_closed() {
    let r = relay(|c| c.lobby.idle_seconds = 1).await;
    let _client = ws(&r, "/lobby", Some(SITE), HOST).await.unwrap();
    let (mut lobby, _) = r.lobby.accept().await.unwrap();
    let mut buf = [0u8; 16];
    let read = tokio::time::timeout(Duration::from_secs(3), lobby.read(&mut buf)).await;
    assert_eq!(read.expect("the lobby side closes in time").unwrap(), 0);
}

#[tokio::test]
async fn new_lobby_connections_per_address_are_limited() {
    let r = relay(|c| c.lobby.connects_per_ip_per_minute = 2).await;
    for _ in 0..2 {
        drop(ws(&r, "/lobby", Some(SITE), HOST).await.unwrap());
    }
    assert_eq!(ws(&r, "/lobby", Some(SITE), HOST).await.err(), Some(429));
}

#[tokio::test]
async fn connections_per_address_are_limited() {
    let r = relay(|c| c.lobby.max_per_ip = 1).await;
    let _first = ws(&r, "/lobby", Some(SITE), HOST).await.unwrap();
    assert_eq!(ws(&r, "/lobby", Some(SITE), HOST).await.err(), Some(429));
}

// The relay's /health counts, as JSON text.
async fn health(relay: &Relay) -> serde_json::Value {
    let mut stream = TcpStream::connect(relay.addr).await.unwrap();
    let text = format!("GET /health HTTP/1.1\r\nHost: {HOST}\r\nConnection: close\r\n\r\n");
    stream.write_all(text.as_bytes()).await.unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).await.unwrap();
    serde_json::from_str(answer.split("\r\n\r\n").nth(1).unwrap()).unwrap()
}

async fn wait_for_count(relay: &Relay, kind: &str, count: u64) {
    for _ in 0..100 {
        if health(relay).await[kind] == count {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("{kind} connections never reached {count}");
}

#[tokio::test]
async fn a_closed_page_closes_the_lobby_connection_at_once() {
    let r = relay(|_| {}).await;
    let client = ws(&r, "/lobby", Some(SITE), HOST).await.unwrap();
    let (mut lobby, _) = r.lobby.accept().await.unwrap();
    drop(client); // the tab goes: no close frame
    let mut buf = [0u8; 16];
    let read = tokio::time::timeout(Duration::from_secs(2), lobby.read(&mut buf)).await;
    assert_eq!(read.expect("the lobby side closes in time").unwrap(), 0);
    wait_for_count(&r, "lobby", 0).await;
}

#[tokio::test]
async fn a_closed_game_socket_closes_its_udp_side_at_once() {
    let r = relay(|c| c.game.allow_cidrs = vec!["127.0.0.0/8".parse().unwrap()]).await;
    let echo = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let port = echo.local_addr().unwrap().port();
    let mut game = ws(
        &r,
        &format!("/game?host=127.0.0.1&port={port}"),
        Some(SITE),
        HOST,
    )
    .await
    .unwrap();
    game.send(Message::binary(b"x".to_vec())).await.unwrap();
    wait_for_count(&r, "game", 1).await;
    game.close(None).await.unwrap();
    wait_for_count(&r, "game", 0).await;
}
