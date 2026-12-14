use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::chats::{AgentCommand, ChatOptions, PermissionMode, is_option_value, validated_agent};
use crate::db::new_id;
use crate::error::{AppError, AppResult};
use crate::hive::Hive;
use crate::workspaces::project;

pub const PRESETS_UPDATED: &str = "presets-updated";
const MAX_PRESET_NAME_LENGTH: usize = 40;
const MAX_PRESET_PROMPT_LENGTH: usize = 20_000;
const MAX_PRESETS: i64 = 50;
const PRESET_COLUMNS: &str = "session_presets.id, session_presets.name, projects.workspace_id, \
    session_presets.project_id, command, model, effort, permission_mode, fast_mode, ultracode, agent, prompt";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PresetDraft {
    pub name: String,
    pub project_id: String,
    pub options: ChatOptions,
    #[serde(default)]
    pub prompt: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionPreset {
    pub id: String,
    pub name: String,
    pub workspace_id: String,
    pub project_id: String,
    pub options: ChatOptions,
    pub prompt: Option<String>,
}

fn preset_from_row(row: &Row<'_>) -> rusqlite::Result<SessionPreset> {
    Ok(SessionPreset {
        id: row.get(0)?,
        name: row.get(1)?,
        workspace_id: row.get(2)?,
        project_id: row.get(3)?,
        options: ChatOptions {
            command: AgentCommand::parse(&row.get::<_, String>(4)?),
            model: row.get(5)?,
            effort: row.get(6)?,
            permission_mode: PermissionMode::parse(&row.get::<_, String>(7)?),
            is_fast_mode: row.get(8)?,
            is_ultracode: row.get(9)?,
            agent: row.get(10)?,
        },
        prompt: row.get(11)?,
    })
}

fn validated_name(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_PRESET_NAME_LENGTH {
        return Err(AppError::Invalid(format!("preset names must be 1 to {MAX_PRESET_NAME_LENGTH} characters")));
    }
    Ok(trimmed.to_string())
}

fn validated_prompt(prompt: Option<&str>) -> AppResult<Option<String>> {
    let Some(trimmed) = prompt.map(str::trim).filter(|text| !text.is_empty()) else { return Ok(None) };
    if trimmed.chars().count() > MAX_PRESET_PROMPT_LENGTH {
        return Err(AppError::Invalid(format!(
            "preset prompts may hold at most {MAX_PRESET_PROMPT_LENGTH} characters"
        )));
    }
    Ok(Some(trimmed.to_string()))
}

pub(crate) fn validated_options(options: &ChatOptions) -> AppResult<()> {
    if !is_option_value(&options.model) || !is_option_value(&options.effort) {
        return Err(AppError::Invalid("model and effort may only hold letters, digits and -_.[]".into()));
    }
    validated_agent(&options.agent)
}

fn ensure_name_free(connection: &Connection, name: &str, except_id: &str) -> AppResult<()> {
    let taken = connection
        .query_row("SELECT 1 FROM session_presets WHERE name = ?1 AND id != ?2", params![name, except_id], |_| Ok(()))
        .optional()?;
    if taken.is_some() {
        return Err(AppError::Invalid(format!("a preset named {name} already exists")));
    }
    Ok(())
}

fn ensure_room(connection: &Connection) -> AppResult<()> {
    let count: i64 = connection.query_row("SELECT COUNT(*) FROM session_presets", [], |row| row.get(0))?;
    if count >= MAX_PRESETS {
        return Err(AppError::Invalid(format!("a hive keeps at most {MAX_PRESETS} presets")));
    }
    Ok(())
}

pub fn presets(connection: &Connection) -> AppResult<Vec<SessionPreset>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {PRESET_COLUMNS} FROM session_presets \
         JOIN projects ON projects.id = session_presets.project_id ORDER BY session_presets.name"
    ))?;
    let all = statement.query_map([], preset_from_row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(all)
}

