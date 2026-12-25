use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::chats::{self, CHAT_COLUMNS, Chat, ChatState, PermissionMode, Provider, chat_from_row};
use crate::db::{new_id, now_millis};
use crate::error::{AppError, AppResult};
use crate::hive::Hive;
use crate::process::{Launch, SessionFlag};
use crate::protocol::{self, AgentEvent, LineEvent, PermissionRequest, RuleScope};
use crate::runtime::{self, CHAT_UPDATED};
use crate::transcripts;

pub const SIDE_CHAT_UPDATED: &str = "side-chat-updated";
pub const SIDE_CHAT_PERMISSION_MODE: PermissionMode = PermissionMode::Default;
const EDIT_TOOLS: [&str; 3] = ["Edit", "Write", "NotebookEdit"];
const PROMPTED_TOOLS: [&str; 1] = ["Bash"];
const MODE_CHANGE: &str = "setMode";
const MAX_OPENING_LENGTH: usize = 500;
const NESTED_SIDE_CHAT: &str = "a side chat cannot open a side chat of its own";
const CLAUDE_ONLY: &str = "side chats need a Claude Code chat";
const NO_CONTEXT_YET: &str = "send a message in this chat before opening a side chat";
const NOT_A_SIDE_CHAT: &str = "this chat is not a side chat";
const NOTHING_TO_SUMMARIZE: &str = "this side chat has no messages to summarize yet";
const EDITING_MODE: &str = "a side chat stays read-only in supervised mode";
const EMPTY_SUMMARY: &str = "the side chat answered without a summary";
const FAILED_SUMMARY: &str = "the side chat could not write a summary";

pub(crate) fn insert_side_chat(connection: &Connection, parent: &Chat) -> AppResult<Chat> {
    let (id, now) = (new_id(), now_millis());
    connection.execute(
        "INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, title, state, \
         created_at, updated_at, branch, worktree_path, permission_mode, fast_mode, ultracode, last_user_message_at, \
         agent, changed_at, parent_chat_id, fork_session_id) \
         SELECT ?2, workspace_id, project_id, provider, command, model, effort, ?3, title, ?4, ?5, ?5, branch, \
         worktree_path, ?6, fast_mode, ultracode, ?5, agent, ?5, id, session_id FROM chats WHERE id = ?1",
        params![parent.id, id, new_id(), ChatState::Review.as_str(), now, SIDE_CHAT_PERMISSION_MODE.as_str()],
    )?;
    chats::chat(connection, &id)
}

pub fn side_chats(connection: &Connection, parent_chat_id: &str) -> AppResult<Vec<Chat>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {CHAT_COLUMNS} FROM chats WHERE parent_chat_id = ?1 ORDER BY created_at DESC, id DESC"
    ))?;
    let linked = statement.query_map([parent_chat_id], chat_from_row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(linked)
}

fn ensure_forkable(parent: &Chat) -> AppResult<()> {
    if parent.parent_chat_id.is_some() {
        return Err(AppError::Invalid(NESTED_SIDE_CHAT.into()));
    }
    if parent.provider == Provider::Codex {
        return Err(AppError::Invalid(CLAUDE_ONLY.into()));
    }
    Ok(())
}

pub(crate) fn ensure_read_only(chat: &Chat, mode: PermissionMode) -> AppResult<()> {
    if chat.parent_chat_id.is_some() && mode != SIDE_CHAT_PERMISSION_MODE {
        return Err(AppError::Invalid(EDITING_MODE.into()));
    }
    Ok(())
}

fn side_chat_text(connection: &Connection, chat_id: &str, column: &str) -> AppResult<Option<String>> {
    let found = connection
        .query_row(&format!("SELECT {column} FROM chats WHERE id = ?1"), [chat_id], |row| row.get(0))
        .optional()?;
    Ok(found.flatten())
}

pub(crate) fn fork_session_id(connection: &Connection, chat_id: &str) -> AppResult<Option<String>> {
    side_chat_text(connection, chat_id, "fork_session_id")
}

