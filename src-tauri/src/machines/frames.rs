use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const HIVE_RESTARTING: &str = "hive-restarting";
const REMOTE_EVENTS: [&str; 12] = [
    "chat-event",
    "chat-updated",
    "side-chat-updated",
    "chat-option-rejected",
    "usage-updated",
    "workspaces-updated",
    "presets-updated",
    "schedules-updated",
    "voice-status",
    HIVE_RESTARTING,
    "terminal-output",
    "terminal-exited",
];
const MAX_NAME_LENGTH: usize = 128;
const MAX_VERSION_LENGTH: usize = 64;
const MAX_ID_LENGTH: usize = 20;
const UNEXPLAINED_FAILURE: &str = "The machine refused the call without saying why";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HiveIdentity {
    pub name: String,
    pub version: String,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum WireFrame {
    Hello {
        hive: HiveIdentity,
    },
    Result {
        id: String,
        ok: bool,
        #[serde(default)]
        data: Value,
        #[serde(default)]
        error: Option<String>,
    },
    Event {
        name: String,
        #[serde(default)]
        payload: Value,
    },
}

#[derive(Debug, PartialEq)]
pub enum ServerFrame {
    Hello(HiveIdentity),
    Answer { id: u64, outcome: Result<Value, String> },
    Event { name: String, payload: Value },
}

fn is_plausible_identity(identity: &HiveIdentity) -> bool {
    let is_named = !identity.name.trim().is_empty() && identity.name.len() <= MAX_NAME_LENGTH;
    is_named && identity.version.len() <= MAX_VERSION_LENGTH
}

fn call_id_of(id: &str) -> Option<u64> {
    let is_decimal = !id.is_empty() && id.len() <= MAX_ID_LENGTH && id.bytes().all(|byte| byte.is_ascii_digit());
    is_decimal.then(|| id.parse().ok()).flatten()
}

fn outcome_of(ok: bool, data: Value, error: Option<String>) -> Result<Value, String> {
    if ok {
        return Ok(data);
    }
    Err(error.filter(|error| !error.trim().is_empty()).unwrap_or_else(|| UNEXPLAINED_FAILURE.to_string()))
}

pub fn parse_frame(text: &str) -> Option<ServerFrame> {
    match serde_json::from_str::<WireFrame>(text).ok()? {
        WireFrame::Hello { hive } => is_plausible_identity(&hive).then_some(ServerFrame::Hello(hive)),
        WireFrame::Result { id, ok, data, error } => {
            Some(ServerFrame::Answer { id: call_id_of(&id)?, outcome: outcome_of(ok, data, error) })
        }
        WireFrame::Event { name, payload } => {
            REMOTE_EVENTS.contains(&name.as_str()).then_some(ServerFrame::Event { name, payload })
        }
    }
}

pub fn call_frame(id: u64, command: &str, args: &Value) -> String {
    json!({"type": "call", "id": id.to_string(), "cmd": command, "args": args}).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_hello_with_the_hive_identity() {
        let hello = parse_frame(r#"{"type":"hello","hive":{"name":"onyx","version":"0.10.0"}}"#);
        assert_eq!(hello, Some(ServerFrame::Hello(HiveIdentity { name: "onyx".into(), version: "0.10.0".into() })));
    }

    #[test]
    fn reads_successful_and_failed_results() {
        let done = parse_frame(r#"{"type":"result","id":"7","ok":true,"data":[1]}"#);
        assert_eq!(done, Some(ServerFrame::Answer { id: 7, outcome: Ok(json!([1])) }));
        let empty = parse_frame(r#"{"type":"result","id":"8","ok":true}"#);
        assert_eq!(empty, Some(ServerFrame::Answer { id: 8, outcome: Ok(Value::Null) }));
        let failed = parse_frame(r#"{"type":"result","id":"9","ok":false,"error":"not allowed remotely"}"#);
        assert_eq!(failed, Some(ServerFrame::Answer { id: 9, outcome: Err("not allowed remotely".into()) }));
        let silent = parse_frame(r#"{"type":"result","id":"9","ok":false}"#);
        assert_eq!(silent, Some(ServerFrame::Answer { id: 9, outcome: Err(UNEXPLAINED_FAILURE.into()) }));
    }

    #[test]
    fn passes_only_known_events() {
        let event = parse_frame(r#"{"type":"event","name":"chat-updated","payload":{"id":"c1"}}"#);
        assert_eq!(event, Some(ServerFrame::Event { name: "chat-updated".into(), payload: json!({"id": "c1"}) }));
        assert_eq!(parse_frame(r#"{"type":"event","name":"open-the-door","payload":{}}"#), None);
    }

    #[test]
    fn rejects_malformed_frames_unknown_types_and_bad_ids() {
        for frame in [
            "not json",
            "[]",
            r#"{"type":"call","id":"1","cmd":"list_chats"}"#,
            r#"{"type":"hello"}"#,
            r#"{"type":"hello","hive":{"name":"","version":"1"}}"#,
            r#"{"type":"result","id":"abc","ok":true}"#,
            r#"{"type":"result","id":"-1","ok":true}"#,
            r#"{"type":"result","id":"99999999999999999999999","ok":true}"#,
            r#"{"type":"result","id":7,"ok":true}"#,
            r#"{"type":"result","id":"7","ok":"yes"}"#,
            r#"{"type":"event","payload":{}}"#,
        ] {
            assert_eq!(parse_frame(frame), None, "{frame}");
        }
    }

    #[test]
    fn writes_calls_in_the_server_shape() {
        let frame: Value = serde_json::from_str(&call_frame(3, "list_chats", &json!({}))).unwrap();
        assert_eq!(frame, json!({"type": "call", "id": "3", "cmd": "list_chats", "args": {}}));
    }
}
