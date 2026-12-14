use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::HeaderMap;
use axum::http::header::AUTHORIZATION;
use axum::response::Response;
use hive_core::Hive;
use serde_json::{Value, json};
use tokio::sync::{broadcast, mpsc};
use tokio::time::{self, Instant};

use crate::host::tailnet_machines;
use crate::identity::IdentityGate;
use crate::image_refs::{ImageDelivery, PREFER_IMAGE_REFS};
use crate::phone_terminals::{PhoneTerminals, TerminalLease};
use crate::token::{stored_token, tokens_match};
use crate::watch::{ChatWatch, ForwardedEvent, WATCH_CHATS};

pub const UNAUTHORIZED_CLOSE_CODE: u16 = 4401;
pub const REMOTE_COMMANDS: [&str; 59] = [
    "list_chats",
    "get_chat",
    "list_chats_page",
    "chat_counts",
    "list_chats_changed",
    "search_chats",
    "list_workspaces",
    "create_workspace",
    "rename_workspace",
    "set_workspace_logo",
    "load_workspace_logo",
    "reorder_workspaces",
    "add_project_path",
    "remove_project",
    "list_folders",
    "list_tags",
    "create_tag",
    "set_tag_color",
    "attach_tag",
    "detach_tag",
    "list_presets",
    "create_preset",
    "rename_preset",
    "delete_preset",
    "list_schedules",
    "create_schedule",
    "update_schedule",
    "set_schedule_enabled",
    "delete_schedule",
    "run_schedule",
    "create_chat",
    "set_chat_state",
    "send_message",
    "load_chat_history",
    "load_chat_history_page",
    "load_chat_image",
    "interrupt_chat",
    "answer_permission",
    "answer_question",
    "update_chat_options",
    "list_subagents",
    "plan_usage",
    "discover_capabilities",
    "voice_status",
    "prepare_voice",
    "transcribe_audio",
    "send_voice_message",
    "list_dir",
    "read_file",
    "git_status",
    "git_file_diff",
    "git_log",
    "git_commit",
    "git_push",
    "pr_create",
    "usage_costs",
    "machine_health",
    "restart_hive",
    LIST_MACHINES,
];
pub const NOT_ALLOWED_REMOTELY: &str = "not allowed remotely";
const MALFORMED_CALL: &str = "malformed call";
const LIST_MACHINES: &str = "list_machines";
const BEARER_PREFIX: &str = "Bearer ";
const MAX_MESSAGE_BYTES: usize = 16 * 1024 * 1024;
const REPLY_BACKLOG: usize = 64;
const RESYNC_CLOSE_CODE: u16 = 1013;
const UNAUTHORIZED_REASON: &str = "unauthorized";
const RESYNC_REASON: &str = "fell behind, reconnect";
const HEARTBEATS_BEFORE_IDLE: u32 = 3;

#[derive(Clone)]
pub(crate) struct ServerState {
    pub hive: Hive,
    pub data_dir: PathBuf,
    pub hello: Utf8Bytes,
    pub events: broadcast::Sender<ForwardedEvent>,
    pub heartbeat: Duration,
    pub identity: IdentityGate,
    pub phone_terminals: PhoneTerminals,
}

enum Admission {
    Token(String),
    Identity(IpAddr),
}

enum Pulse {
    Alive,
    Silent,
    Revoked,
}

struct Call {
    id: String,
    command: Option<String>,
    args: Value,
}

pub(crate) async fn upgrade(
    State(state): State<ServerState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let admission = admission(&state, &headers, peer.ip()).await;
    ws.max_message_size(MAX_MESSAGE_BYTES).on_upgrade(move |socket| async move {
        let Some(admission) = admission else {
            return close(socket, UNAUTHORIZED_CLOSE_CODE, UNAUTHORIZED_REASON).await;
        };
        serve_client(socket, state, admission).await
    })
}

async fn admission(state: &ServerState, headers: &HeaderMap, peer: IpAddr) -> Option<Admission> {
    let token = presented_token(headers).filter(|token| is_current_token(&state.data_dir, token)).map(str::to_string);
    if let Some(token) = token {
        return Some(Admission::Token(token));
    }
    state.identity.admits(peer).await.then_some(Admission::Identity(peer))
}

fn presented_token(headers: &HeaderMap) -> Option<&str> {
    headers.get(AUTHORIZATION)?.to_str().ok()?.strip_prefix(BEARER_PREFIX)
}

