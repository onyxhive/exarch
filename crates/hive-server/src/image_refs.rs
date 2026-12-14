use hive_core::workspaces::logo_digest;
use serde_json::{Map, Value, json};

pub(crate) const PREFER_IMAGE_REFS: &str = "prefer_image_refs";
const HISTORY_COMMANDS: [&str; 2] = ["load_chat_history", "load_chat_history_page"];
const LIST_WORKSPACES: &str = "list_workspaces";
const USER_TEXT_KIND: &str = "userText";

pub(crate) type Reshape = fn(&mut Value);

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum ImageDelivery {
    #[default]
    Inline,
    Refs,
}

impl ImageDelivery {
    pub(crate) fn reshape_for(self, command: Option<&str>) -> Option<Reshape> {
        let command = command.filter(|_| self == ImageDelivery::Refs)?;
        if HISTORY_COMMANDS.contains(&command) {
            return Some(with_image_refs);
        }
        (command == LIST_WORKSPACES).then_some(with_logo_digests as Reshape)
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

fn with_image_refs(result: &mut Value) {
    let Some(events) = history_events(result) else { return };
    events.iter_mut().filter_map(Value::as_object_mut).for_each(replace_images);
}

fn replace_logo(workspace: &mut Value) {
    let Some(logo) = workspace.get_mut("logo").filter(|logo| logo.is_object()) else { return };
    let Some(data_base64) = logo.get("dataBase64").and_then(Value::as_str) else { return };
    *logo = json!({"mediaType": logo["mediaType"], "logoDigest": logo_digest(data_base64)});
}

fn with_logo_digests(result: &mut Value) {
    let Some(workspaces) = result.as_array_mut() else { return };
    workspaces.iter_mut().for_each(replace_logo);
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
    fn swaps_workspace_logos_for_their_content_digest() {
        let mut workspaces = json!([
            {"id": "w1", "logo": {"mediaType": "image/png", "dataBase64": "aGk="}},
            {"id": "w2", "logo": null},
        ]);
        with_logo_digests(&mut workspaces);
        assert_eq!(
            workspaces,
            json!([
                {"id": "w1", "logo": {"mediaType": "image/png", "logoDigest": logo_digest("aGk=")}},
                {"id": "w2", "logo": null},
            ])
        );
    }

    #[test]
    fn reshapes_only_history_and_workspace_answers_for_phones_that_asked() {
        let reshapes = |delivery: ImageDelivery, command| delivery.reshape_for(command).is_some();
        assert!(reshapes(ImageDelivery::Refs, Some("load_chat_history_page")));
        assert!(reshapes(ImageDelivery::Refs, Some("load_chat_history")));
        assert!(reshapes(ImageDelivery::Refs, Some("list_workspaces")));
        assert!(!reshapes(ImageDelivery::Refs, Some("list_chats")));
        assert!(!reshapes(ImageDelivery::Inline, Some("load_chat_history_page")));
        assert!(!reshapes(ImageDelivery::Inline, Some("list_workspaces")));
        assert!(!reshapes(ImageDelivery::Refs, None));
    }
}