pub(crate) fn opening_line_id(connection: &Connection, chat_id: &str) -> AppResult<Option<String>> {
    side_chat_text(connection, chat_id, "opening_line_id")
}

pub(crate) fn remember_opening(connection: &Connection, chat_id: &str, line_id: &str) -> AppResult<()> {
    connection.execute(
        "UPDATE chats SET opening_line_id = ?2 \
         WHERE id = ?1 AND parent_chat_id IS NOT NULL AND opening_line_id IS NULL",
        params![chat_id, line_id],
    )?;
    Ok(())
}

pub(crate) fn forget_opening(connection: &Connection, chat_id: &str) -> AppResult<()> {
    connection.execute("UPDATE chats SET opening_line_id = NULL WHERE id = ?1", [chat_id])?;
    Ok(())
}

fn is_side_chat(connection: &Connection, chat_id: &str) -> AppResult<bool> {
    Ok(side_chat_text(connection, chat_id, "parent_chat_id")?.is_some())
}

pub(crate) fn allowed_scope(
    connection: &Connection,
    chat_id: &str,
    scope: Option<RuleScope>,
) -> AppResult<Option<RuleScope>> {
    if scope == Some(RuleScope::LocalSettings) && is_side_chat(connection, chat_id)? {
        return Ok(Some(RuleScope::Session));
    }
    Ok(scope)
}

pub(crate) fn first_session_flag(chat: &Chat, fork_session_id: Option<String>) -> SessionFlag {
    match fork_session_id {
        Some(from) => SessionFlag::Fork { from, into: chat.session_id.clone() },
        None => SessionFlag::Start(chat.session_id.clone()),
    }
}

pub(crate) fn side_chat_permissions() -> Value {
    json!({"ask": PROMPTED_TOOLS, "deny": EDIT_TOOLS})
}

fn is_mode_change(suggestion: &Value) -> bool {
    suggestion.get("type").and_then(Value::as_str) == Some(MODE_CHANGE)
}

pub(crate) fn answerable(
    connection: &Connection,
    chat_id: &str,
    request: PermissionRequest,
) -> AppResult<PermissionRequest> {
    if !is_side_chat(connection, chat_id)? {
        return Ok(request);
    }
    let suggestions = request.suggestions.into_iter().filter(|suggestion| !is_mode_change(suggestion)).collect();
    Ok(PermissionRequest { suggestions, ..request })
}

pub(crate) fn events_from_opening(events: Vec<LineEvent>, opening_line_id: Option<&str>) -> Vec<LineEvent> {
    let Some(opening_line_id) = opening_line_id else { return Vec::new() };
    let opening = events.iter().position(|line_event| line_event.line_id.as_deref() == Some(opening_line_id));
    match opening {
        Some(index) => events.into_iter().skip(index).collect(),
        None => Vec::new(),
    }
}

fn opening_message(events: &[LineEvent]) -> Option<String> {
    events.iter().find_map(|line_event| match &line_event.event {
        AgentEvent::UserText { text, .. } if !text.trim().is_empty() => {
            Some(protocol::clipped(text.trim(), MAX_OPENING_LENGTH))
        }
        _ => None,
    })
}

fn summary_prompt(opening: &str) -> String {
    format!(
        "Summarize this side conversation so I can paste it into the main chat. It began with my message \
         \"{opening}\". Cover only what came from that message on: the question, what we found, and any decision \
         or next step. Write at most five short plain-text bullets, no preamble, and use no tools."
    )
}

fn summary_of(events: &[AgentEvent]) -> AppResult<String> {
    if let Some(AgentEvent::TurnEnded { is_error: true, message, .. }) = events.last() {
        return Err(AppError::Agent(message.clone().unwrap_or_else(|| FAILED_SUMMARY.into())));
    }
    let reply = events.iter().rev().find_map(|event| match event {
        AgentEvent::Text { text, .. } if !text.trim().is_empty() => Some(text.trim().to_string()),
        _ => None,
    });
    reply.ok_or_else(|| AppError::Agent(EMPTY_SUMMARY.into()))
}

