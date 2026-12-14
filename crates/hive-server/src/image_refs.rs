use serde_json::{Map, Value, json};

pub(crate) const PREFER_IMAGE_REFS: &str = "prefer_image_refs";
const HISTORY_COMMANDS: [&str; 2] = ["load_chat_history", "load_chat_history_page"];
const USER_TEXT_KIND: &str = "userText";

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum ImageDelivery {
    #[default]
    Inline,
    Refs,
}

impl ImageDelivery {
    pub(crate) fn reshapes(self, command: Option<&str>) -> bool {
        self == ImageDelivery::Refs && command.is_some_and(|command| HISTORY_COMMANDS.contains(&command))
    }
}

fn history_events(result: &mut Value) -> Option<&mut Vec<Value>> {
    match result {
        Value::Array(events) => Some(events),
        Value::Object(page) => page.get_mut("events")?.as_array_mut(),
        _ => None,
    }
}

fn image_ref(image: &Value, line_id: &str, index: usize) -> Value {
    json!({"mediaType": image["mediaType"], "imageRef": {"lineId": line_id, "index": index}})
}

fn replace_images(event: &mut Map<String, Value>) {
    if event.get("kind").and_then(Value::as_str) != Some(USER_TEXT_KIND) {
        return;
    }
    let Some(line_id) = event.get("lineId").and_then(Value::as_str).map(str::to_string) else { return };
    let Some(images) = event.get_mut("images").and_then(Value::as_array_mut) else { return };
    for (index, image) in images.iter_mut().enumerate() {
        *image = image_ref(image, &line_id, index);
    }
}

pub(crate) fn with_image_refs(result: &mut Value) {
    let Some(events) = history_events(result) else { return };
    events.iter_mut().filter_map(Value::as_object_mut).for_each(replace_images);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user_text(line_id: Option<&str>) -> Value {
        let mut event = json!({"kind": "userText", "text": "look", "images": [
            {"mediaType": "image/png", "dataBase64": "AAAA"},
            {"mediaType": "image/jpeg", "dataBase64": "BBBB"},
        ]});
        if let Some(line_id) = line_id {
            event["lineId"] = json!(line_id);
        }
        event
    }

    #[test]
    fn swaps_transcript_images_for_references_in_a_history_page() {
        let mut page = json!({"events": [user_text(Some("u1")), {"kind": "text", "text": "ok"}], "beforeCursor": null});
        with_image_refs(&mut page);
        assert_eq!(
            page["events"][0]["images"],
            json!([
                {"mediaType": "image/png", "imageRef": {"lineId": "u1", "index": 0}},
                {"mediaType": "image/jpeg", "imageRef": {"lineId": "u1", "index": 1}},
            ])
        );
        assert_eq!(page["events"][1], json!({"kind": "text", "text": "ok"}));
    }

    #[test]
    fn keeps_images_inline_when_no_transcript_line_can_find_them_again() {
        let mut history = json!([user_text(None)]);
        with_image_refs(&mut history);
        assert_eq!(history, json!([user_text(None)]));
    }

    #[test]
    fn reshapes_only_history_answers_for_phones_that_asked() {
        assert!(ImageDelivery::Refs.reshapes(Some("load_chat_history_page")));
        assert!(ImageDelivery::Refs.reshapes(Some("load_chat_history")));
        assert!(!ImageDelivery::Refs.reshapes(Some("list_chats")));
        assert!(!ImageDelivery::Inline.reshapes(Some("load_chat_history_page")));
        assert!(!ImageDelivery::Refs.reshapes(None));
    }
}