fn preset(connection: &Connection, preset_id: &str) -> AppResult<SessionPreset> {
    connection
        .query_row(
            &format!(
                "SELECT {PRESET_COLUMNS} FROM session_presets \
                 JOIN projects ON projects.id = session_presets.project_id WHERE session_presets.id = ?1"
            ),
            [preset_id],
            preset_from_row,
        )
        .optional()?
        .ok_or(AppError::NotFound("preset"))
}

fn insert_preset(connection: &Connection, draft: &PresetDraft) -> AppResult<SessionPreset> {
    let name = validated_name(&draft.name)?;
    let prompt = validated_prompt(draft.prompt.as_deref())?;
    validated_options(&draft.options)?;
    project(connection, &draft.project_id)?;
    ensure_room(connection)?;
    let id = new_id();
    ensure_name_free(connection, &name, &id)?;
    let options = &draft.options;
    connection.execute(
        "INSERT INTO session_presets (id, name, project_id, command, model, effort, permission_mode, fast_mode, \
         ultracode, agent, prompt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            id,
            name,
            draft.project_id,
            options.command.as_str(),
            options.model,
            options.effort,
            options.permission_mode.as_str(),
            options.is_fast_mode,
            options.is_ultracode,
            options.agent,
            prompt
        ],
    )?;
    preset(connection, &id)
}

fn rename(connection: &Connection, preset_id: &str, name: &str) -> AppResult<SessionPreset> {
    let name = validated_name(name)?;
    ensure_name_free(connection, &name, preset_id)?;
    let changed = connection.execute("UPDATE session_presets SET name = ?2 WHERE id = ?1", params![preset_id, name])?;
    if changed == 0 {
        return Err(AppError::NotFound("preset"));
    }
    preset(connection, preset_id)
}

fn remove(connection: &Connection, preset_id: &str) -> AppResult<()> {
    let removed = connection.execute("DELETE FROM session_presets WHERE id = ?1", [preset_id])?;
    if removed == 0 {
        return Err(AppError::NotFound("preset"));
    }
    Ok(())
}

impl Hive {
    pub fn list_presets(&self) -> AppResult<Vec<SessionPreset>> {
        presets(&self.db().connection())
    }

    pub fn create_preset(&self, draft: &PresetDraft) -> AppResult<SessionPreset> {
        let created = insert_preset(&self.db().connection(), draft)?;
        self.emit(PRESETS_UPDATED, &());
        Ok(created)
    }

    pub fn rename_preset(&self, preset_id: &str, name: &str) -> AppResult<SessionPreset> {
        let renamed = rename(&self.db().connection(), preset_id, name)?;
        self.emit(PRESETS_UPDATED, &());
        Ok(renamed)
    }