fn is_current_token(data_dir: &Path, presented: &str) -> bool {
    stored_token(data_dir).is_some_and(|stored| tokens_match(presented, &stored))
}

async fn is_revoked(state: &ServerState, admission: &Admission) -> bool {
    match admission {
        Admission::Token(token) => !is_current_token(&state.data_dir, token),
        Admission::Identity(peer) => !state.identity.admits(*peer).await,
    }
}

async fn pulse(state: &ServerState, admission: &Admission, last_heard: Instant) -> Pulse {
    if is_revoked(state, admission).await {
        return Pulse::Revoked;
    }
    if last_heard.elapsed() >= state.heartbeat * HEARTBEATS_BEFORE_IDLE {
        return Pulse::Silent;
    }
    Pulse::Alive
}

async fn close(mut socket: WebSocket, code: u16, reason: &'static str) {
    let frame = CloseFrame { code, reason: Utf8Bytes::from_static(reason) };
    let _ = socket.send(Message::Close(Some(frame))).await;
}

async fn serve_client(mut socket: WebSocket, state: ServerState, admission: Admission) {
    let mut events = state.events.subscribe();
    let (replier, mut replies) = mpsc::channel::<Utf8Bytes>(REPLY_BACKLOG);
    let mut heartbeat = time::interval_at(Instant::now() + state.heartbeat, state.heartbeat);
    let mut last_heard = Instant::now();
    let mut watch = ChatWatch::default();
    let mut images = ImageDelivery::default();
    let terminals = state.phone_terminals.lease();
    if socket.send(Message::Text(state.hello.clone())).await.is_err() {
        return;
    }
    loop {
        let outgoing = tokio::select! {
            incoming = socket.recv() => {
                last_heard = Instant::now();
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        let Some(call) = parse_call(text.as_str()) else { continue };
                        match call.command.as_deref() {
                            Some(WATCH_CHATS) => Message::Text(result_message(&call.id, watch.replace(&call.args))),
                            Some(PREFER_IMAGE_REFS) => {
                                images = ImageDelivery::Refs;
                                Message::Text(result_message(&call.id, Ok(Value::Null)))
                            }
                            Some(command) if TerminalLease::is_terminal_command(command) => {
                                Message::Text(result_message(&call.id, terminals.answer(command, &call.args).await))
                            }
                            _ => {
                                answer(&state.hive, call, images, &replier);
                                continue;
                            }
                        }
                    }
                    Some(Ok(Message::Close(_))) | Some(Err(_)) | None => return,
                    Some(Ok(_)) => continue,
                }
            },
            Some(reply) = replies.recv() => Message::Text(reply),
            () = terminals.woken() => {
                if send_texts(&mut socket, terminals.take_output()).await.is_err() {
                    return;
                }
                continue;
            },
            event = events.recv() => match event {
                Ok(event) if watch.wants(&event) => Message::Text(event.message()),
                Ok(_) => continue,
                Err(_) => return close(socket, RESYNC_CLOSE_CODE, RESYNC_REASON).await,
            },
            _ = heartbeat.tick() => match pulse(&state, &admission, last_heard).await {
                Pulse::Alive => Message::Ping(Bytes::new()),
                Pulse::Silent => return,
                Pulse::Revoked => return close(socket, UNAUTHORIZED_CLOSE_CODE, UNAUTHORIZED_REASON).await,
            },
        };
        if socket.send(outgoing).await.is_err() {
            return;
        }
    }
}

async fn send_texts(socket: &mut WebSocket, texts: Vec<Utf8Bytes>) -> Result<(), axum::Error> {
    for text in texts {
        socket.send(Message::Text(text)).await?;
    }
    Ok(())
}

fn parse_call(text: &str) -> Option<Call> {
    let message: Value = serde_json::from_str(text).ok()?;
    let id = message.get("id")?.as_str()?.to_string();
    let is_call = message.get("type").and_then(Value::as_str) == Some("call");
    let command = message.get("cmd").and_then(Value::as_str).filter(|_| is_call).map(str::to_string);
    let args = message.get("args").cloned().unwrap_or_else(|| json!({}));
    Some(Call { id, command, args })
}

fn answer(hive: &Hive, call: Call, images: ImageDelivery, replier: &mpsc::Sender<Utf8Bytes>) {
    let hive = hive.clone();
    let replier = replier.clone();
    tokio::spawn(async move {
        let reshape = images.reshape_for(call.command.as_deref());
        let mut outcome = run_call(hive, call.command, call.args).await;
        if let (Some(reshape), Ok(result)) = (reshape, outcome.as_mut()) {
            reshape(result);
        }
        let _ = replier.send(result_message(&call.id, outcome)).await;
    });
}

