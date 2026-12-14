use serde::Serialize;
use serde_json::Value;

const MAX_EDIT_TEXT_BYTES: usize = 32 * 1024;
const MAX_EDITS_PER_CALL: usize = 64;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextEdit {
    pub old_text: String,
    pub new_text: String,
    pub is_clipped: bool,
}

fn clipped_at_char_boundary(text: &str) -> (&str, bool) {
    if text.len() <= MAX_EDIT_TEXT_BYTES {
        return (text, false);
    }
    let mut end = MAX_EDIT_TEXT_BYTES;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    (&text[..end], true)
}

fn text_edit(old_text: &str, new_text: &str) -> TextEdit {
    let (old_text, is_old_clipped) = clipped_at_char_boundary(old_text);
    let (new_text, is_new_clipped) = clipped_at_char_boundary(new_text);
    TextEdit { old_text: old_text.into(), new_text: new_text.into(), is_clipped: is_old_clipped || is_new_clipped }
}

fn text_field<'a>(input: &'a Value, key: &str) -> &'a str {
    input.get(key).and_then(Value::as_str).unwrap_or_default()
}

fn replacement(input: &Value) -> TextEdit {
    text_edit(text_field(input, "old_string"), text_field(input, "new_string"))
}

fn replacements(input: &Value) -> Vec<TextEdit> {
    let edits = input.get("edits").and_then(Value::as_array);
    edits.map(|edits| edits.iter().take(MAX_EDITS_PER_CALL).map(replacement).collect()).unwrap_or_default()
}

pub fn edits_of(tool: &str, input: &Value) -> Vec<TextEdit> {
    match tool {
        "Edit" => vec![replacement(input)],
        "MultiEdit" => replacements(input),
        "Write" => vec![text_edit("", text_field(input, "content"))],
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reads_the_replaced_text_of_each_file_editing_tool() {
        let edit = edits_of("Edit", &json!({"file_path": "/a.rs", "old_string": "a", "new_string": "b"}));
        assert_eq!(edit, vec![TextEdit { old_text: "a".into(), new_text: "b".into(), is_clipped: false }]);
        let multi = json!({"edits": [{"old_string": "x", "new_string": "y"}, {"old_string": "1", "new_string": "2"}]});
        assert_eq!(edits_of("MultiEdit", &multi).len(), 2);
        let written = edits_of("Write", &json!({"content": "fn main() {}"}));
        assert_eq!((written[0].old_text.as_str(), written[0].new_text.as_str()), ("", "fn main() {}"));
        assert!(edits_of("Read", &json!({"file_path": "/a.rs"})).is_empty());
    }

    #[test]
    fn clips_huge_text_without_splitting_a_character() {
        let mut content = "a".repeat(MAX_EDIT_TEXT_BYTES - 1);
        content.push_str("é and more");
        let written = &edits_of("Write", &json!({"content": content}))[0];
        assert!(written.is_clipped);
        assert_eq!(written.new_text.len(), MAX_EDIT_TEXT_BYTES - 1);
    }
}
