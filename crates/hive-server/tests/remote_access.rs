use std::collections::BTreeSet;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use hive_core::Hive;
use hive_core::workspaces::logo_digest;
use hive_server::{
    HEARTBEAT, REMOTE_COMMANDS, ServerHandle, ServerOptions, UNAUTHORIZED_CLOSE_CODE, remote_token, rotate_remote_token,
};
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

    let refused = call(&mut client, "2", "git_checkout", json!({})).await;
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

const WORKSPACE_MANAGEMENT: [&str; 11] = [
    "create_workspace",
    "rename_workspace",
    "set_workspace_logo",
    "reorder_workspaces",
    "add_project_path",
    "remove_project",
    "list_folders",
    "create_tag",
    "set_tag_color",
    "attach_tag",
    "detach_tag",
];

async fn sent(client: &mut Client, id: &str, cmd: &str, args: Value) -> (Value, Value) {
    let request = json!({"type": "call", "id": id, "cmd": cmd, "args": args});
    client.send(Message::text(request.to_string())).await.unwrap();
    let first = next_json(client).await;
    let second = next_json(client).await;
    if first["type"] == "result" { (first, second) } else { (second, first) }
}

#[tokio::test]
async fn lets_a_phone_manage_workspaces_and_projects_and_announces_each_change() {
    assert!(WORKSPACE_MANAGEMENT.iter().all(|command| REMOTE_COMMANDS.contains(command)));
    let (hive, server, token) = started_server("manage", HEARTBEAT);
    let mut client = connect(&server, &token).await;
    next_json(&mut client).await;
    let changed = json!({"type": "event", "name": "workspaces-updated", "payload": null});

    let (created, event) = sent(&mut client, "1", "create_workspace", json!({"name": " Ops "})).await;
    assert_eq!(created["data"]["name"], "Ops");
    assert_eq!(event, changed);

    let folder = scratch_dir("manage-project");
    std::fs::create_dir_all(folder.join("api")).unwrap();
    let listing = call(&mut client, "2", "list_folders", json!({"path": folder})).await;
    assert_eq!(listing["data"]["folders"][0]["name"], "api");
    let project_path = listing["data"]["folders"][0]["path"].clone();

    let args = json!({"workspaceId": created["data"]["id"], "path": project_path});
    let (added, event) = sent(&mut client, "3", "add_project_path", args).await;
    assert_eq!(added["data"]["name"], "api");
    assert_eq!(event, changed);

    let blank =
        call(&mut client, "4", "rename_workspace", json!({"workspaceId": created["data"]["id"], "name": "  "})).await;
    assert_eq!(blank["ok"], false);

    let (removed, event) = sent(&mut client, "5", "remove_project", json!({"projectId": added["data"]["id"]})).await;
    assert_eq!(removed["ok"], true);
    assert_eq!(event, changed);
    assert!(hive.list_workspaces().unwrap()[1].projects.is_empty());

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn lets_a_phone_save_rename_and_delete_session_presets_and_announces_each_change() {
    let (hive, server, token) = started_server("presets", HEARTBEAT);
    let folder = scratch_dir("presets-project");
    std::fs::create_dir_all(&folder).unwrap();
    let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
    let project = hive.add_project(&workspace_id, &folder).unwrap();
    let mut client = connect(&server, &token).await;
    next_json(&mut client).await;
    let changed = json!({"type": "event", "name": "presets-updated", "payload": null});
    let options = json!({"command": "claude", "model": "opus", "effort": "high", "permissionMode": "plan",
        "fastMode": false, "ultracode": false, "agent": ""});
    let draft = json!({"name": "Review", "projectId": project.id, "options": options, "prompt": "Review the PR"});

    let (created, event) = sent(&mut client, "1", "create_preset", json!({"draft": draft})).await;
    assert_eq!(created["data"]["workspaceId"], workspace_id.as_str());
    assert_eq!(event, changed);
    let listed = call(&mut client, "2", "list_presets", json!({})).await;
    assert_eq!(listed["data"], json!([created["data"]]));

    let rename = json!({"presetId": created["data"]["id"], "name": "Triage"});
    let (renamed, event) = sent(&mut client, "3", "rename_preset", rename).await;
    assert_eq!(renamed["data"]["name"], "Triage");
    assert_eq!(event, changed);

    let (deleted, event) = sent(&mut client, "4", "delete_preset", json!({"presetId": created["data"]["id"]})).await;
    assert_eq!(deleted["ok"], true);
    assert_eq!(event, changed);
    assert!(hive.list_presets().unwrap().is_empty());

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn lets_a_phone_save_switch_edit_and_delete_schedules_and_announces_each_change() {
    let (hive, server, token) = started_server("schedules", HEARTBEAT);
    let folder = scratch_dir("schedules-project");
    std::fs::create_dir_all(&folder).unwrap();
    let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
    let project = hive.add_project(&workspace_id, &folder).unwrap();
    let mut client = connect(&server, &token).await;
    next_json(&mut client).await;
    let changed = json!({"type": "event", "name": "schedules-updated", "payload": null});
    let options = json!({"command": "claude", "model": "opus", "effort": "high", "permissionMode": "plan",
        "fastMode": false, "ultracode": false, "agent": ""});
    let mut draft = json!({"name": "Nightly", "enabled": true, "timing": {"kind": "daily", "time": "02:00"},
        "projectId": project.id, "options": options, "prompt": "Triage new issues", "skipIfRunning": true});

    let (created, event) = sent(&mut client, "1", "create_schedule", json!({"draft": draft})).await;
    assert_eq!(created["data"]["workspaceId"], workspace_id.as_str());
    assert!(created["data"]["nextRunAt"].is_i64());
    assert_eq!(event, changed);
    let listed = call(&mut client, "2", "list_schedules", json!({})).await;
    assert_eq!(listed["data"], json!([created["data"]]));

    let switch = json!({"scheduleId": created["data"]["id"], "enabled": false});
    let (switched, event) = sent(&mut client, "3", "set_schedule_enabled", switch).await;
    assert_eq!(
        (switched["data"]["enabled"].clone(), switched["data"]["nextRunAt"].clone()),
        (json!(false), Value::Null)
    );
    assert_eq!(event, changed);

    draft["timing"] = json!({"kind": "every", "amount": 2, "unit": "minutes"});
    let refused =
        call(&mut client, "4", "update_schedule", json!({"scheduleId": created["data"]["id"], "draft": draft})).await;
    assert_eq!(refused["ok"], false);

    let (deleted, event) =
        sent(&mut client, "5", "delete_schedule", json!({"scheduleId": created["data"]["id"]})).await;
    assert_eq!(deleted["ok"], true);
    assert_eq!(event, changed);
    assert!(hive.list_schedules().unwrap().is_empty());

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn lets_a_phone_read_usage_costs_and_restart_the_hive_after_announcing_it() {
    let (hive, server, token) = started_server("restart", HEARTBEAT);
    let mut client = connect(&server, &token).await;
    next_json(&mut client).await;
    assert!(
        ["usage_costs", "machine_health", "restart_hive", "register_push", "unregister_push"]
            .iter()
            .all(|command| REMOTE_COMMANDS.contains(command))
    );

    let costs = call(&mut client, "1", "usage_costs", json!({})).await;
    assert_eq!(costs["data"]["accounts"].as_array().map(Vec::len), Some(3), "{costs}");

    let unsupported = call(&mut client, "2", "restart_hive", json!({})).await;
    assert!(unsupported["error"].as_str().unwrap().contains("can't restart itself"), "{unsupported}");
    let malformed = call(&mut client, "3", "restart_hive", json!({"force": 1})).await;
    assert!(malformed["error"].as_str().unwrap().starts_with("invalid arguments"), "{malformed}");

    let (restarts, restarted) = std::sync::mpsc::channel();
    hive.on_restart_request(move || {
        let _ = restarts.send(());
    });
    let (result, event) = sent(&mut client, "4", "restart_hive", json!({"force": false})).await;
    assert_eq!(result, json!({"type": "result", "id": "4", "ok": true, "data": null}));
    assert_eq!(event, json!({"type": "event", "name": "hive-restarting", "payload": {"stoppedAgents": 0}}));
    assert!(restarted.recv_timeout(WAIT).is_ok());

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn lets_a_phone_check_voice_and_announces_voice_preparation() {
    let (hive, server, token) = started_server("voice", HEARTBEAT);
    let mut client = connect(&server, &token).await;
    next_json(&mut client).await;

    let status = call(&mut client, "1", "voice_status", json!({})).await;
    assert_eq!(status["data"], json!({"state": "notDownloaded", "model": "base"}));

    let clip = json!({"audioBase64": "aGk=", "mimeType": "audio/ogg"});
    let refused = call(&mut client, "2", "transcribe_audio", clip.clone()).await;
    assert!(refused["error"].as_str().unwrap().starts_with("invalid input"), "{refused}");
    let unsent = call(&mut client, "3", "send_voice_message", clip).await;
    assert!(unsent["error"].as_str().unwrap().starts_with("invalid argument `chatId`"), "{unsent}");

    let progress = json!({"state": "downloading", "model": "base", "receivedBytes": 1, "totalBytes": 2});
    hive.emit("voice-status", &progress);
    assert_eq!(next_json(&mut client).await, json!({"type": "event", "name": "voice-status", "payload": progress}));

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn lets_a_phone_browse_project_files_without_escaping_the_folder_or_reading_secrets() {
    let (hive, server, token) = started_server("files", HEARTBEAT);
    let folder = scratch_dir("files-project");
    std::fs::create_dir_all(folder.join("src")).unwrap();
    std::fs::write(folder.join("src/main.rs"), "fn main() {}").unwrap();
    std::fs::write(folder.join(".env"), "TOKEN=1").unwrap();
    let project = hive.add_project(&hive.list_workspaces().unwrap()[0].id, &folder).unwrap();
    let target = json!({"project": project.id});
    let mut client = connect(&server, &token).await;
    next_json(&mut client).await;

    let listing = call(&mut client, "1", "list_dir", json!({"target": target, "relPath": ""})).await;
    let names: Vec<_> = listing["data"].as_array().unwrap().iter().map(|entry| entry["name"].clone()).collect();
    assert_eq!(names, vec![json!("src"), json!(".env")]);
    assert_eq!(listing["data"][1]["isSecret"], true);

    let source = call(&mut client, "2", "read_file", json!({"target": target, "relPath": "src/main.rs"})).await;
    assert_eq!(source["data"]["text"], "fn main() {}");
    let secret = call(&mut client, "3", "read_file", json!({"target": target, "relPath": ".env"})).await;
    assert!(secret["error"].as_str().unwrap().contains("secret-file"), "{secret}");
    let escape = call(&mut client, "4", "read_file", json!({"target": target, "relPath": "../outside"})).await;
    assert_eq!(escape["ok"], false);
    let unknown = call(&mut client, "5", "list_dir", json!({"target": {"path": "/"}, "relPath": ""})).await;
    assert!(unknown["error"].as_str().unwrap().starts_with("invalid argument `target`"), "{unknown}");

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

fn text_delta(chat_id: &str) -> Value {
    json!({"chatId": chat_id, "event": {"kind": "textDelta", "messageId": "m1", "index": 0, "text": "hi"}})
}

async fn chat_ids_until_marker(client: &mut Client) -> Vec<String> {
    let mut chat_ids = Vec::new();
    loop {
        let message = next_json(client).await;
        if message["name"] == "chat-updated" {
            return chat_ids;
        }
        chat_ids.push(message["payload"]["chatId"].as_str().unwrap().to_string());
    }
}

#[tokio::test]
async fn streams_chat_events_only_for_the_chats_a_phone_watches() {
    let (hive, server, token) = started_server("watch", HEARTBEAT);
    let mut legacy = connect(&server, &token).await;
    let mut watching = connect(&server, &token).await;
    assert_eq!(next_json(&mut legacy).await["type"], "hello");
    assert_eq!(next_json(&mut watching).await["type"], "hello");

    let watched = call(&mut watching, "1", "watch_chats", json!({"chatIds": ["c1"]})).await;
    assert_eq!(watched, json!({"type": "result", "id": "1", "ok": true, "data": null}));
    let refused = call(&mut watching, "2", "watch_chats", json!({"chatIds": "c1"})).await;
    assert_eq!(refused["ok"], false);

    hive.emit("chat-event", &text_delta("c2"));
    hive.emit("chat-option-rejected", &json!({"chatId": "c2", "message": "no"}));
    hive.emit("chat-event", &text_delta("c1"));
    hive.emit("chat-updated", &json!({"id": "c2"}));

    assert_eq!(chat_ids_until_marker(&mut watching).await, ["c1"]);
    assert_eq!(chat_ids_until_marker(&mut legacy).await, ["c2", "c2", "c1"]);

    server.stop();
    hive.shutdown();
}

#[tokio::test]
async fn a_phone_can_ask_for_image_references_and_fetch_an_image_on_its_own() {
    let (hive, server, token) = started_server("image-refs", HEARTBEAT);
    let mut phone = connect(&server, &token).await;
    assert_eq!(next_json(&mut phone).await["type"], "hello");

    let preferred = call(&mut phone, "1", "prefer_image_refs", json!({})).await;
    assert_eq!(preferred, json!({"type": "result", "id": "1", "ok": true, "data": null}));

    let image = json!({"chatId": "missing", "lineId": "u1", "index": 0});
    let fetched = call(&mut phone, "2", "load_chat_image", image).await;
    assert_eq!(fetched, json!({"type": "result", "id": "2", "ok": false, "error": "chat not found"}));

    let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
    let logo = json!({"mediaType": "image/png", "dataBase64": "aGk="});
    let (set, _) =
        sent(&mut phone, "3", "set_workspace_logo", json!({"workspaceId": workspace_id, "logo": logo})).await;
    assert_eq!(set["ok"], true);
    let listed = call(&mut phone, "4", "list_workspaces", json!({})).await;
    assert_eq!(listed["data"][0]["logo"], json!({"mediaType": "image/png", "logoDigest": logo_digest("aGk=")}));
    let fetched = call(&mut phone, "5", "load_workspace_logo", json!({"workspaceId": workspace_id})).await;
    assert_eq!(fetched["data"], logo);

    server.stop();
    hive.shutdown();
}

const MEDIA_TEST_IN_SCRATCH_HOME: &str = "serves_shown_media_from_a_scratch_home";

fn transcript_line(role: &str, text: &str) -> String {
    let content = json!([{"type": "text", "text": text}]);
    json!({"type": role, "uuid": role, "message": {"id": "m1", "role": role, "content": content}}).to_string()
}

#[test]
fn a_phone_fetches_media_a_reply_shows_and_nothing_else() {
    let home = scratch_dir("media-home");
    std::fs::create_dir_all(&home).unwrap();
    let outcome = Command::new(std::env::current_exe().unwrap())
        .args([MEDIA_TEST_IN_SCRATCH_HOME, "--exact", "--ignored"])
        .env("HOME", &home)
        .output()
        .unwrap();
    let report = String::from_utf8_lossy(&outcome.stdout);
    assert!(outcome.status.success() && report.contains("1 passed"), "{report}");
}

#[tokio::test]
#[ignore = "writes a transcript into HOME, so the test above runs it with a scratch one"]
async fn serves_shown_media_from_a_scratch_home() {
    let home = PathBuf::from(std::env::var("HOME").unwrap());
    assert!(home.starts_with(std::env::temp_dir()), "{home:?}");
    let (hive, server, token) = started_server("media", HEARTBEAT);
    let project = hive.add_project(&hive.list_workspaces().unwrap()[0].id, &home).unwrap();
    let mut phone = connect(&server, &token).await;
    next_json(&mut phone).await;
    let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
        "effort": "", "permissionMode": "default", "title": "Hello"});
    let chat = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
    assert_eq!(next_json(&mut phone).await["type"], "event");

    let (shown, asked) = (home.join("a cat.png"), home.join("asked.png"));
    std::fs::write(&shown, "hi").unwrap();
    std::fs::write(&asked, "no").unwrap();
    let question = transcript_line("user", &format!("![x]({})", asked.display()));
    let reply = transcript_line("assistant", &format!("![A cat](<{}>)", shown.display()));
    let transcripts = home.join(".claude/projects/media");
    std::fs::create_dir_all(&transcripts).unwrap();
    let transcript = transcripts.join(format!("{}.jsonl", chat["sessionId"].as_str().unwrap()));
    std::fs::write(transcript, format!("{question}\n{reply}\n")).unwrap();

    let fetched =
        call(&mut phone, "1", "load_chat_media", json!({"chatId": chat["id"], "path": shown, "offset": 0})).await;
    assert_eq!(fetched["data"]["dataBase64"], "aGk=", "{fetched}");
    assert_eq!((&fetched["data"]["mediaType"], &fetched["data"]["size"]), (&json!("image/png"), &json!(2)));
    assert!(fetched["data"]["modified"].is_i64());
    let refused =
        call(&mut phone, "2", "load_chat_media", json!({"chatId": chat["id"], "path": asked, "offset": 0})).await;
    assert!(refused["error"].as_str().unwrap().starts_with("media-not-shown:"), "{refused}");

    server.stop();
    hive.shutdown();
}
