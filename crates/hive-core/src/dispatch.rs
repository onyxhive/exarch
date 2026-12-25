use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::error::AppResult;
use crate::git::NewBranch;
use crate::git_review::GuardedCommit;
use crate::hive::Hive;
use crate::runtime::PermissionAnswer;
use crate::voice_audio::VoiceClip;

type Routed = Result<Option<Value>, String>;
type Route = fn(&Hive, &str, &Value) -> Routed;

const ROUTES: [Route; 8] = [
    route_library,
    route_chats,
    route_workdirs,
    route_pull_requests,
    route_processes,
    route_voice,
    route_schedules,
    route_machine,
];

fn arg<T: DeserializeOwned>(args: &Value, key: &str) -> Result<T, String> {
    let value = args.get(key).cloned().unwrap_or(Value::Null);
    serde_json::from_value(value).map_err(|error| format!("invalid argument `{key}`: {error}"))
}

fn all_args<T: DeserializeOwned>(args: &Value) -> Result<T, String> {
    serde_json::from_value(args.clone()).map_err(|error| format!("invalid arguments: {error}"))
}

fn text(args: &Value, key: &str) -> Result<String, String> {
    arg(args, key)
}

fn reply<T: Serialize>(outcome: AppResult<T>) -> Result<Value, String> {
    let value = outcome.map_err(|error| error.to_string())?;
    serde_json::to_value(value).map_err(|error| error.to_string())
}

fn route_library(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "list_workspaces" => reply(hive.list_workspaces()),
        "load_workspace_logo" => reply(hive.load_workspace_logo(&text(args, "workspaceId")?)),
        "create_workspace" => reply(hive.create_workspace(&text(args, "name")?)),
        "rename_workspace" => reply(hive.rename_workspace(&text(args, "workspaceId")?, &text(args, "name")?)),
        "reorder_workspaces" => reply(hive.reorder_workspaces(&arg::<Vec<String>>(args, "workspaceIds")?)),
        "set_workspace_logo" => {
            reply(hive.set_workspace_logo(&text(args, "workspaceId")?, arg::<Option<_>>(args, "logo")?.as_ref()))
        }
        "add_project_path" => reply(hive.add_project_path(&text(args, "workspaceId")?, &text(args, "path")?)),
        "remove_project" => reply(hive.remove_project(&text(args, "projectId")?)),
        "list_folders" => reply(hive.list_folders(arg::<Option<String>>(args, "path")?.as_deref())),
        "list_tags" => reply(hive.list_tags()),
        "create_tag" => reply(hive.create_tag(&text(args, "name")?, arg(args, "color")?)),
        "set_tag_color" => reply(hive.set_tag_color(&text(args, "tagId")?, arg(args, "color")?)),
        "attach_tag" => reply(hive.attach_tag(&text(args, "workspaceId")?, &text(args, "tagId")?)),
        "detach_tag" => reply(hive.detach_tag(&text(args, "workspaceId")?, &text(args, "tagId")?)),
        "get_settings" => reply(hive.get_settings()),
        "set_setting" => reply(hive.set_setting(&text(args, "key")?, &text(args, "value")?)),
        "list_presets" => reply(hive.list_presets()),
        "create_preset" => reply(hive.create_preset(&arg(args, "draft")?)),
        "rename_preset" => reply(hive.rename_preset(&text(args, "presetId")?, &text(args, "name")?)),
        "delete_preset" => reply(hive.delete_preset(&text(args, "presetId")?)),
        _ => return Ok(None),
    };
    value.map(Some)
}

fn permission_answer(args: &Value) -> Result<PermissionAnswer, String> {
    Ok(PermissionAnswer {
        request_id: text(args, "requestId")?,
        decision: arg(args, "decision")?,
        suggestion: arg(args, "suggestion")?,
    })
}