    pub fn delete_preset(&self, preset_id: &str) -> AppResult<()> {
        remove(&self.db().connection(), preset_id)?;
        self.emit(PRESETS_UPDATED, &());
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use serde_json::{Value, json};

    use super::*;

    fn scratch_hive() -> (Hive, String, std::path::PathBuf) {
        let folder = std::env::temp_dir().join(format!("onyx-hive-presets-{}", new_id()));
        std::fs::create_dir_all(&folder).unwrap();
        let hive = Hive::in_memory(&folder).unwrap();
        let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
        let project = hive.add_project(&workspace_id, &folder).unwrap();
        (hive, project.id, folder)
    }

    fn options() -> Value {
        json!({"command": "claude-lyxa", "model": "opus", "effort": "max", "permissionMode": "plan",
            "fastMode": true, "ultracode": false, "agent": "coding"})
    }

    fn draft(project_id: &str, name: &str) -> Value {
        json!({"name": name, "projectId": project_id, "options": options(), "prompt": "  Review the open PR  "})
    }

    #[test]
    fn saves_every_pick_with_its_workspace_and_lists_presets_by_name() {
        let (hive, project_id, _) = scratch_hive();
        let created = hive.dispatch("create_preset", &json!({"draft": draft(&project_id, " Review ")})).unwrap();
        hive.dispatch("create_preset", &json!({"draft": draft(&project_id, "api fixes")})).unwrap();
        assert_eq!(created["name"], "Review");
        assert_eq!(created["options"], options());
        assert_eq!(created["prompt"], "Review the open PR");
        assert_eq!(created["workspaceId"], hive.list_workspaces().unwrap()[0].id.as_str());
        let listed = hive.dispatch("list_presets", &json!({})).unwrap();
        let names: Vec<&str> =
            listed.as_array().unwrap().iter().map(|preset| preset["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["api fixes", "Review"]);
    }

    #[test]
    fn keeps_a_blank_prompt_as_none_and_refuses_bad_names_options_and_projects() {
        let (hive, project_id, _) = scratch_hive();
        let mut blank = draft(&project_id, "Plain");
        blank["prompt"] = json!("   ");
        assert_eq!(hive.dispatch("create_preset", &json!({"draft": blank})).unwrap()["prompt"], Value::Null);
        let duplicate = hive.dispatch("create_preset", &json!({"draft": draft(&project_id, "plain")}));
        assert!(duplicate.unwrap_err().contains("already exists"));
        let mut refused = vec![draft(&project_id, " "), draft(&project_id, &"a".repeat(MAX_PRESET_NAME_LENGTH + 1))];
        refused.push(draft("ghost", "Ghost"));
        let mut bad_model = draft(&project_id, "Model");
        bad_model["options"]["model"] = json!("opus; rm -rf");
        let mut long_prompt = draft(&project_id, "Long");
        long_prompt["prompt"] = json!("a".repeat(MAX_PRESET_PROMPT_LENGTH + 1));
        let mut extra = draft(&project_id, "Extra");
        extra["path"] = json!("/etc");
        refused.extend([bad_model, long_prompt, extra]);
        for candidate in refused {
            assert!(hive.dispatch("create_preset", &json!({"draft": candidate})).is_err());
        }
        assert_eq!(hive.list_presets().unwrap().len(), 1);
    }

    #[test]
    fn renames_and_deletes_presets_and_drops_them_with_their_project() {
        let (hive, project_id, _) = scratch_hive();
        let first = hive.create_preset(&serde_json::from_value(draft(&project_id, "One")).unwrap()).unwrap();
        let second = hive.create_preset(&serde_json::from_value(draft(&project_id, "Two")).unwrap()).unwrap();
        let renamed = hive.dispatch("rename_preset", &json!({"presetId": first.id, "name": "Uno"})).unwrap();
        assert_eq!(renamed["name"], "Uno");
        assert!(hive.dispatch("rename_preset", &json!({"presetId": first.id, "name": "two"})).is_err());
        assert!(hive.dispatch("rename_preset", &json!({"presetId": "ghost", "name": "x"})).is_err());
        hive.dispatch("delete_preset", &json!({"presetId": second.id})).unwrap();
        assert!(hive.dispatch("delete_preset", &json!({"presetId": second.id})).is_err());
        hive.remove_project(&project_id).unwrap();
        assert!(hive.list_presets().unwrap().is_empty());
    }

    #[test]
    fn caps_how_many_presets_one_hive_keeps() {
        let (hive, project_id, _) = scratch_hive();
        for index in 0..MAX_PRESETS {
            let name = format!("Preset {index}");
            hive.create_preset(&serde_json::from_value(draft(&project_id, &name)).unwrap()).unwrap();
        }
        let over = hive.create_preset(&serde_json::from_value(draft(&project_id, "One more")).unwrap());
        assert!(over.is_err());
    }

    #[test]
    fn announces_each_preset_change_to_every_listener() {
        let (hive, project_id, _) = scratch_hive();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        hive.events().subscribe(move |event| sink.lock().unwrap().push(format!("{}={}", event.name, event.payload)));
        let created = hive.dispatch("create_preset", &json!({"draft": draft(&project_id, "One")})).unwrap();
        hive.dispatch("rename_preset", &json!({"presetId": created["id"], "name": "Uno"})).unwrap();
        hive.dispatch("delete_preset", &json!({"presetId": created["id"]})).unwrap();
        assert!(hive.dispatch("delete_preset", &json!({"presetId": created["id"]})).is_err());
        assert_eq!(*seen.lock().unwrap(), vec![format!("{PRESETS_UPDATED}=null"); 3]);
    }
}