impl Hive {
    pub(crate) fn emit_chat_updated(&self, chat: &Chat) {
        let name = if chat.parent_chat_id.is_some() { SIDE_CHAT_UPDATED } else { CHAT_UPDATED };
        self.emit(name, chat);
    }

    fn side_chat(&self, chat_id: &str) -> AppResult<Chat> {
        let chat = chats::chat(&self.db().connection(), chat_id)?;
        if chat.parent_chat_id.is_none() {
            return Err(AppError::Invalid(NOT_A_SIDE_CHAT.into()));
        }
        Ok(chat)
    }

    pub fn create_side_chat(&self, chat_id: &str) -> AppResult<Chat> {
        let connection = self.db().connection();
        let parent = chats::chat(&connection, chat_id)?;
        ensure_forkable(&parent)?;
        chats::chat_root(&connection, &parent)?;
        transcripts::find(&parent.session_id).ok_or_else(|| AppError::Invalid(NO_CONTEXT_YET.into()))?;
        let created = insert_side_chat(&connection, &parent)?;
        self.emit_chat_updated(&created);
        Ok(created)
    }

    pub fn list_side_chats(&self, chat_id: &str) -> AppResult<Vec<Chat>> {
        side_chats(&self.db().connection(), chat_id)
    }

    pub(crate) fn has_working_side_chat(&self, parent_chat_id: &str) -> AppResult<bool> {
        let linked = side_chats(&self.db().connection(), parent_chat_id)?;
        Ok(linked.iter().any(|side| side.state.is_turn_active()))
    }

    pub(crate) fn close_side_chats(&self, parent_chat_id: &str) -> AppResult<()> {
        let linked = side_chats(&self.db().connection(), parent_chat_id)?;
        for side in linked.into_iter().filter(|side| side.state != ChatState::Done) {
            self.set_chat_state(&side.id, ChatState::Done)?;
        }
        Ok(())
    }

    pub fn summarize_side_chat(&self, chat_id: &str) -> AppResult<String> {
        let side = self.side_chat(chat_id)?;
        let _summarizing = self.runtime().claim_summary(chat_id)?;
        let history = self.load_chat_history(chat_id)?;
        let opening = opening_message(&history).ok_or_else(|| AppError::Invalid(NOTHING_TO_SUMMARIZE.into()))?;
        let cwd = chats::chat_root(&self.db().connection(), &side)?;
        let launch = Launch {
            command: side.command,
            model: &side.model,
            effort: &side.effort,
            permission_mode: SIDE_CHAT_PERMISSION_MODE,
            is_fast_mode: side.is_fast_mode,
            is_ultracode: false,
            agent: "",
            project_permissions: Some(side_chat_permissions()),
            session: SessionFlag::ForkUnsaved(side.session_id.clone()),
            cwd: &cwd,
        };
        summary_of(&runtime::one_turn_events(&launch, &summary_prompt(&opening))?)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use serde_json::json;

    use super::*;
    use crate::chat_pages::{ChatPageQuery, ChatScope, chat_counts, chat_page};
    use crate::chats::{AgentCommand, ChatCheckout, NewChat, insert_chat};
    use crate::db::Db;
    use crate::workspaces::{ensure_default_workspace, workspaces};

    fn seeded_parent(connection: &Connection) -> Chat {
        ensure_default_workspace(connection).unwrap();
        let workspace_id = workspaces(connection).unwrap()[0].id.clone();
        connection
            .execute(
                "INSERT INTO projects (id, workspace_id, path, name) VALUES ('p1', ?1, '/tmp/p1', 'p1')",
                [workspace_id],
            )
            .unwrap();
        let draft = NewChat {
            project_id: "p1".into(),
            provider: Provider::Claude,
            command: AgentCommand::ClaudeLyxa,
            model: "opus".into(),
            effort: "high".into(),
            permission_mode: PermissionMode::BypassPermissions,
            is_fast_mode: true,
            is_ultracode: false,
            agent: "plugin:coding".into(),
            title: "Fix the sort".into(),
        };
        let checkout = ChatCheckout { branch: Some("fix-sort".into()), worktree_path: Some("/tmp/w1".into()) };
        insert_chat(connection, draft, checkout).unwrap()
    }

    fn line(event: AgentEvent, line_id: Option<&str>) -> LineEvent {
        LineEvent { event, line_id: line_id.map(String::from), happened_at: None }
    }

    fn user_text(text: &str) -> AgentEvent {
        protocol::sent_user_text(text, &[])
    }

    fn reply(text: &str) -> AgentEvent {
        AgentEvent::Text { message_id: "m1".into(), text: text.into() }
    }

    #[test]
    fn links_a_read_only_side_chat_to_its_parent_with_its_own_session() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        let side = insert_side_chat(&connection, &parent).unwrap();
        assert_eq!(side.parent_chat_id.as_deref(), Some(parent.id.as_str()));
        assert_ne!(side.session_id, parent.session_id);
        assert_eq!(side.permission_mode, PermissionMode::Default);
        assert_eq!(side.state, ChatState::Review);
        assert_eq!((side.command, side.model.as_str(), side.agent.as_str()), (parent.command, "opus", "plugin:coding"));
        assert_eq!((side.branch.clone(), side.worktree_path.clone()), (parent.branch.clone(), parent.worktree_path));
        let listed: Vec<String> =
            side_chats(&connection, &parent.id).unwrap().into_iter().map(|chat| chat.id).collect();
        assert_eq!(listed, [side.id]);
    }