fn route_chats(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "list_chats" => reply(hive.list_chats()),
        "get_chat" => reply(hive.get_chat(&text(args, "chatId")?)),
        "list_chats_page" => reply(hive.list_chats_page(&all_args(args)?)),
        "chat_counts" => reply(hive.chat_counts(&all_args(args)?)),
        "list_chats_changed" => reply(hive.list_chats_changed(&all_args(args)?)),
        "search_chats" => reply(hive.search_chats(&all_args(args)?)),
        "create_chat" => reply(hive.create_chat(arg(args, "draft")?)),
        "set_chat_state" => reply(hive.set_chat_state(&text(args, "chatId")?, arg(args, "state")?)),
        "remove_chat_worktree" => reply(hive.remove_chat_worktree(&text(args, "chatId")?)),
        "send_message" => {
            reply(hive.send_message(&text(args, "chatId")?, &text(args, "text")?, arg(args, "attachments")?))
        }
        "interrupt_chat" => reply(hive.interrupt_chat(&text(args, "chatId")?)),
        "update_chat_options" => reply(hive.update_chat_options(&text(args, "chatId")?, &arg(args, "options")?)),
        "answer_permission" => reply(hive.answer_permission(&text(args, "chatId")?, &permission_answer(args)?)),
        "answer_question" => {
            reply(hive.answer_question(&text(args, "chatId")?, &text(args, "requestId")?, &arg(args, "answers")?))
        }
        "discover_capabilities" => {
            reply(hive.discover_capabilities(arg(args, "command")?, &text(args, "projectId")?, arg(args, "model")?))
        }
        "plan_usage" => reply(hive.plan_usage(arg(args, "command")?)),
        "refresh_plan_usage" => reply(hive.refresh_plan_usage(arg(args, "command")?)),
        "load_chat_history" => reply(hive.load_chat_history(&text(args, "chatId")?)),
        "load_chat_history_page" => reply(hive.load_chat_history_page(&all_args(args)?)),
        "load_chat_image" => reply(hive.load_chat_image(&all_args(args)?)),
        "load_chat_media" => reply(hive.load_chat_media(&all_args(args)?)),
        "list_subagents" => reply(hive.list_subagents(&text(args, "chatId")?)),
        "create_side_chat" => reply(hive.create_side_chat(&text(args, "chatId")?)),
        "list_side_chats" => reply(hive.list_side_chats(&text(args, "chatId")?)),
        "summarize_side_chat" => reply(hive.summarize_side_chat(&text(args, "chatId")?)),
        "list_session_worktrees" => reply(hive.list_session_worktrees(&text(args, "chatId")?)),
        "session_worktree_diff" => reply(hive.session_worktree_diff(
            &text(args, "chatId")?,
            &text(args, "worktreePath")?,
            arg::<Option<String>>(args, "file")?.as_deref(),
        )),
        _ => return Ok(None),
    };
    value.map(Some)
}

fn new_branch(args: &Value) -> Result<NewBranch, String> {
    Ok(NewBranch { name: text(args, "name")?, from: arg(args, "from")?, force: arg(args, "force")? })
}

fn read_file_reply(hive: &Hive, args: &Value) -> Result<Value, String> {
    let (target, rel_path) = (arg(args, "target")?, text(args, "relPath")?);
    if arg::<Option<bool>>(args, "revealSecrets")?.unwrap_or(false) {
        return reply(hive.read_file(&target, &rel_path));
    }
    reply(hive.read_file_unless_secret(&target, &rel_path))
}

fn guarded_commit(args: &Value) -> Result<GuardedCommit, String> {
    Ok(GuardedCommit {
        message: text(args, "message")?,
        files: arg(args, "files")?,
        allowed_secrets: arg::<Option<Vec<String>>>(args, "allowedSecrets")?.unwrap_or_default(),
    })
}

fn route_workdirs(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "list_project_files" => reply(hive.list_project_files(&arg(args, "target")?)),
        "list_dir" => reply(hive.list_dir(&arg(args, "target")?, &text(args, "relPath")?)),
        "read_file" => read_file_reply(hive, args),
        "git_status" => reply(hive.git_status(&arg(args, "target")?)),
        "git_file_diff" => reply(hive.git_file_diff(&arg(args, "target")?, &text(args, "file")?)),
        "git_log" => reply(hive.git_log(&arg(args, "target")?, arg(args, "count")?)),
        "git_branches" => reply(hive.git_branches(&arg(args, "target")?)),
        "git_checkout" => reply(hive.git_checkout(&arg(args, "target")?, &text(args, "branch")?, arg(args, "force")?)),
        "git_create_branch" => reply(hive.git_create_branch(&arg(args, "target")?, &new_branch(args)?)),
        "git_commit" => reply(hive.git_commit_unless_secret(&arg(args, "target")?, &guarded_commit(args)?)),
        "git_push" => reply(hive.git_push(&arg(args, "target")?)),
        _ => return Ok(None),
    };
    value.map(Some)
}

