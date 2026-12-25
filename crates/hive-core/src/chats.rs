use std::collections::HashSet;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::db::{new_id, now_millis};
use crate::error::{AppError, AppResult};
use crate::git;
use crate::hive::Hive;
use crate::prs::{ChatPullRequest, GitHub};
use crate::settings::{BRANCH_PREFIX_SETTING, START_FROM_REMOTE_SETTING, stored_setting};
use crate::workspaces::project;
use crate::worktrees::{self, WORK_IN_WORKTREES_SETTING, Worktree, WorktreeRequest};

const MAX_TITLE_LENGTH: usize = 200;
const MAX_OPTION_LENGTH: usize = 64;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum ChatState {
    Running,
    Permission,
    Question,
    Review,
    Failed,
    Done,
}

impl ChatState {
    pub fn is_turn_active(self) -> bool {
        matches!(self, ChatState::Running | ChatState::Permission | ChatState::Question)
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            ChatState::Running => "running",
            ChatState::Permission => "permission",
            ChatState::Question => "question",
            ChatState::Review => "review",
            ChatState::Failed => "failed",
            ChatState::Done => "done",
        }
    }

    pub(crate) fn parse(text: &str) -> ChatState {
        match text {
            "running" => ChatState::Running,
            "permission" => ChatState::Permission,
            "question" => ChatState::Question,
            "failed" => ChatState::Failed,
            "done" => ChatState::Done,
            _ => ChatState::Review,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum Provider {
    #[serde(rename = "Claude Code")]
    Claude,
    Codex,
}

impl Provider {
    fn as_str(self) -> &'static str {
        match self {
            Provider::Claude => "Claude Code",
            Provider::Codex => "Codex",
        }
    }

    fn parse(text: &str) -> Provider {
        if text == "Codex" { Provider::Codex } else { Provider::Claude }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum AgentCommand {
    #[serde(rename = "claude")]
    Claude,
    #[serde(rename = "claude-lyxa")]
    ClaudeLyxa,
    #[serde(rename = "claude-lyxa-team")]
    ClaudeLyxaTeam,
    #[serde(rename = "codex")]
    Codex,
}

impl AgentCommand {
    pub const CLAUDE_ACCOUNTS: [AgentCommand; 3] =
        [AgentCommand::Claude, AgentCommand::ClaudeLyxa, AgentCommand::ClaudeLyxaTeam];

    pub fn as_str(self) -> &'static str {
        match self {
            AgentCommand::Claude => "claude",
            AgentCommand::ClaudeLyxa => "claude-lyxa",
            AgentCommand::ClaudeLyxaTeam => "claude-lyxa-team",
            AgentCommand::Codex => "codex",
        }
    }

    pub(crate) fn parse(text: &str) -> AgentCommand {
        match text {
            "claude-lyxa" => AgentCommand::ClaudeLyxa,
            "claude-lyxa-team" => AgentCommand::ClaudeLyxaTeam,
            "codex" => AgentCommand::Codex,
            _ => AgentCommand::Claude,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PermissionMode {
    #[default]
    Default,
    AcceptEdits,
    Auto,
    Plan,
    BypassPermissions,
}

impl PermissionMode {
    pub fn as_str(self) -> &'static str {
        match self {
            PermissionMode::Default => "default",
            PermissionMode::AcceptEdits => "acceptEdits",
            PermissionMode::Auto => "auto",
            PermissionMode::Plan => "plan",
            PermissionMode::BypassPermissions => "bypassPermissions",
        }
    }

    pub(crate) fn parse(text: &str) -> PermissionMode {
        match text {
            "acceptEdits" => PermissionMode::AcceptEdits,
            "auto" => PermissionMode::Auto,
            "plan" => PermissionMode::Plan,
            "bypassPermissions" => PermissionMode::BypassPermissions,
            _ => PermissionMode::Default,
        }
    }

    pub fn needs_launch_flag(self) -> bool {
        self == PermissionMode::BypassPermissions
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub workspace_id: String,
    pub project_id: String,
    pub provider: Provider,
    pub command: AgentCommand,
    pub model: String,
    pub effort: String,
    pub permission_mode: PermissionMode,
    #[serde(rename = "fastMode")]
    pub is_fast_mode: bool,
    #[serde(rename = "ultracode")]
    pub is_ultracode: bool,
    pub agent: String,
    pub session_id: String,
    pub title: String,
    pub state: ChatState,
    pub created_at: i64,
    pub updated_at: i64,
    pub last_user_message_at: i64,
    pub branch: Option<String>,
    pub worktree_path: Option<String>,
    pub is_worktree_removed: bool,
    pub parent_chat_id: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ChatCheckout {
    pub branch: Option<String>,
    pub worktree_path: Option<String>,
}

impl From<Worktree> for ChatCheckout {
    fn from(worktree: Worktree) -> Self {
        ChatCheckout {
            branch: Some(worktree.branch),
            worktree_path: Some(worktree.path.to_string_lossy().into_owned()),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ListedChat {
    #[serde(flatten)]
    pub chat: Chat,
    pub pr: Option<ChatPullRequest>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewChat {
    pub project_id: String,
    pub provider: Provider,
    pub command: AgentCommand,
    pub model: String,
    pub effort: String,
    pub permission_mode: PermissionMode,
    #[serde(default, rename = "fastMode")]
    pub is_fast_mode: bool,
    #[serde(default, rename = "ultracode")]
    pub is_ultracode: bool,
    #[serde(default)]
    pub agent: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatOptions {
    pub command: AgentCommand,
    pub model: String,
    pub effort: String,
    pub permission_mode: PermissionMode,
    #[serde(rename = "fastMode")]
    pub is_fast_mode: bool,
    #[serde(rename = "ultracode")]
    pub is_ultracode: bool,
    #[serde(default)]
    pub agent: String,
}

pub(crate) const CHAT_COLUMNS: &str = "id, workspace_id, project_id, provider, command, model, effort, session_id, title, \
    state, created_at, updated_at, branch, worktree_path, permission_mode, fast_mode, ultracode, last_user_message_at, agent, \
    parent_chat_id";

pub(crate) const MAIN_CHATS: &str = "parent_chat_id IS NULL";

pub(crate) fn chat_from_row(row: &Row<'_>) -> rusqlite::Result<Chat> {
    let worktree_path: Option<String> = row.get(13)?;
    Ok(Chat {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        project_id: row.get(2)?,
        provider: Provider::parse(&row.get::<_, String>(3)?),
        command: AgentCommand::parse(&row.get::<_, String>(4)?),
        model: row.get(5)?,
        effort: row.get(6)?,
        session_id: row.get(7)?,
        title: row.get(8)?,
        state: ChatState::parse(&row.get::<_, String>(9)?),
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        last_user_message_at: row.get(17)?,
        branch: row.get(12)?,
        is_worktree_removed: worktree_path.as_deref().is_some_and(|path| !Path::new(path).is_dir()),
        worktree_path,
        permission_mode: PermissionMode::parse(&row.get::<_, String>(14)?),
        is_fast_mode: row.get(15)?,
        is_ultracode: row.get(16)?,
        agent: row.get(18)?,
        parent_chat_id: row.get(19)?,
    })
}

fn is_agent_name(value: &str) -> bool {
    value.len() <= MAX_OPTION_LENGTH
        && value.chars().all(|character| character.is_ascii_alphanumeric() || "-_.:".contains(character))
}

pub(crate) fn validated_agent(agent: &str) -> AppResult<()> {
    if !is_agent_name(agent) {
        return Err(AppError::Invalid("agent may only hold letters, digits and -_.:".into()));
    }
    Ok(())
}

pub fn is_option_value(value: &str) -> bool {
    value.len() <= MAX_OPTION_LENGTH
        && value.chars().all(|character| character.is_ascii_alphanumeric() || "-_.[]".contains(character))
}

fn validated(draft: NewChat) -> AppResult<NewChat> {
    let title = draft.title.trim().to_string();
    if title.is_empty() || title.chars().count() > MAX_TITLE_LENGTH {
        return Err(AppError::Invalid(format!("title must be 1 to {MAX_TITLE_LENGTH} characters")));
    }
    if !is_option_value(&draft.model) || !is_option_value(&draft.effort) {
        return Err(AppError::Invalid("model and effort may only hold letters, digits and -_.[]".into()));
    }
    validated_agent(&draft.agent)?;
    Ok(NewChat { title, ..draft })
}

pub fn chat(connection: &Connection, chat_id: &str) -> AppResult<Chat> {
    connection
        .query_row(&format!("SELECT {CHAT_COLUMNS} FROM chats WHERE id = ?1"), [chat_id], chat_from_row)
        .optional()?
        .ok_or(AppError::NotFound("chat"))
}

pub fn chat_root(connection: &Connection, chat: &Chat) -> AppResult<PathBuf> {
    let Some(worktree) = &chat.worktree_path else {
        return Ok(PathBuf::from(project(connection, &chat.project_id)?.path));
    };
    if chat.is_worktree_removed {
        return Err(AppError::NotFound("this chat's worktree"));
    }
    Ok(PathBuf::from(worktree))
}

pub fn chats(connection: &Connection) -> AppResult<Vec<Chat>> {
    let mut statement =
        connection.prepare(&format!("SELECT {CHAT_COLUMNS} FROM chats WHERE {MAIN_CHATS} ORDER BY updated_at DESC"))?;
    let all = statement.query_map([], chat_from_row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(all)
}

pub fn insert_chat(connection: &Connection, draft: NewChat, checkout: ChatCheckout) -> AppResult<Chat> {
    let draft = validated(draft)?;
    let owner = project(connection, &draft.project_id)?;
    let now = now_millis();
    let created = Chat {
        id: new_id(),
        workspace_id: owner.workspace_id,
        project_id: owner.id,
        provider: draft.provider,
        command: draft.command,
        model: draft.model,
        effort: draft.effort,
        permission_mode: draft.permission_mode,
        is_fast_mode: draft.is_fast_mode,
        is_ultracode: draft.is_ultracode,
        agent: draft.agent,
        session_id: new_id(),
        title: draft.title,
        state: ChatState::Review,
        created_at: now,
        updated_at: now,
        last_user_message_at: now,
        branch: checkout.branch,
        worktree_path: checkout.worktree_path,
        is_worktree_removed: false,
        parent_chat_id: None,
    };
    connection.execute(
        &format!(
            "INSERT INTO chats ({CHAT_COLUMNS}) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)"
        ),
        params![
            created.id,
            created.workspace_id,
            created.project_id,
            created.provider.as_str(),
            created.command.as_str(),
            created.model,
            created.effort,
            created.session_id,
            created.title,
            created.state.as_str(),
            created.created_at,
            created.updated_at,
            created.branch,
            created.worktree_path,
            created.permission_mode.as_str(),
            created.is_fast_mode,
            created.is_ultracode,
            created.last_user_message_at,
            created.agent,
            created.parent_chat_id
        ],
    )?;
    Ok(created)
}

pub fn update_options(connection: &Connection, chat_id: &str, options: &ChatOptions) -> AppResult<()> {
    if !is_option_value(&options.model) || !is_option_value(&options.effort) {
        return Err(AppError::Invalid("model and effort may only hold letters, digits and -_.[]".into()));
    }
    validated_agent(&options.agent)?;
    if options.command == AgentCommand::Codex {
        return Err(AppError::Invalid("a Claude Code chat cannot switch to codex".into()));
    }
    let changed = connection.execute(
        "UPDATE chats SET command = ?2, model = ?3, effort = ?4, permission_mode = ?5, fast_mode = ?6, ultracode = ?7, \
         agent = ?8, changed_at = ?9 WHERE id = ?1",
        params![
            chat_id,
            options.command.as_str(),
            options.model,
            options.effort,
            options.permission_mode.as_str(),
            options.is_fast_mode,
            options.is_ultracode,
            options.agent,
            now_millis()
        ],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("chat"));
    }
    Ok(())
}

pub fn update_state(connection: &Connection, chat_id: &str, state: ChatState) -> AppResult<()> {
    let changed = connection.execute(
        "UPDATE chats SET state = ?2, updated_at = ?3 WHERE id = ?1",
        params![chat_id, state.as_str(), now_millis()],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("chat"));
    }
    Ok(())
}

pub fn stamp_user_message(connection: &Connection, chat_id: &str) -> AppResult<()> {
    let changed = connection
        .execute("UPDATE chats SET last_user_message_at = ?2 WHERE id = ?1", params![chat_id, now_millis()])?;
    if changed == 0 {
        return Err(AppError::NotFound("chat"));
    }
    Ok(())
}

fn cleaned_title(raw: &str) -> Option<String> {
    let joined = raw
        .split(|character: char| character.is_whitespace() || character.is_control())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let capped: String = joined.chars().take(MAX_TITLE_LENGTH).collect();
    let trimmed = capped.trim_end();
    if trimmed.is_empty() { None } else { Some(trimmed.to_string()) }
}

pub fn update_title(connection: &Connection, chat_id: &str, raw_title: &str) -> AppResult<bool> {
    let title = cleaned_title(raw_title).ok_or_else(|| AppError::Invalid("title is empty".into()))?;
    let changed = connection.execute(
        "UPDATE chats SET title = ?2, changed_at = ?3 WHERE id = ?1 AND title <> ?2",
        params![chat_id, title, now_millis()],
    )?;
    Ok(changed > 0)
}

pub fn settle_orphaned_turns(connection: &Connection) -> AppResult<()> {
    connection.execute(
        "UPDATE chats SET state = 'review', updated_at = ?1 WHERE state IN ('running', 'permission', 'question')",
        [now_millis()],
    )?;
    Ok(())
}

pub fn update_branch(connection: &Connection, chat_id: &str, branch: Option<&str>) -> AppResult<bool> {
    let changed = connection.execute(
        "UPDATE chats SET branch = ?2, changed_at = ?3 WHERE id = ?1 AND branch IS NOT ?2",
        params![chat_id, branch, now_millis()],
    )?;
    Ok(changed > 0)
}

pub fn open_chats_at(connection: &Connection, project_id: &str, root: &Path) -> AppResult<Vec<Chat>> {
    let mut statement =
        connection.prepare(&format!("SELECT {CHAT_COLUMNS} FROM chats WHERE project_id = ?1 AND state <> ?2"))?;
    let open = statement
        .query_map(params![project_id, ChatState::Done.as_str()], chat_from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(open.into_iter().filter(|chat| chat_root(connection, chat).is_ok_and(|chat_root| chat_root == root)).collect())
}

pub fn update_session_id(connection: &Connection, chat_id: &str, session_id: &str) -> AppResult<()> {
    connection.execute("UPDATE chats SET session_id = ?2 WHERE id = ?1", params![chat_id, session_id])?;
    Ok(())
}

fn with_pull_request(github: &GitHub, chat: Chat) -> ListedChat {
    let pr = chat.branch.as_deref().and_then(|branch| github.chat_pull_request(&chat.project_id, branch));
    ListedChat { chat, pr }
}

fn works_in_worktrees(connection: &Connection) -> AppResult<bool> {
    Ok(stored_setting(connection, WORK_IN_WORKTREES_SETTING)?.as_deref() == Some("true"))
}

fn worktree_request(connection: &Connection, title: &str) -> AppResult<Option<WorktreeRequest>> {
    if !works_in_worktrees(connection)? {
        return Ok(None);
    }
    let branch_prefix =
        stored_setting(connection, BRANCH_PREFIX_SETTING)?.unwrap_or_else(|| git::DEFAULT_CHAT_BRANCH_PREFIX.into());
    let starts_from_remote = stored_setting(connection, START_FROM_REMOTE_SETTING)?.as_deref() == Some("true");
    Ok(Some(WorktreeRequest { title: title.into(), branch_prefix, starts_from_remote }))
}

fn checkout_for(worktrees_root: &Path, root: &Path, request: Option<WorktreeRequest>) -> AppResult<ChatCheckout> {
    let Some(request) = request else {
        return Ok(ChatCheckout { branch: git::head_label_at(root), worktree_path: None });
    };
    Ok(worktrees::create(root, worktrees_root, &request)?.into())
}

impl Hive {
    pub fn list_chats(&self) -> AppResult<Vec<ListedChat>> {
        let all = chats(&self.db().connection())?;
        let branched: HashSet<String> =
            all.iter().filter(|chat| chat.branch.is_some()).map(|chat| chat.project_id.clone()).collect();
        self.github().refresh_stale(self, branched);
        Ok(all.into_iter().map(|chat| with_pull_request(self.github(), chat)).collect())
    }

    pub fn get_chat(&self, chat_id: &str) -> AppResult<ListedChat> {
        let found = chat(&self.db().connection(), chat_id)?;
        Ok(with_pull_request(self.github(), found))
    }

    fn worktrees_root(&self) -> PathBuf {
        worktrees::worktrees_root(self.data_dir())
    }

    pub fn create_chat(&self, draft: NewChat) -> AppResult<Chat> {
        let draft = validated(draft)?;
        let (root, request) = {
            let connection = self.db().connection();
            (PathBuf::from(project(&connection, &draft.project_id)?.path), worktree_request(&connection, &draft.title)?)
        };
        let checkout = checkout_for(&self.worktrees_root(), &root, request)?;
        let created = insert_chat(&self.db().connection(), draft, checkout)?;
        self.emit_chat_updated(&created);
        Ok(created)
    }

    pub fn remove_chat_worktree(&self, chat_id: &str) -> AppResult<Chat> {
        git::validated_id(chat_id, "chat")?;
        let (chat, project_root) = {
            let connection = self.db().connection();
            let chat = chat(&connection, chat_id)?;
            let root = PathBuf::from(project(&connection, &chat.project_id)?.path);
            (chat, root)
        };
        if chat.parent_chat_id.is_some() {
            return Err(AppError::Invalid("a side chat shares its parent's worktree".into()));
        }
        let worktree =
            chat.worktree_path.clone().ok_or_else(|| AppError::Invalid("this chat has no worktree".into()))?;
        if chat.state.is_turn_active() {
            return Err(AppError::Invalid("stop the agent before removing its worktree".into()));
        }
        if self.has_working_side_chat(chat_id)? {
            return Err(AppError::Invalid("stop its side chats before removing this worktree".into()));
        }
        worktrees::remove(&project_root, &self.worktrees_root(), Path::new(&worktree))?;
        self.close_side_chats(chat_id)?;
        let connection = self.db().connection();
        update_state(&connection, chat_id, ChatState::Done)?;
        self.close_after_undo_window(chat_id);
        self.notifier().drop_held_alert(chat_id);
        self::chat(&connection, chat_id)
    }

    fn store_chat_state(&self, chat_id: &str, state: ChatState) -> AppResult<Chat> {
        let connection = self.db().connection();
        if state == ChatState::Done {
            update_state(&connection, chat_id, state)?;
            self.close_after_undo_window(chat_id);
        } else {
            update_state(&connection, chat_id, self.runtime().reopened_state(chat_id, state))?;
        }
        self.notifier().drop_held_alert(chat_id);
        chat(&connection, chat_id)
    }

    pub fn set_chat_state(&self, chat_id: &str, state: ChatState) -> AppResult<Chat> {
        let updated = self.store_chat_state(chat_id, state)?;
        self.emit_chat_updated(&updated);
        if state == ChatState::Done {
            self.close_side_chats(chat_id)?;
        }
        Ok(updated)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;
    use crate::workspaces::{ensure_default_workspace, workspaces};

    fn project_id(connection: &Connection) -> String {
        ensure_default_workspace(connection).unwrap();
        let workspace_id = workspaces(connection).unwrap()[0].id.clone();
        connection
            .execute(
                "INSERT INTO projects (id, workspace_id, path, name) VALUES ('p1', ?1, '/tmp/p1', 'p1')",
                [workspace_id],
            )
            .unwrap();
        "p1".into()
    }

    fn draft(project_id: String) -> NewChat {
        NewChat {
            project_id,
            provider: Provider::Claude,
            command: AgentCommand::ClaudeLyxaTeam,
            model: "default".into(),
            effort: "high".into(),
            permission_mode: PermissionMode::AcceptEdits,
            is_fast_mode: false,
            is_ultracode: false,
            agent: String::new(),
            title: " Fix the sort ".into(),
        }
    }

    #[test]
    fn creates_a_chat_with_its_own_session_and_round_trips_state() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let created = insert_chat(&connection, draft(project_id(&connection)), ChatCheckout::default()).unwrap();
        assert_eq!(created.title, "Fix the sort");
        assert!(uuid::Uuid::parse_str(&created.session_id).is_ok());
        update_state(&connection, &created.id, ChatState::Done).unwrap();
        let loaded = chat(&connection, &created.id).unwrap();
        assert_eq!(loaded.state, ChatState::Done);
        assert_eq!(loaded.command, AgentCommand::ClaudeLyxaTeam);
    }

    #[test]
    fn rejects_shell_characters_in_model_and_effort() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let bad = NewChat { model: "opus; echo pwned".into(), ..draft(project_id(&connection)) };
        assert!(insert_chat(&connection, bad, ChatCheckout::default()).is_err());
    }

    #[test]
    fn stores_a_cleaned_capped_title_and_reports_real_changes_only() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let created = insert_chat(&connection, draft(project_id(&connection)), ChatCheckout::default()).unwrap();
        assert!(update_title(&connection, &created.id, "  Nearby\u{0}stores\n sorting  ").unwrap());
        assert_eq!(chat(&connection, &created.id).unwrap().title, "Nearby stores sorting");
        assert!(!update_title(&connection, &created.id, "Nearby stores sorting").unwrap());
        assert!(update_title(&connection, &created.id, " \t ").is_err());
        let long = "a".repeat(MAX_TITLE_LENGTH + 50);
        update_title(&connection, &created.id, &long).unwrap();
        assert_eq!(chat(&connection, &created.id).unwrap().title.chars().count(), MAX_TITLE_LENGTH);
    }

    #[test]
    fn changes_the_command_model_and_effort_of_a_chat() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let created = insert_chat(&connection, draft(project_id(&connection)), ChatCheckout::default()).unwrap();
        let options = ChatOptions {
            command: AgentCommand::Claude,
            model: "opus".into(),
            effort: "max".into(),
            permission_mode: PermissionMode::Plan,
            is_fast_mode: true,
            is_ultracode: true,
            agent: "plugin:code-reviewer".into(),
        };
        update_options(&connection, &created.id, &options).unwrap();
        let loaded = chat(&connection, &created.id).unwrap();
        let saved = (loaded.command, loaded.model.as_str(), loaded.effort.as_str(), loaded.permission_mode);
        assert_eq!(saved, (AgentCommand::Claude, "opus", "max", PermissionMode::Plan));
        assert!(loaded.is_fast_mode && loaded.is_ultracode);
        assert_eq!(loaded.agent, "plugin:code-reviewer");
        let wire = serde_json::to_value(&loaded).unwrap();
        assert_eq!((&wire["fastMode"], &wire["ultracode"]), (&serde_json::json!(true), &serde_json::json!(true)));
        let shell = ChatOptions { model: "opus; rm -rf /".into(), ..options.clone() };
        assert!(update_options(&connection, &created.id, &shell).is_err());
        let odd_agent = ChatOptions { agent: "coder --dangerously-skip-permissions".into(), ..options.clone() };
        assert!(update_options(&connection, &created.id, &odd_agent).is_err());
        let codex = ChatOptions { command: AgentCommand::Codex, ..options };
        assert!(update_options(&connection, &created.id, &codex).is_err());
    }

    #[test]
    fn rejects_unknown_commands_at_the_boundary() {
        let parsed: Result<AgentCommand, _> = serde_json::from_str("\"bash\"");
        assert!(parsed.is_err());
    }

    #[test]
    fn accepts_only_the_offered_permission_modes_at_the_boundary() {
        for mode in ["default", "acceptEdits", "auto", "plan", "bypassPermissions"] {
            let parsed: PermissionMode = serde_json::from_value(mode.into()).unwrap();
            assert_eq!(parsed.as_str(), mode);
        }
        for unknown in ["dontAsk", "Auto", "manual", "BYPASS", "default; rm -rf /"] {
            assert!(serde_json::from_value::<PermissionMode>(unknown.into()).is_err(), "{unknown}");
        }
    }

    #[test]
    fn stamps_the_last_user_message_without_touching_state_changes() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let created = insert_chat(&connection, draft(project_id(&connection)), ChatCheckout::default()).unwrap();
        assert_eq!(created.last_user_message_at, created.created_at);
        connection.execute("UPDATE chats SET last_user_message_at = 5 WHERE id = ?1", [&created.id]).unwrap();
        update_state(&connection, &created.id, ChatState::Running).unwrap();
        assert_eq!(chat(&connection, &created.id).unwrap().last_user_message_at, 5);
        stamp_user_message(&connection, &created.id).unwrap();
        assert!(chat(&connection, &created.id).unwrap().last_user_message_at >= created.created_at);
        assert!(stamp_user_message(&connection, "ghost").is_err());
        let listed = serde_json::to_value(chat(&connection, &created.id).unwrap()).unwrap();
        assert!(listed["lastUserMessageAt"].is_i64());
    }

    #[test]
    fn settles_orphaned_turns_as_a_fresh_change_so_reconnecting_phones_see_them() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let created = insert_chat(&connection, draft(project_id(&connection)), ChatCheckout::default()).unwrap();
        connection.execute("UPDATE chats SET state = 'running', updated_at = 5 WHERE id = ?1", [&created.id]).unwrap();
        settle_orphaned_turns(&connection).unwrap();
        let settled = chat(&connection, &created.id).unwrap();
        assert_eq!(settled.state, ChatState::Review);
        assert!(settled.updated_at > 5);
    }

    #[test]
    fn stores_the_permission_mode_and_defaults_older_chats_to_ask() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let created = insert_chat(&connection, draft(project_id(&connection)), ChatCheckout::default()).unwrap();
        assert_eq!(chat(&connection, &created.id).unwrap().permission_mode, PermissionMode::AcceptEdits);
        assert_eq!(serde_json::to_value(&created).unwrap()["permissionMode"], "acceptEdits");
        connection
            .execute(
                "INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at) SELECT 'old', workspace_id, project_id, provider, command, \
                 model, effort, 's-old', 'Old', 'review', 0, 0 FROM chats WHERE id = ?1",
                [&created.id],
            )
            .unwrap();
        let old = chat(&connection, "old").unwrap();
        assert_eq!(old.permission_mode, PermissionMode::Default);
        assert!(!old.is_fast_mode && !old.is_ultracode);
        assert_eq!(old.agent, "");
    }

    #[test]
    fn stores_and_lists_the_branch_a_chat_runs_on() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let checkout = ChatCheckout { branch: Some("exarch/fix-the-sort".into()), worktree_path: None };
        let created = insert_chat(&connection, draft(project_id(&connection)), checkout).unwrap();
        assert_eq!(chat(&connection, &created.id).unwrap().branch.as_deref(), Some("exarch/fix-the-sort"));
        let listed = with_pull_request(&GitHub::default(), created);
        let wire = serde_json::to_value(&listed).unwrap();
        assert_eq!(wire["branch"], "exarch/fix-the-sort");
        assert!(wire["pr"].is_null());
    }

    #[test]
    fn updates_the_branch_of_open_chats_that_share_a_checkout() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let project = project_id(&connection);
        let on_main = ChatCheckout { branch: Some("main".into()), worktree_path: None };
        let local = insert_chat(&connection, draft(project.clone()), on_main).unwrap();
        let worktree = std::env::temp_dir().join(format!("exarch-open-chat-{}", new_id()));
        std::fs::create_dir_all(&worktree).unwrap();
        let isolated = ChatCheckout {
            branch: Some("exarch/x".into()),
            worktree_path: Some(worktree.to_string_lossy().into_owned()),
        };
        insert_chat(&connection, draft(project.clone()), isolated).unwrap();
        let finished = insert_chat(&connection, draft(project.clone()), ChatCheckout::default()).unwrap();
        update_state(&connection, &finished.id, ChatState::Done).unwrap();
        let open = open_chats_at(&connection, &project, Path::new("/tmp/p1")).unwrap();
        assert_eq!(open.into_iter().map(|chat| chat.id).collect::<Vec<_>>(), vec![local.id.clone()]);
        assert!(update_branch(&connection, &local.id, Some("feature/y")).unwrap());
        assert!(!update_branch(&connection, &local.id, Some("feature/y")).unwrap());
        assert_eq!(chat(&connection, &local.id).unwrap().branch.as_deref(), Some("feature/y"));
        assert!(update_branch(&connection, &local.id, None).unwrap());
        assert!(!update_branch(&connection, &local.id, None).unwrap());
        std::fs::remove_dir(&worktree).unwrap();
    }

    #[test]
    fn rejects_paths_and_modes_supplied_by_the_ui() {
        let base = r#""projectId":"p1","provider":"Claude Code","command":"claude","model":"default","effort":"high",
            "permissionMode":"plan""#;
        assert!(serde_json::from_str::<NewChat>(&format!(r#"{{{base},"title":"t"}}"#)).is_ok());
        for extra in [r#""newBranch":true"#, r#""worktreePath":"/etc""#, r#""branch":"x""#, r#""mode":"plan""#] {
            assert!(serde_json::from_str::<NewChat>(&format!(r#"{{{base},"title":"t",{extra}}}"#)).is_err());
        }
    }

    #[test]
    fn runs_a_chat_in_its_worktree_and_reports_it_once_removed() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let worktree = std::env::temp_dir().join(format!("exarch-chat-root-{}", new_id()));
        std::fs::create_dir_all(&worktree).unwrap();
        let checkout = ChatCheckout {
            branch: Some("exarch/x".into()),
            worktree_path: Some(worktree.to_string_lossy().into_owned()),
        };
        let created = insert_chat(&connection, draft(project_id(&connection)), checkout).unwrap();
        assert_eq!(chat_root(&connection, &created).unwrap(), worktree);
        std::fs::remove_dir(&worktree).unwrap();
        let reloaded = chat(&connection, &created.id).unwrap();
        assert!(reloaded.is_worktree_removed);
        assert!(chat_root(&connection, &reloaded).is_err());
        let local = insert_chat(&connection, draft("p1".into()), ChatCheckout::default()).unwrap();
        assert_eq!(chat_root(&connection, &local).unwrap(), PathBuf::from("/tmp/p1"));
    }

    #[test]
    fn reads_the_worktree_setting_as_off_until_turned_on() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        assert!(!works_in_worktrees(&connection).unwrap());
        crate::settings::store_setting(&connection, WORK_IN_WORKTREES_SETTING, "true").unwrap();
        assert!(works_in_worktrees(&connection).unwrap());
    }

    #[test]
    fn builds_the_worktree_request_from_the_worktree_settings() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        assert_eq!(worktree_request(&connection, "Fix").unwrap(), None);
        crate::settings::store_setting(&connection, WORK_IN_WORKTREES_SETTING, "true").unwrap();
        let defaults = worktree_request(&connection, "Fix").unwrap().unwrap();
        assert_eq!((defaults.branch_prefix.as_str(), defaults.starts_from_remote), ("exarch/", false));
        crate::settings::store_setting(&connection, BRANCH_PREFIX_SETTING, "julius").unwrap();
        crate::settings::store_setting(&connection, START_FROM_REMOTE_SETTING, "true").unwrap();
        let custom = worktree_request(&connection, "Fix").unwrap().unwrap();
        assert_eq!((custom.branch_prefix.as_str(), custom.starts_from_remote), ("julius", true));
    }
}
