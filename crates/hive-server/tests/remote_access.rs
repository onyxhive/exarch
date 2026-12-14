use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use hive_core::Hive;
use hive_server::{ServerHandle, UNAUTHORIZED_CLOSE_CODE, remote_token};
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

type Client = WebSocketStream<MaybeTlsStream<TcpStream>>;

const WAIT: Duration = Duration::from_secs(10);
const LOOPBACK: &str = "127.0.0.1:0";

fn scratch_dir() -> PathBuf {
    let folder = std::env::temp_dir().join(format!("hive-server-it-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    folder
}

fn started_server() -> (Hive, ServerHandle, String) {
    let folder = scratch_dir();
    let hive = Hive::open(&folder).unwrap();
    let token = remote_token(&folder).unwrap();
    let address: SocketAddr = LOOPBACK.parse().unwrap();
    let server = hive_server::start(hive.clone(), address, token.clone()).unwrap();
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

async fn call(client: &mut Client, id: &str, cmd: &str, args: Value) -> Value {
    let request = json!({"type": "call", "id": id, "cmd": cmd, "args": args});
    client.send(Message::text(request.to_string())).await.unwrap();
    next_json(client).await
}

#[tokio::test]
async fn serves_allowed_commands_and_events_to_a_paired_phone_only() {
    let (hive, server, token) = started_server();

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
    let Message::Close(Some(frame)) = next_message(&mut intruder).await else { panic!("expected a close frame") };
    assert_eq!(frame.code, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));

    let (mut anonymous, _) = tokio_tungstenite::connect_async(server.socket_url()).await.unwrap();
    let Message::Close(Some(frame)) = next_message(&mut anonymous).await else { panic!("expected a close frame") };
    assert_eq!(frame.code, CloseCode::from(UNAUTHORIZED_CLOSE_CODE));

    server.stop();
    hive.shutdown();
}
