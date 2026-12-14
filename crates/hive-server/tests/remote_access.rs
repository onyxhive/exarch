use std::collections::BTreeSet;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use hive_core::Hive;
use hive_server::{HEARTBEAT, ServerHandle, ServerOptions, UNAUTHORIZED_CLOSE_CODE, remote_token, rotate_remote_token};
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Client = WebSocketStream<MaybeTlsStream<TcpStream>>;

const WAIT: Duration = Duration::from_secs(10);
const LOOPBACK: &str = "127.0.0.1:0";
const QUICK_HEARTBEAT: Duration = Duration::from_millis(200);

fn scratch_dir(label: &str) -> PathBuf {
    let folder = std::env::temp_dir().join(format!("hive-server-it-{label}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    folder
}

fn started_server(label: &str, heartbeat: Duration) -> (Hive, ServerHandle, String) {
    started_server_allowing(label, heartbeat, BTreeSet::new())
}

fn started_server_allowing(
    label: &str,
    heartbeat: Duration,
    allowed_logins: BTreeSet<String>,
) -> (Hive, ServerHandle, String) {
    let folder = scratch_dir(label);
    let hive = Hive::open(&folder).unwrap();
    let token = remote_token(&folder).unwrap();
    let address: SocketAddr = LOOPBACK.parse().unwrap();
    let server = hive_server::start(hive.clone(), ServerOptions { address, heartbeat, allowed_logins }).unwrap();
    (hive, server, token)
}

async fn connect(server: &ServerHandle, token: &str) -> Client {
    let mut request = server.socket_url().into_client_request().unwrap();
    request.headers_mut().insert("Authorization", format!("Bearer {token}").parse().unwrap());
    let (client, _) = tokio_tungstenite::connect_async(request).await.unwrap();
    client
}

async fn next_message(client: &mut Client) -> Message {
    tokio::time::timeout(WAIT, client.next()).await.expect("server went quiet").expect("socket ended").unwrap()
}

async fn next_json(client: &mut Client) -> Value {
    let Message::Text(text) = next_message(client).await else { panic!("expected a text message") };
    serde_json::from_str(text.as_str()).unwrap()
}

async fn next_close_code(client: &mut Client) -> CloseCode {
    let closed = async {
        loop {
            match client.next().await.expect("socket ended").unwrap() {
                Message::Close(Some(frame)) => return frame.code,
                Message::Ping(_) => continue,
                other => panic!("expected a close frame, got {other:?}"),
            }
        }
    };
    tokio::time::timeout(WAIT, closed).await.expect("server never closed the socket")
}

async fn has_ended(client: &mut Client) -> bool {
    let drained = async {
        while let Some(Ok(message)) = client.next().await {
            if !matches!(message, Message::Ping(_)) {
                return false;
            }
        }
        true
    };
    tokio::time::timeout(WAIT, drained).await.expect("server kept the phone connected")
}

async fn call(client: &mut Client, id: &str, cmd: &str, args: Value) -> Value {
    let request = json!({"type": "call", "id": id, "cmd": cmd, "args": args});
    client.send(Message::text(request.to_string())).await.unwrap();
    next_json(client).await
}

#[tokio::test]
async fn serves_allowed_commands_and_events_to_a_paired_phone_only() {
    let (hive, server, token) = started_server("serve", HEARTBEAT);

    let mut client = connect(&server, &token).await;
    let hello = next_json(&mut client).await;
    assert_eq!(hello["type"], "hello");
    assert!(hello["hive"]["name"].as_str().is_some_and(|name| !name.is_empty()));
    assert_eq!(hello["hive"]["version"], env!("CARGO_PKG_VERSION"));

    let chats = call(&mut client, "1", "list_chats", json!({})).await;
    assert_eq!(chats, json!({"type": "result", "id": "1", "ok": true, "data": []}));

    let refused = call(&mut client, "2", "terminal_open", json!({})).await;
    assert_eq!(refused, json!({"type": "result", "id": "2", "ok": false, "error": "not allowed remotely"}));

    client.send(Message::text("{not json")).await.unwrap();
    let malformed = call(&mut client, "3", "list_workspaces", json!({})).await;
    assert_eq!(malformed["id"], "3");
    assert_eq!(malformed["ok"], true);

    let answer = json!({"chatId": "missing", "requestId": "r1", "decision": "once"});
    let unsuggested = call(&mut client, "4", "answer_permission", answer).await;
    let error = unsuggested["error"].as_str().unwrap();
    assert!(!error.starts_with("invalid argument"), "{error}");

    hive.emit("terminal-output", &json!({"id": "t1", "data": "secret"}));
    hive.emit("terminal-exited", &json!({"id": "t1"}));
    hive.emit("script-output", &json!({"id": "s1", "data": "secret"}));
    hive.emit("script-exited", &json!({"id": "s1"}));
    hive.emit("chat-updated", &json!({"id": "c1", "title": "Hello"}));
    let event = next_json(&mut client).await;
    assert_eq!(event, json!({"type": "event", "name": "chat-updated", "payload": {"id": "c1", "title": "Hello"}}));

    let mut intruder = connect(&server, &"0".repeat(64)).await;
    assert_eq!(next_close_code(&mut intruder).await, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));

    let (mut anonymous, _) = tokio_tungstenite::connect_async(server.socket_url()).await.unwrap();
    assert_eq!(next_close_code(&mut anonymous).await, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn pages_sessions_remotely_and_pushes_workspace_changes() {
    let (hive, server, token) = started_server("pages", HEARTBEAT);
    let mut client = connect(&server, &token).await;
    next_json(&mut client).await;

    let page = call(&mut client, "1", "list_chats_page", json!({"states": ["running", "review"]})).await;
    assert_eq!(page["data"], json!({"chats": [], "nextCursor": null}));
    let counts = call(&mut client, "2", "chat_counts", json!({})).await;
    assert_eq!(counts["data"]["done"], 0);

    let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
    hive.rename_workspace(&workspace_id, "Renamed on the Mac").unwrap();
    let event = next_json(&mut client).await;
    assert_eq!(event, json!({"type": "event", "name": "workspaces-updated", "payload": null}));

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn rotating_the_token_file_signs_out_every_phone() {
    let (hive, server, token) = started_server("rotate", QUICK_HEARTBEAT);
    let mut phone = connect(&server, &token).await;
    assert_eq!(next_json(&mut phone).await["type"], "hello");

    let rotated = rotate_remote_token(hive.data_dir()).unwrap();

    let mut stale = connect(&server, &token).await;
    assert_eq!(next_close_code(&mut stale).await, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));
    let mut fresh = connect(&server, &rotated).await;
    assert_eq!(next_json(&mut fresh).await["type"], "hello");
    assert_eq!(next_close_code(&mut phone).await, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));
    assert!(matches!(next_message(&mut fresh).await, Message::Ping(_)));

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn drops_a_phone_that_stops_answering_pings() {
    let (hive, server, token) = started_server("idle", QUICK_HEARTBEAT);
    let mut phone = connect(&server, &token).await;
    assert_eq!(next_json(&mut phone).await["type"], "hello");

    tokio::time::sleep(QUICK_HEARTBEAT * 6).await;
    assert!(has_ended(&mut phone).await);

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn a_peer_tailscale_cannot_vouch_for_still_needs_the_token() {
    let allowed = BTreeSet::from([String::from("owner@example.com")]);
    let (hive, server, token) = started_server_allowing("identity", HEARTBEAT, allowed);

    let (mut anonymous, _) = tokio_tungstenite::connect_async(server.socket_url()).await.unwrap();
    assert_eq!(next_close_code(&mut anonymous).await, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));
    let mut paired = connect(&server, &token).await;
    assert_eq!(next_json(&mut paired).await["type"], "hello");

    server.stop();
    hive.shutdown();
}
