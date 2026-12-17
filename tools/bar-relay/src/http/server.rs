// The relay's HTTP side:
//   GET  /health                      liveness and counts (Host checked; no Origin needed)
//   GET  /lobby                       WebSocket to BAR's lobby (net/lobby.rs)
//   GET  /game?host=IP&port=PORT      WebSocket to a game server (net/game.rs, endpoints.rs)
//   GET  /content?game=G&map=M        where a game version and a map stand (reads only)
//   POST /content {"game":G,"map":M}  fetch what the bucket lacks (content/service.rs)
// Every other request, and every WebSocket upgrade, passes `guard` first (access.rs): an
// allowed Origin and Host, else 403 with no CORS headers and no WebSocket; on the Unix socket,
// also a client address (X-Forwarded-For), else 400.

use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Instant;

use axum::body::Body;
use axum::extract::ws::WebSocketUpgrade;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;

use super::access::{Access, Peer, log_ip};
use super::refusals::{Refusals, shown};
use crate::content::failure::Failure;
use crate::content::service::Content;
use crate::content::source::BarHttp;
use crate::content::store::R2;
use crate::net::endpoints::Endpoints;
use crate::net::game::{self, GameLimits};
use crate::net::limits::{ConnectRate, RequestRate, Slots};
use crate::net::lobby::Lobby;

pub type LiveContent = Content<R2, BarHttp>;

pub struct AppState {
    pub access: Access,
    pub refusals: Refusals,
    pub lobby: Lobby,
    pub lobby_slots: Arc<Slots>,
    pub lobby_connects: ConnectRate,
    pub game_limits: GameLimits,
    pub game_slots: Arc<Slots>,
    pub endpoints: Arc<Endpoints>,
    pub content: Option<Arc<LiveContent>>,
    pub content_rate: RequestRate,
}

/// The client's address, as `guard` found it.
#[derive(Debug, Clone, Copy)]
struct ClientIp(IpAddr);

// The largest lobby message (and frame: a frame is buffered whole before it is checked).
const LOBBY_MESSAGE: usize = 64 * 1024;
// The largest request body: a content request is a game version and a map name, some 500 bytes
// at most.
const MAX_BODY: usize = 1024;

pub fn router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/lobby", get(lobby))
        .route("/game", get(game))
        .route("/content", get(content_status).post(content_request))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .layer(middleware::from_fn_with_state(Arc::clone(&state), guard))
        .with_state(state)
}

fn header_str(headers: &HeaderMap, name: header::HeaderName) -> Option<&str> {
    headers.get(name).and_then(|v| v.to_str().ok())
}

fn forbidden() -> Response {
    StatusCode::FORBIDDEN.into_response()
}

async fn guard(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<Peer>,
    mut request: Request,
    next: Next,
) -> Response {
    let headers = request.headers();
    let forwarded = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok());
    let ip = state.access.client_ip(peer, forwarded);
    if !state.access.host_allowed(header_str(headers, header::HOST)) {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            let client = ip.map_or_else(|| "unknown".into(), log_ip);
            tracing::info!(target: "access", client, unlogged, "refused: host");
        }
        return forbidden();
    }
    if request.uri().path() == "/health" {
        return next.run(request).await;
    }
    let Some(ip) = ip else {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            tracing::info!(target: "access", unlogged, "refused: no client address");
        }
        return StatusCode::BAD_REQUEST.into_response();
    };
    let origin = header_str(headers, header::ORIGIN).map(String::from);
    if !state.access.origin_allowed(origin.as_deref()) {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            let origin = shown(origin.as_deref().unwrap_or("(none)"));
            let path = shown(request.uri().path());
            tracing::info!(target: "access", client = %log_ip(ip), origin, path, unlogged, "refused: origin");
        }
        return forbidden();
    }
    let origin = HeaderValue::from_str(origin.as_deref().unwrap_or_default()).ok();
    let mut response = if request.method() == Method::OPTIONS {
        preflight()
    } else {
        request.extensions_mut().insert(ClientIp(ip));
        next.run(request).await
    };
    if let Some(origin) = origin {
        let headers = response.headers_mut();
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(header::VARY, HeaderValue::from_static("origin"));
    }
    response
}

fn preflight() -> Response {
    Response::builder()
        .status(StatusCode::NO_CONTENT)
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, POST")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "content-type")
        .header(header::ACCESS_CONTROL_MAX_AGE, "600")
        .body(Body::empty())
        .expect("a static response")
}

async fn health(State(state): State<Arc<AppState>>) -> Response {
    Json(serde_json::json!({
        "ok": true,
        "version": env!("CARGO_PKG_VERSION"),
        "lobby": state.lobby_slots.in_use(),
        "game": state.game_slots.in_use(),
        "announced": state.endpoints.known(),
        "content": state.content.is_some(),
    }))
    .into_response()
}