    #[test]
    fn keeps_side_chats_out_of_chat_lists_pages_and_counts() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        insert_side_chat(&connection, &parent).unwrap();
        let listed: Vec<String> = chats::chats(&connection).unwrap().into_iter().map(|chat| chat.id).collect();
        assert_eq!(listed, [parent.id]);
        let page = chat_page(&connection, &ChatPageQuery::default()).unwrap();
        assert_eq!(page.chats.len(), 1);
        let counts = chat_counts(&connection, &ChatScope::default()).unwrap();
        assert_eq!(counts.values().sum::<i64>(), 1);
    }

    #[test]
    fn opens_side_chats_only_from_main_claude_chats() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        let side = insert_side_chat(&connection, &parent).unwrap();
        assert!(ensure_forkable(&parent).is_ok());
        assert!(ensure_forkable(&side).is_err());
        assert!(ensure_forkable(&Chat { provider: Provider::Codex, ..parent }).is_err());
    }

    #[test]
    fn keeps_a_side_chat_in_supervised_mode() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        let side = insert_side_chat(&connection, &parent).unwrap();
        assert!(ensure_read_only(&side, PermissionMode::Default).is_ok());
        assert!(ensure_read_only(&side, PermissionMode::Plan).is_err());
        assert!(ensure_read_only(&side, PermissionMode::AcceptEdits).is_err());
        assert!(ensure_read_only(&side, PermissionMode::BypassPermissions).is_err());
        assert!(ensure_read_only(&parent, PermissionMode::BypassPermissions).is_ok());
    }

    #[test]
    fn forks_the_session_the_parent_had_when_the_side_chat_opened() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        let side = insert_side_chat(&connection, &parent).unwrap();
        chats::update_session_id(&connection, &parent.id, &new_id()).unwrap();
        let recorded = fork_session_id(&connection, &side.id).unwrap();
        let SessionFlag::Fork { from, into } = first_session_flag(&side, recorded) else { panic!("not a fork") };
        assert_eq!((from, into), (parent.session_id.clone(), side.session_id));
        let unforked = fork_session_id(&connection, &parent.id).unwrap();
        assert!(matches!(first_session_flag(&parent, unforked), SessionFlag::Start(id) if id == parent.session_id));
    }

    #[test]
    fn asks_before_every_shell_command_and_denies_file_edits_whatever_the_parent_allows() {
        let expected = json!({"ask": ["Bash"], "deny": ["Edit", "Write", "NotebookEdit"]});
        assert_eq!(side_chat_permissions(), expected);
    }

    fn approval(suggestions: Vec<Value>) -> PermissionRequest {
        PermissionRequest {
            request_id: "r1".into(),
            tool_use_id: None,
            tool_name: "Bash".into(),
            input: json!({"command": "sed -i s/a/b/ x"}),
            suggestions,
            is_rule_suppressed: false,
            prompt: AgentEvent::Interrupted,
        }
    }

    #[test]
    fn drops_mode_changes_from_what_a_side_chat_can_always_allow() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        let side = insert_side_chat(&connection, &parent).unwrap();
        let rule = json!({"type": "addRules", "rules": [{"toolName": "Read"}], "behavior": "allow"});
        let mode = json!({"type": "setMode", "mode": "acceptEdits", "destination": "session"});
        let offered = approval(vec![rule.clone(), mode.clone()]);
        let for_side = answerable(&connection, &side.id, offered.clone()).unwrap();
        assert_eq!(for_side.suggestions, std::slice::from_ref(&rule));
        assert_eq!(answerable(&connection, &parent.id, offered).unwrap().suggestions, [rule, mode]);
    }

    #[test]
    fn remembers_the_first_message_a_side_chat_sends_until_it_forks_again() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        let side = insert_side_chat(&connection, &parent).unwrap();
        assert_eq!(opening_line_id(&connection, &side.id).unwrap(), None);
        remember_opening(&connection, &side.id, "u2").unwrap();
        remember_opening(&connection, &side.id, "u3").unwrap();
        remember_opening(&connection, &parent.id, "u9").unwrap();
        assert_eq!(opening_line_id(&connection, &side.id).unwrap().as_deref(), Some("u2"));
        assert_eq!(opening_line_id(&connection, &parent.id).unwrap(), None);
        forget_opening(&connection, &side.id).unwrap();
        remember_opening(&connection, &side.id, "u4").unwrap();
        assert_eq!(opening_line_id(&connection, &side.id).unwrap().as_deref(), Some("u4"));
    }

    #[test]
    fn keeps_a_side_chat_rule_for_that_chat_instead_of_the_whole_project() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let parent = seeded_parent(&connection);
        let side = insert_side_chat(&connection, &parent).unwrap();
        let project = Some(RuleScope::LocalSettings);
        assert_eq!(allowed_scope(&connection, &side.id, project).unwrap(), Some(RuleScope::Session));
        assert_eq!(allowed_scope(&connection, &side.id, None).unwrap(), None);
        assert_eq!(allowed_scope(&connection, &parent.id, project).unwrap(), project);
    }

    #[test]
    fn starts_the_side_history_at_its_own_first_message() {
        let interrupted = AgentEvent::ToolFinished { tool_use_id: "t1".into(), is_error: true };
        let side = vec![
            line(user_text("remember PELICAN"), Some("u1")),
            line(reply("OK"), Some("a1")),
            line(interrupted, Some("x1")),
            line(reply("No response requested."), Some("x2")),
            line(user_text("what is the codeword?"), Some("u2")),
            line(reply("PELICAN"), Some("a2")),
        ];
        let shown: Vec<Option<String>> =
            events_from_opening(side.clone(), Some("u2")).into_iter().map(|line_event| line_event.line_id).collect();
        assert_eq!(shown, [Some("u2".to_string()), Some("a2".to_string())]);
        assert!(events_from_opening(side.clone(), None).is_empty());
        assert!(events_from_opening(side, Some("not-written-yet")).is_empty());
    }

    #[test]
    fn refuses_a_second_summary_while_one_is_being_written() {
        let hive = scratch_hive();
        let first = hive.runtime().claim_summary("side-1").unwrap();
        assert!(hive.runtime().claim_summary("side-1").is_err());
        assert!(hive.runtime().claim_summary("side-2").is_ok());
        drop(first);
        assert!(hive.runtime().claim_summary("side-1").is_ok());
    }

    #[test]
    fn asks_for_a_summary_of_the_side_conversation_from_its_opening_message() {
        let history = [line(reply("hi"), None), line(user_text("  why SQLite?  "), Some("u2"))];
        let opening = opening_message(&history).unwrap();
        assert_eq!(opening, "why SQLite?");
        assert!(summary_prompt(&opening).contains("\"why SQLite?\""));
        assert!(opening_message(&[line(reply("hi"), None)]).is_none());
    }

    #[test]
    fn takes_the_last_reply_of_the_turn_as_the_summary() {
        let ended = AgentEvent::TurnEnded { is_error: false, cost_usd: None, message: None };
        let summary = summary_of(&[reply("thinking"), reply(" - We keep SQLite\n"), ended]).unwrap();
        assert_eq!(summary, "- We keep SQLite");
        let failed = AgentEvent::TurnEnded { is_error: true, cost_usd: None, message: Some("rate limited".into()) };
        assert_eq!(
            summary_of(&[reply("x"), failed]).unwrap_err().to_string(),
            AppError::Agent("rate limited".into()).to_string()
        );
        assert!(summary_of(&[AgentEvent::TurnEnded { is_error: false, cost_usd: None, message: None }]).is_err());
    }

    fn scratch_hive() -> Hive {
        let folder = std::env::temp_dir().join(format!("exarch-side-chats-{}", new_id()));
        std::fs::create_dir_all(&folder).unwrap();
        Hive::in_memory(&folder).unwrap()
    }

    fn state_of(hive: &Hive, chat_id: &str) -> ChatState {
        chats::chat(&hive.db().connection(), chat_id).unwrap().state
    }

    #[test]
    fn closes_every_open_side_chat_when_its_parent_is_done() {
        let hive = scratch_hive();
        let parent = seeded_parent(&hive.db().connection());
        let open = insert_side_chat(&hive.db().connection(), &parent).unwrap();
        let closed = insert_side_chat(&hive.db().connection(), &parent).unwrap();
        hive.set_chat_state(&closed.id, ChatState::Done).unwrap();
        hive.set_chat_state(&open.id, ChatState::Running).unwrap();
        assert_eq!(state_of(&hive, &parent.id), ChatState::Review);
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        hive.events().subscribe(move |event| sink.lock().unwrap().push(event.name));
        hive.set_chat_state(&parent.id, ChatState::Done).unwrap();
        assert_eq!(state_of(&hive, &open.id), ChatState::Done);
        assert_eq!(*seen.lock().unwrap(), [CHAT_UPDATED, SIDE_CHAT_UPDATED]);
    }

    #[test]
    fn counts_a_side_chat_as_working_only_while_its_turn_runs() {
        let hive = scratch_hive();
        let parent = seeded_parent(&hive.db().connection());
        let side = insert_side_chat(&hive.db().connection(), &parent).unwrap();
        assert!(!hive.has_working_side_chat(&parent.id).unwrap());
        chats::update_state(&hive.db().connection(), &side.id, ChatState::Permission).unwrap();
        assert!(hive.has_working_side_chat(&parent.id).unwrap());
        assert!(hive.remove_chat_worktree(&parent.id).unwrap_err().to_string().contains("side chats"));
    }

    #[test]
    fn announces_side_chats_apart_from_main_chats() {
        let hive = scratch_hive();
        let parent = seeded_parent(&hive.db().connection());
        let side = insert_side_chat(&hive.db().connection(), &parent).unwrap();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        hive.events().subscribe(move |event| sink.lock().unwrap().push(event.name));
        hive.set_chat_state(&side.id, ChatState::Review).unwrap();
        hive.set_chat_state(&parent.id, ChatState::Review).unwrap();
        assert_eq!(*seen.lock().unwrap(), [SIDE_CHAT_UPDATED, CHAT_UPDATED]);
        assert!(hive.summarize_side_chat(&parent.id).is_err());
    }
}
