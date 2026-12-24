mod address;
mod discovery;
mod frames;
mod link;
mod registry;
mod saved;

use std::path::Path;
use std::sync::Arc;

use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager, State};

use discovery::DiscoveredMachine;
use link::{LinkState, Signal};
use registry::{Announcer, MachineRegistry, MachineView};
use saved::MachineDraft;

const MACHINE_EVENT: &str = "machine-event";
const MACHINE_STATUS: &str = "machine-status";
const MAX_COMMAND_LENGTH: usize = 64;
const MALFORMED_COMMAND: &str = "malformed command";
const MALFORMED_ARGUMENTS: &str = "arguments must be an object";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MachineEvent<'a> {
    machine_id: &'a str,
    name: String,
    payload: Value,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MachineStatus<'a> {
    machine_id: &'a str,
    #[serde(flatten)]
    state: LinkState,
}

fn window_announcer(app: AppHandle) -> Announcer {
    Arc::new(move |machine_id, signal| {
        let _ = match signal {
            Signal::Status(state) => app.emit(MACHINE_STATUS, MachineStatus { machine_id, state }),
            Signal::Event { name, payload } => app.emit(MACHINE_EVENT, MachineEvent { machine_id, name, payload }),
        };
    })
}

pub fn manage_machines(app: &tauri::App, data_dir: &Path) {
    let registry = MachineRegistry::open(data_dir.to_path_buf(), window_announcer(app.handle().clone()));
    app.manage(registry);
}

fn is_command_name(command: &str) -> bool {
    let mut characters = command.chars();
    let starts_with_letter = characters.next().is_some_and(|first| first.is_ascii_lowercase());
    let is_snake_case = command.chars().all(|character| character.is_ascii_lowercase() || character == '_');
    starts_with_letter && is_snake_case && command.len() <= MAX_COMMAND_LENGTH
}

fn call_arguments(args: Value) -> Result<Value, String> {
    match args {
        Value::Null => Ok(Value::Object(Map::new())),
        Value::Object(fields) => Ok(Value::Object(fields)),
        _ => Err(MALFORMED_ARGUMENTS.to_string()),
    }
}

#[tauri::command]
pub fn saved_machines(registry: State<'_, MachineRegistry>) -> Vec<MachineView> {
    registry.list()
}

#[tauri::command]
pub fn add_machine(registry: State<'_, MachineRegistry>, draft: MachineDraft) -> Result<MachineView, String> {
    registry.add(draft)
}

#[tauri::command]
pub fn remove_machine(registry: State<'_, MachineRegistry>, machine_id: String) -> Result<(), String> {
    registry.remove(&machine_id)
}

#[tauri::command]
pub async fn discover_machines(registry: State<'_, MachineRegistry>) -> Result<Vec<DiscoveredMachine>, String> {
    discovery::discover(registry.saved_addresses()).await
}

#[tauri::command]
pub async fn machine_call(
    registry: State<'_, MachineRegistry>,
    machine_id: String,
    cmd: String,
    args: Value,
) -> Result<Value, String> {
    if !is_command_name(&cmd) {
        return Err(MALFORMED_COMMAND.to_string());
    }
    registry.call(&machine_id, cmd, call_arguments(args)?).await
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn accepts_only_snake_case_command_names() {
        assert!(is_command_name("list_chats"));
        assert!(!is_command_name(""));
        assert!(!is_command_name("_list"));
        assert!(!is_command_name("listChats"));
        assert!(!is_command_name("list chats"));
        assert!(!is_command_name(&"a".repeat(65)));
    }

    #[test]
    fn arguments_are_an_object_or_nothing() {
        assert_eq!(call_arguments(Value::Null), Ok(json!({})));
        assert_eq!(call_arguments(json!({"chatId": "c1"})), Ok(json!({"chatId": "c1"})));
        assert!(call_arguments(json!([1])).is_err());
        assert!(call_arguments(json!("x")).is_err());
    }
}