fn route_pull_requests(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "pr_list" => reply(hive.pr_list(&text(args, "projectId")?, arg(args, "state")?, arg(args, "author")?)),
        "pr_view" => reply(hive.pr_view(&text(args, "projectId")?, arg(args, "number")?)),
        "pr_for_branch" => reply(hive.pr_for_branch(&text(args, "projectId")?, &text(args, "branch")?)),
        "pr_checks" => reply(hive.pr_checks(&text(args, "projectId")?, arg(args, "number")?)),
        "pr_diff" => reply(hive.pr_diff(&text(args, "projectId")?, arg(args, "number")?)),
        "pr_create" => reply(hive.pr_create(&arg(args, "target")?, arg(args, "draft")?)),
        "pr_merge" => reply(hive.pr_merge(&text(args, "projectId")?, arg(args, "number")?, arg(args, "method")?)),
        "pr_projects_for_repository" => {
            reply(hive.pr_projects_for_repository(&text(args, "owner")?, &text(args, "name")?))
        }
        _ => return Ok(None),
    };
    value.map(Some)
}

fn route_processes(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "list_scripts" => reply(hive.list_scripts(&text(args, "projectId")?)),
        "add_script" => {
            reply(hive.add_script(&text(args, "projectId")?, &text(args, "name")?, &text(args, "command")?))
        }
        "remove_script" => reply(hive.remove_script(&text(args, "scriptId")?)),
        "run_script" => reply(hive.run_script(&text(args, "scriptId")?)),
        "stop_script" => reply(hive.stop_script(&text(args, "runId")?)),
        "terminal_open" => reply(hive.terminal_open(&arg(args, "target")?, arg(args, "cols")?, arg(args, "rows")?)),
        "terminal_write" => reply(hive.terminal_write(&text(args, "terminalId")?, &text(args, "data")?)),
        "terminal_resize" => {
            reply(hive.terminal_resize(&text(args, "terminalId")?, arg(args, "cols")?, arg(args, "rows")?))
        }
        "terminal_close" => reply(hive.terminal_close(&text(args, "terminalId")?)),
        _ => return Ok(None),
    };
    value.map(Some)
}

fn voice_clip(args: &Value) -> Result<VoiceClip, String> {
    Ok(VoiceClip { audio_base64: text(args, "audioBase64")?, mime_type: text(args, "mimeType")? })
}

fn route_voice(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "voice_status" => reply(hive.voice_status()),
        "prepare_voice" => reply(hive.prepare_voice()),
        "transcribe_audio" => reply(hive.transcribe_audio(&voice_clip(args)?)),
        "send_voice_message" => reply(hive.send_voice_message(&text(args, "chatId")?, &voice_clip(args)?)),
        _ => return Ok(None),
    };
    value.map(Some)
}

fn route_schedules(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "list_schedules" => reply(hive.list_schedules()),
        "create_schedule" => reply(hive.create_schedule(&arg(args, "draft")?)),
        "update_schedule" => reply(hive.update_schedule(&text(args, "scheduleId")?, &arg(args, "draft")?)),
        "set_schedule_enabled" => reply(hive.set_schedule_enabled(&text(args, "scheduleId")?, arg(args, "enabled")?)),
        "delete_schedule" => reply(hive.delete_schedule(&text(args, "scheduleId")?)),
        "run_schedule" => reply(hive.run_schedule(&text(args, "scheduleId")?)),
        _ => return Ok(None),
    };
    value.map(Some)
}

fn route_machine(hive: &Hive, command: &str, args: &Value) -> Routed {
    let value = match command {
        "usage_costs" => reply(hive.usage_costs()),
        "machine_health" => reply(hive.machine_health()),
        "restart_hive" => reply(hive.restart_hive(&all_args(args)?)),
        "register_push" => reply(hive.register_push(&all_args(args)?)),
        "unregister_push" => reply(hive.unregister_push(&text(args, "token")?)),
        _ => return Ok(None),
    };
    value.map(Some)
}

