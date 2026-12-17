use std::borrow::Cow;
use std::collections::HashSet;
use std::sync::Arc;

use axum::extract::ws::Utf8Bytes;
use hive_core::HiveEvent;
use hive_core::chat_viewers::ChatViewer;
use serde::Deserialize;
use serde_json::Value;

pub(crate) const WATCH_CHATS: &str = "watch_chats";
pub(crate) const VIEW_CHAT: &str = "view_chat";
const CHAT_SCOPED_EVENTS: [&str; 2] = ["chat-event", "chat-option-rejected"];
const MAX_WATCHED_CHATS: usize = 64;

#[derive(Clone)]
pub(crate) struct ForwardedEvent {
    chat_id: Option<Arc<str>>,
    message: Utf8Bytes,
}

impl ForwardedEvent {
    pub(crate) fn new(event: &HiveEvent, message: Utf8Bytes) -> Self {
        ForwardedEvent { chat_id: chat_scope(event), message }
    }

    pub(crate) fn message(&self) -> Utf8Bytes {
        self.message.clone()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatScope<'a> {
    #[serde(borrow)]
    chat_id: Cow<'a, str>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WatchedChats {
    chat_ids: HashSet<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ViewedChat {
    chat_id: Option<String>,
}

fn chat_scope(event: &HiveEvent) -> Option<Arc<str>> {
    if !CHAT_SCOPED_EVENTS.contains(&event.name) {
        return None;
    }
    let scope: ChatScope = serde_json::from_str(event.payload.get()).ok()?;
    Some(Arc::from(scope.chat_id.as_ref()))
}

#[derive(Default)]
pub(crate) enum ChatWatch {
    #[default]
    Every,
    Only(HashSet<String>),
}

impl ChatWatch {
    pub(crate) fn wants(&self, event: &ForwardedEvent) -> bool {
        match (self, &event.chat_id) {
            (ChatWatch::Every, _) | (_, None) => true,
            (ChatWatch::Only(chat_ids), Some(chat_id)) => chat_ids.contains(chat_id.as_ref()),
        }
    }

    pub(crate) fn replace(&mut self, args: &Value) -> Result<Value, String> {
        let watched: WatchedChats =
            serde_json::from_value(args.clone()).map_err(|error| format!("invalid arguments: {error}"))?;
        if watched.chat_ids.len() > MAX_WATCHED_CHATS {
            return Err(format!("a phone can watch at most {MAX_WATCHED_CHATS} chats"));
        }
        *self = ChatWatch::Only(watched.chat_ids);
        Ok(Value::Null)
    }
}

pub(crate) fn view_chat(viewer: &ChatViewer, args: &Value) -> Result<Value, String> {
    let viewed: ViewedChat =
        serde_json::from_value(args.clone()).map_err(|error| format!("invalid arguments: {error}"))?;
    viewer.view(viewed.chat_id);
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn forwarded(name: &'static str, payload: Value) -> ForwardedEvent {
        let event = HiveEvent::new(name, &payload).unwrap();
        ForwardedEvent::new(&event, Utf8Bytes::from_static("{}"))
    }

    #[test]
    fn a_new_connection_gets_every_event_until_it_names_its_chats() {
        let watch = ChatWatch::default();
        assert!(watch.wants(&forwarded("chat-event", json!({"chatId": "c1", "event": {"kind": "textDelta"}}))));
        assert!(watch.wants(&forwarded("chat-updated", json!({"id": "c1"}))));
    }

    #[test]
    fn a_watching_connection_gets_chat_streams_only_for_watched_chats() {
        let mut watch = ChatWatch::default();
        watch.replace(&json!({"chatIds": ["c1"]})).unwrap();
        assert!(watch.wants(&forwarded("chat-event", json!({"chatId": "c1", "event": {"kind": "textDelta"}}))));
        assert!(!watch.wants(&forwarded("chat-event", json!({"chatId": "c2", "event": {"kind": "textDelta"}}))));
        assert!(!watch.wants(&forwarded("chat-option-rejected", json!({"chatId": "c2", "message": "no"}))));
        assert!(watch.wants(&forwarded("chat-updated", json!({"id": "c2", "chatId": "c2"}))));
        assert!(watch.wants(&forwarded("usage-updated", json!({}))));
    }

    #[test]
    fn watching_nothing_still_passes_summaries() {
        let mut watch = ChatWatch::default();
        watch.replace(&json!({"chatIds": []})).unwrap();
        assert!(!watch.wants(&forwarded("chat-event", json!({"chatId": "c1", "event": {}}))));
        assert!(watch.wants(&forwarded("workspaces-updated", Value::Null)));
    }

    #[test]
    fn rejects_malformed_or_oversized_watch_lists_and_keeps_the_previous_one() {
        let mut watch = ChatWatch::default();
        watch.replace(&json!({"chatIds": ["c1"]})).unwrap();
        assert!(watch.replace(&json!({"chatIds": "c2"})).is_err());
        assert!(watch.replace(&json!({"chats": ["c2"]})).is_err());
        let too_many: Vec<String> = (0..=MAX_WATCHED_CHATS).map(|index| format!("c{index}")).collect();
        assert!(watch.replace(&json!({ "chatIds": too_many })).is_err());
        assert!(watch.wants(&forwarded("chat-event", json!({"chatId": "c1", "event": {}}))));
        assert!(!watch.wants(&forwarded("chat-event", json!({"chatId": "c2", "event": {}}))));
    }

    #[test]
    fn a_phone_names_the_chat_on_its_screen_or_none() {
        let folder = std::env::temp_dir().join(format!("hive-server-view-chat-{}", std::process::id()));
        let hive = hive_core::Hive::open(&folder).unwrap();
        let viewer = hive.chat_viewer();
        assert_eq!(view_chat(&viewer, &json!({"chatId": "c1"})), Ok(Value::Null));
        assert_eq!(view_chat(&viewer, &json!({"chatId": null})), Ok(Value::Null));
        assert!(view_chat(&viewer, &json!({"chatId": 1})).is_err());
        assert!(view_chat(&viewer, &json!({"chat": "c1"})).is_err());
        drop(viewer);
        hive.shutdown();
        let _ = std::fs::remove_dir_all(folder);
    }
}