async fn run_call(hive: Hive, command: Option<String>, args: Value) -> Result<Value, String> {
    let command = command.ok_or(MALFORMED_CALL)?;
    if !REMOTE_COMMANDS.contains(&command.as_str()) {
        return Err(NOT_ALLOWED_REMOTELY.to_string());
    }
    if command == LIST_MACHINES {
        return list_machines().await;
    }
    tokio::task::spawn_blocking(move || hive.dispatch(&command, &args)).await.map_err(|error| error.to_string())?
}

async fn list_machines() -> Result<Value, String> {
    let machines = tokio::task::spawn_blocking(tailnet_machines).await.map_err(|error| error.to_string())??;
    serde_json::to_value(machines).map_err(|error| error.to_string())
}

fn result_message(id: &str, outcome: Result<Value, String>) -> Utf8Bytes {
    let message = match outcome {
        Ok(data) => json!({"type": "result", "id": id, "ok": true, "data": data}),
        Err(error) => json!({"type": "result", "id": id, "ok": false, "error": error}),
    };
    message.to_string().into()
}

#[cfg(test)]
pub(crate) mod tests {
    use std::sync::Arc;

    use axum::Router;
    use axum::routing::get;
    use futures_util::StreamExt;
    use tokio_tungstenite::tungstenite::Message as PhoneMessage;
    use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
    use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

    use super::*;
    use crate::identity::Tailnet;
    use crate::identity::tests::{FakeTailnet, OWNER_WHOIS, STRANGER_WHOIS, owner_only};
    use crate::phone_terminals::TERMINAL_GRACE;

    type Phone = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

    const QUICK_HEARTBEAT: Duration = Duration::from_millis(100);
    const WAIT: Duration = Duration::from_secs(10);
    const LOOPBACK: &str = "127.0.0.1:0";
    const HELLO: &str = r#"{"type":"hello"}"#;

    pub(crate) async fn served_on_loopback(state: ServerState) -> SocketAddr {
        let listener = tokio::net::TcpListener::bind(LOOPBACK).await.unwrap();
        let address = listener.local_addr().unwrap();
        let app = Router::new().route("/ws", get(upgrade)).with_state(state);
        tokio::spawn(
            async move { axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await },
        );
        address
    }

    async fn next_message(phone: &mut Phone) -> PhoneMessage {
        time::timeout(WAIT, phone.next()).await.expect("server went quiet").expect("socket ended").unwrap()
    }

    async fn next_close_code(phone: &mut Phone) -> CloseCode {
        let closed = async {
            loop {
                match next_message(phone).await {
                    PhoneMessage::Close(Some(frame)) => return frame.code,
                    PhoneMessage::Ping(_) => continue,
                    other => panic!("expected a close frame, got {other:?}"),
                }
            }
        };
        time::timeout(WAIT, closed).await.expect("server kept the phone signed in")
    }

    #[tokio::test]
    async fn an_identity_session_is_signed_out_once_tailscale_stops_vouching_for_it() {
        let folder = std::env::temp_dir().join(format!("hive-server-identity-recheck-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        let hive = Hive::open(&folder).unwrap();
        let tailnet = FakeTailnet::answering(Some(OWNER_WHOIS));
        let identity =
            IdentityGate::with_tailnet(owner_only(), Arc::clone(&tailnet) as Arc<dyn Tailnet>, Duration::ZERO);
        let (events, _) = broadcast::channel(1);
        let hello = Utf8Bytes::from_static(HELLO);
        let phone_terminals = PhoneTerminals::new(hive.clone(), TERMINAL_GRACE);
        let state = ServerState {
            hive: hive.clone(),
            data_dir: folder,
            hello,
            events,
            heartbeat: QUICK_HEARTBEAT,
            identity,
            phone_terminals,
        };
        let address = served_on_loopback(state).await;

        let (mut phone, _) = tokio_tungstenite::connect_async(format!("ws://{address}/ws")).await.unwrap();
        assert_eq!(next_message(&mut phone).await, PhoneMessage::text(HELLO));
        assert!(matches!(next_message(&mut phone).await, PhoneMessage::Ping(_)));

        tailnet.answer(Some(STRANGER_WHOIS));
        assert_eq!(next_close_code(&mut phone).await, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));

        hive.shutdown();
    }
}