impl Hive {
    pub fn dispatch(&self, command: &str, args: &Value) -> Result<Value, String> {
        for route in ROUTES {
            if let Some(value) = route(self, command, args)? {
                return Ok(value);
            }
        }
        Err(format!("unknown command: {command}"))
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use serde_json::json;

    use super::*;
    use crate::chats::Chat;
    use crate::runtime::CHAT_UPDATED;
    use crate::workspaces::WORKSPACES_UPDATED;

    fn scratch_hive() -> (Hive, std::path::PathBuf) {
        let folder = std::env::temp_dir().join(format!("exarch-dispatch-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        (Hive::in_memory(&folder).unwrap(), folder)
    }

    fn first_workspace_id(hive: &Hive) -> String {
        hive.dispatch("list_workspaces", &json!({})).unwrap()[0]["id"].as_str().unwrap().to_string()
    }

    #[test]
    fn answers_commands_with_the_same_json_the_desktop_receives() {
        let (hive, _) = scratch_hive();
        let created = hive.dispatch("create_workspace", &json!({"name": "Work"})).unwrap();
        assert_eq!(created, serde_json::to_value(hive.list_workspaces().unwrap()[1].clone()).unwrap());
        let renamed = hive.dispatch("rename_workspace", &json!({"workspaceId": created["id"], "name": "Ops"}));
        assert_eq!(renamed, Ok(Value::Null));
        assert_eq!(hive.dispatch("list_workspaces", &json!({})).unwrap()[1]["name"], "Ops");
    }

    #[test]
    fn rejects_unknown_commands_missing_arguments_and_failed_lookups() {
        let (hive, _) = scratch_hive();
        assert_eq!(hive.dispatch("reveal_project", &json!({})), Err("unknown command: reveal_project".into()));
        let missing = hive.dispatch("create_workspace", &json!({})).unwrap_err();
        assert!(missing.starts_with("invalid argument `name`"), "{missing}");
        let unknown_chat = hive.dispatch("set_chat_state", &json!({"chatId": "nope", "state": "done"}));
        assert_eq!(unknown_chat, Err("chat not found".into()));
    }

    #[test]
    fn publishes_chat_updates_to_subscribers_with_the_chat_as_payload() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
            "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        hive.events().subscribe(move |event| sink.lock().unwrap().push(serde_json::to_string(event).unwrap()));
        let options = json!({"command": "claude", "model": "opus", "effort": "", "permissionMode": "plan",
            "fastMode": false, "ultracode": false});
        let updated = hive.dispatch("update_chat_options", &json!({"chatId": chat["id"], "options": options})).unwrap();
        let expected: Chat = crate::chats::chat(&hive.db().connection(), chat["id"].as_str().unwrap()).unwrap();
        assert_eq!(updated["model"], "opus");
        assert_eq!(
            *seen.lock().unwrap(),
            vec![format!(r#"{{"name":"{CHAT_UPDATED}","payload":{}}}"#, serde_json::to_string(&expected).unwrap())]
        );
    }

    #[test]
    fn opens_side_chats_over_the_wire_only_once_the_chat_has_context() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
            "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
        let unforkable = hive.dispatch("create_side_chat", &json!({"chatId": chat["id"]})).unwrap_err();
        assert!(unforkable.contains("send a message"), "{unforkable}");
        assert_eq!(hive.dispatch("list_side_chats", &json!({"chatId": chat["id"]})), Ok(json!([])));
        let not_side = hive.dispatch("summarize_side_chat", &json!({"chatId": chat["id"]})).unwrap_err();
        assert!(not_side.contains("not a side chat"), "{not_side}");
    }

    #[test]
    fn answers_one_chat_the_way_the_chat_list_shows_it() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
            "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
        let listed = hive.dispatch("list_chats", &json!({})).unwrap()[0].clone();
        assert_eq!(hive.dispatch("get_chat", &json!({"chatId": chat["id"]})), Ok(listed));
        assert_eq!(hive.dispatch("get_chat", &json!({"chatId": "nope"})), Err("chat not found".into()));
    }

    #[test]
    fn reads_project_files_but_keeps_secrets_closed_until_revealed() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        std::fs::write(folder.join(".env"), "TOKEN=1").unwrap();
        let target = json!({"project": project.id});
        let hidden = hive.dispatch("read_file", &json!({"target": target, "relPath": ".env"}));
        assert!(hidden.unwrap_err().contains("secret-file"));
        let revealed = hive.dispatch("read_file", &json!({"target": target, "relPath": ".env", "revealSecrets": true}));
        assert_eq!(revealed.unwrap()["text"], "TOKEN=1");
        assert_eq!(hive.dispatch("git_log", &json!({"target": target})), Ok(json!([])));
    }

    #[test]
    fn refuses_to_commit_secret_files_until_each_one_is_included() {
        let (hive, folder) = scratch_hive();
        let Some((root, _)) = crate::git::testing::scratch_repo("dispatch-commit") else { return };
        let project = hive.add_project(&first_workspace_id(&hive), &root).unwrap();
        std::fs::write(root.join("app.ts"), "x").unwrap();
        std::fs::write(root.join(".env"), "TOKEN=1").unwrap();
        let commit = json!({"target": {"project": project.id}, "message": "add app"});
        let refused = hive.dispatch("git_commit", &commit).unwrap_err();
        assert!(refused.contains("secret-files") && refused.contains(".env"), "{refused}");
        let passes_the_guard = |extra: Value| {
            let mut call = commit.clone();
            call.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            hive.dispatch("git_commit", &call).err().is_none_or(|error| !error.contains("secret-files"))
        };
        assert!(passes_the_guard(json!({"files": ["app.ts"]})));
        assert!(!passes_the_guard(json!({"files": ["."]})));
        assert!(passes_the_guard(json!({"allowedSecrets": [".env"]})));
        std::fs::remove_dir_all(root).unwrap();
        std::fs::remove_dir_all(folder).unwrap();
    }

    fn recorded_events(hive: &Hive) -> Arc<Mutex<Vec<String>>> {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        hive.events().subscribe(move |event| sink.lock().unwrap().push(format!("{}={}", event.name, event.payload)));
        seen
    }

    #[test]
    fn announces_every_workspace_and_project_change_whoever_makes_it() {
        let (hive, folder) = scratch_hive();
        let seen = recorded_events(&hive);
        let created = hive.dispatch("create_workspace", &json!({"name": "Work"})).unwrap();
        let first = first_workspace_id(&hive);
        hive.dispatch("rename_workspace", &json!({"workspaceId": created["id"], "name": "Ops"})).unwrap();
        hive.dispatch("reorder_workspaces", &json!({"workspaceIds": [created["id"], first]})).unwrap();
        let logo = json!({"mediaType": "image/png", "dataBase64": "aGk="});
        hive.dispatch("set_workspace_logo", &json!({"workspaceId": created["id"], "logo": logo})).unwrap();
        let project = hive.add_project(&first, &folder).unwrap();
        hive.dispatch("remove_project", &json!({"projectId": project.id})).unwrap();
        assert!(hive.dispatch("rename_workspace", &json!({"workspaceId": "ghost", "name": "x"})).is_err());
        hive.dispatch("list_workspaces", &json!({})).unwrap();
        assert_eq!(*seen.lock().unwrap(), vec![format!("{WORKSPACES_UPDATED}=null"); 6]);
    }

    #[test]
    fn announces_tags_attached_to_or_detached_from_a_workspace() {
        let (hive, _) = scratch_hive();
        let workspace = first_workspace_id(&hive);
        let tag = hive.dispatch("create_tag", &json!({"name": "client", "color": "sky"})).unwrap();
        let seen = recorded_events(&hive);
        hive.dispatch("attach_tag", &json!({"workspaceId": workspace, "tagId": tag["id"]})).unwrap();
        hive.dispatch("detach_tag", &json!({"workspaceId": workspace, "tagId": tag["id"]})).unwrap();
        assert_eq!(*seen.lock().unwrap(), vec![format!("{WORKSPACES_UPDATED}=null"); 2]);
    }

    #[test]
    fn announces_project_paths_tags_and_tag_colors() {
        let (hive, folder) = scratch_hive();
        let workspace = first_workspace_id(&hive);
        let seen = recorded_events(&hive);
        hive.dispatch("add_project_path", &json!({"workspaceId": workspace, "path": folder})).unwrap();
        let tag = hive.dispatch("create_tag", &json!({"name": "client", "color": "sky"})).unwrap();
        hive.dispatch("set_tag_color", &json!({"tagId": tag["id"], "color": "rose"})).unwrap();
        assert!(hive.dispatch("add_project_path", &json!({"workspaceId": workspace, "path": "relative"})).is_err());
        assert!(hive.dispatch("set_tag_color", &json!({"tagId": "ghost", "color": "rose"})).is_err());
        assert_eq!(*seen.lock().unwrap(), vec![format!("{WORKSPACES_UPDATED}=null"); 3]);
    }

    #[test]
    fn adds_projects_only_from_absolute_existing_folders_by_their_canonical_path() {
        let (hive, folder) = scratch_hive();
        let workspace = first_workspace_id(&hive);
        let file = folder.join("notes.txt");
        std::fs::write(&file, "hi").unwrap();
        std::fs::create_dir(folder.join("inner")).unwrap();
        for path in [json!("relative/path"), json!(folder.join("missing")), json!(file), json!("")] {
            let refused = hive.dispatch("add_project_path", &json!({"workspaceId": workspace, "path": path}));
            assert!(refused.unwrap_err().starts_with("invalid input"), "{path}");
        }
        let roundabout = folder.join("inner").join("..");
        let added = hive.dispatch("add_project_path", &json!({"workspaceId": workspace, "path": roundabout})).unwrap();
        assert_eq!(added["path"], std::fs::canonicalize(&folder).unwrap().to_string_lossy().as_ref());
        assert!(hive.dispatch("add_project_path", &json!({"workspaceId": "ghost", "path": folder})).is_err());
        assert_eq!(hive.list_workspaces().unwrap()[0].projects.len(), 1);
    }

    #[test]
    fn lists_child_folders_of_a_path_or_the_home_folder() {
        let (hive, folder) = scratch_hive();
        std::fs::create_dir(folder.join("api")).unwrap();
        std::fs::create_dir(folder.join(".hidden")).unwrap();
        std::fs::write(folder.join("notes.txt"), "hi").unwrap();
        let listing = hive.dispatch("list_folders", &json!({"path": folder})).unwrap();
        assert_eq!(listing["folders"].as_array().unwrap().len(), 1);
        assert_eq!(listing["folders"][0]["name"], "api");
        let home = hive.dispatch("list_folders", &json!({})).unwrap();
        let canonical_home = std::fs::canonicalize(dirs::home_dir().unwrap()).unwrap();
        assert_eq!(home["path"], canonical_home.to_string_lossy().as_ref());
        assert!(hive.dispatch("list_folders", &json!({"path": folder.join("notes.txt")})).is_err());
        assert!(hive.dispatch("list_folders", &json!({"path": 7})).is_err());
    }

    #[test]
    fn moving_a_chat_by_hand_drops_any_phone_alert_held_for_it() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
            "effort": "", "permissionMode": "default", "title": "Hello"});
        let created = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
        let chat_id = created["id"].as_str().unwrap();
        let before = hive.notifier().latest_alert_change(chat_id);
        hive.dispatch("set_chat_state", &json!({"chatId": chat_id, "state": "done"})).unwrap();
        let after_done = hive.notifier().latest_alert_change(chat_id);
        hive.dispatch("set_chat_state", &json!({"chatId": chat_id, "state": "review"})).unwrap();
        assert!(before < after_done && after_done < hive.notifier().latest_alert_change(chat_id));
    }

    #[test]
    fn announces_created_chats_and_state_changes_with_the_chat_as_payload() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        let seen = recorded_events(&hive);
        let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
            "effort": "", "permissionMode": "default", "title": "Hello"});
        let created = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
        let moved = hive.dispatch("set_chat_state", &json!({"chatId": created["id"], "state": "done"})).unwrap();
        assert!(hive.dispatch("set_chat_state", &json!({"chatId": "ghost", "state": "done"})).is_err());
        assert_eq!(moved["state"], "done");
        let announced: Vec<(String, Value)> = seen
            .lock()
            .unwrap()
            .iter()
            .map(|event| {
                let (name, payload) = event.split_once('=').unwrap();
                (name.to_string(), serde_json::from_str(payload).unwrap())
            })
            .collect();
        assert_eq!(announced, vec![(CHAT_UPDATED.to_string(), created), (CHAT_UPDATED.to_string(), moved)]);
    }

    #[test]
    fn pages_chats_and_counts_them_over_the_wire() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
            "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
        let page = hive.dispatch("list_chats_page", &json!({"projectId": project.id, "states": ["review"]})).unwrap();
        assert_eq!(page, json!({"chats": [chat], "nextCursor": null}));
        let counts = hive.dispatch("chat_counts", &json!({"workspaceId": chat["workspaceId"]})).unwrap();
        assert_eq!(counts["review"], 1);
        assert_eq!(counts["done"], 0);
    }

    #[test]
    fn lists_changed_chats_over_the_wire_with_the_hive_clock() {
        let (hive, folder) = scratch_hive();
        let project = hive.add_project(&first_workspace_id(&hive), &folder).unwrap();
        let draft = json!({"projectId": project.id, "provider": "Claude Code", "command": "claude", "model": "default",
            "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.dispatch("create_chat", &json!({"draft": draft})).unwrap();
        let changes = hive.dispatch("list_chats_changed", &json!({"since": chat["updatedAt"]})).unwrap();
        assert_eq!(changes["chats"], json!([chat]));
        assert_eq!(changes["isComplete"], true);
        assert!(changes["asOf"].as_i64().unwrap() >= chat["updatedAt"].as_i64().unwrap());
        assert!(hive.dispatch("list_chats_changed", &json!({})).unwrap_err().starts_with("invalid arguments"));
    }

    #[test]
    fn checks_restart_requests_before_asking_the_host_to_restart() {
        let (hive, _) = scratch_hive();
        for args in [json!({"force": "yes"}), json!({"force": true, "now": true})] {
            let refused = hive.dispatch("restart_hive", &args).unwrap_err();
            assert!(refused.starts_with("invalid arguments"), "{args}: {refused}");
        }
        let restarts = Arc::new(Mutex::new(0));
        let counted = restarts.clone();
        hive.on_restart_request(move || *counted.lock().unwrap() += 1);
        assert_eq!(hive.dispatch("restart_hive", &json!({})), Ok(Value::Null));
        assert_eq!(*restarts.lock().unwrap(), 1);
    }

    #[test]
    fn registers_and_forgets_a_phone_for_pushes_only_with_valid_arguments() {
        let (hive, _) = scratch_hive();
        let key = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";
        let valid = json!({"token": "ExponentPushToken[abc123]", "key": key, "hiveId": "mj3k-x9a2b"});
        assert_eq!(hive.dispatch("register_push", &valid), Ok(Value::Null));
        let refused = [
            json!({"token": "ExponentPushToken[abc123]", "key": "c2hvcnQ=", "hiveId": "h1"}),
            json!({"token": "https://evil.example", "key": key, "hiveId": "h1"}),
            json!({"token": "ExponentPushToken[abc123]", "key": key}),
        ];
        for args in refused {
            assert!(hive.dispatch("register_push", &args).is_err(), "{args}");
        }
        let newer_phone = json!({"token": "ExpoPushToken[newer]", "key": key, "hiveId": "h1", "platform": "android"});
        assert_eq!(hive.dispatch("register_push", &newer_phone), Ok(Value::Null));
        let stored = || crate::push::push_devices(&hive.db().connection()).unwrap().len();
        assert_eq!(stored(), 2);
        assert!(hive.dispatch("unregister_push", &json!({"token": "drop table"})).is_err());
        assert!(hive.dispatch("unregister_push", &json!({})).is_err());
        assert_eq!(hive.dispatch("unregister_push", &json!({"token": "ExponentPushToken[abc123]"})), Ok(Value::Null));
        assert_eq!(hive.dispatch("unregister_push", &json!({"token": "ExponentPushToken[abc123]"})), Ok(Value::Null));
        assert_eq!(stored(), 1);
    }

    #[test]
    fn answers_usage_costs_for_every_claude_account() {
        let (hive, _) = scratch_hive();
        let costs = hive.dispatch("usage_costs", &json!({})).unwrap();
        let accounts: Vec<&str> =
            costs["accounts"].as_array().unwrap().iter().map(|account| account["command"].as_str().unwrap()).collect();
        assert_eq!(accounts, vec!["claude", "claude-lyxa", "claude-lyxa-team"]);
        assert_eq!(costs["topChats"], json!([]));
    }

    #[test]
    fn rejects_unknown_states_fields_and_malformed_limits_when_paging() {
        let (hive, _) = scratch_hive();
        for args in [
            json!({"states": ["archived"]}),
            json!({"states": "done"}),
            json!({"limit": 2.5}),
            json!({"workspace": "w1"}),
            json!({"cursor": 7}),
        ] {
            let refused = hive.dispatch("list_chats_page", &args).unwrap_err();
            assert!(refused.starts_with("invalid arguments"), "{args}: {refused}");
        }
        assert!(hive.dispatch("chat_counts", &json!({"states": ["done"]})).is_err());
        assert!(hive.dispatch("list_chats_page", &json!({"states": []})).is_err());
    }
}