async fn lobby(
    State(state): State<Arc<AppState>>,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
    ws: WebSocketUpgrade,
) -> Response {
    if !state.lobby_connects.allow(ip, Instant::now()) {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            tracing::info!(target: "lobby", client = %log_ip(ip), unlogged, "refused: connect rate");
        }
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    let Some(slot) = state.lobby_slots.acquire(ip) else {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            tracing::info!(target: "lobby", client = %log_ip(ip), unlogged, "refused: too many connections");
        }
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    ws.max_message_size(LOBBY_MESSAGE)
        .max_frame_size(LOBBY_MESSAGE)
        .on_upgrade(move |socket| async move {
            let started = Instant::now();
            let upstream = match state.lobby.connect().await {
                Ok(upstream) => upstream,
                Err(e) => {
                    tracing::warn!(target: "lobby", client = %log_ip(ip), error = %e, "lobby unreachable");
                    return;
                }
            };
            tracing::info!(target: "lobby", client = %log_ip(ip), "open");
            let counts = state.lobby.relay(socket, upstream, &state.endpoints).await;
            tracing::info!(target: "lobby", client = %log_ip(ip), seconds = started.elapsed().as_secs(),
                up = counts.up_bytes, down = counts.down_bytes, announced = counts.announced, "closed");
            drop(slot);
        })
}

#[derive(Debug, Deserialize)]
struct GameQuery {
    host: IpAddr,
    port: u16,
}

async fn game(
    State(state): State<Arc<AppState>>,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
    query: Result<Query<GameQuery>, axum::extract::rejection::QueryRejection>,
    ws: WebSocketUpgrade,
) -> Response {
    let Ok(Query(query)) = query else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let server = SocketAddr::new(query.host, query.port);
    if !state.endpoints.allowed(server, Instant::now()) {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            tracing::info!(target: "game", client = %log_ip(ip), %server, unlogged, "refused: not a game server BAR announced");
        }
        return forbidden();
    }
    let Some(slot) = state.game_slots.acquire(ip) else {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            tracing::info!(target: "game", client = %log_ip(ip), unlogged, "refused: too many connections");
        }
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    let limits = state.game_limits;
    ws.protocols(["binary"])
        .max_message_size(limits.max_datagram)
        .max_frame_size(limits.max_datagram)
        .on_upgrade(move |socket| async move {
            let started = Instant::now();
            let udp = match game::bind_to(server).await {
                Ok(udp) => udp,
                Err(e) => {
                    tracing::warn!(target: "game", %server, error = %e, "no socket");
                    return;
                }
            };
            tracing::info!(target: "game", client = %log_ip(ip), %server, "open");
            let c = game::relay(socket, udp, limits).await;
            tracing::info!(target: "game", client = %log_ip(ip), %server, seconds = started.elapsed().as_secs(),
                up_datagrams = c.up_datagrams, up_bytes = c.up_bytes, down_datagrams = c.down_datagrams,
                down_bytes = c.down_bytes, dropped = c.dropped, "closed");
            drop(slot);
        })
}

#[derive(Debug, Deserialize)]
struct ContentQuery {
    game: Option<String>,
    map: Option<String>,
}

async fn content_status(
    State(state): State<Arc<AppState>>,
    Query(query): Query<ContentQuery>,
) -> Response {
    let Some(content) = &state.content else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match content
        .status(query.game.as_deref(), query.map.as_deref())
        .await
    {
        Ok(answer) => no_store(Json(answer).into_response()),
        Err(e) => unavailable(&e),
    }
}

async fn content_request(
    State(state): State<Arc<AppState>>,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
    body: Result<Json<ContentQuery>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let query = match body {
        Ok(Json(query)) => query,
        Err(rejection) => return rejection.status().into_response(),
    };
    let Some(content) = &state.content else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !state.content_rate.allow(ip, Instant::now()) {
        if let Some(unlogged) = state.refusals.log(Instant::now()) {
            tracing::info!(target: "content", client = %log_ip(ip), unlogged, "refused: request rate");
        }
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    tracing::info!(target: "content", client = %log_ip(ip), game = ?query.game, map = ?query.map, "asked");
    match content
        .request(ip, query.game.as_deref(), query.map.as_deref())
        .await
    {
        Ok(answer) => no_store(Json(answer).into_response()),
        Err(e) => (StatusCode::BAD_REQUEST, e).into_response(),
    }
}

fn no_store(mut response: Response) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn unavailable(error: &Failure) -> Response {
    tracing::warn!(target: "content", %error, "store unavailable");
    StatusCode::SERVICE_UNAVAILABLE.into_response()
}
